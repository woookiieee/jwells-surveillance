// Repository: the single write path. Audit stamp (username + timestamp) and
// local backup can never be skipped by a new page or feature. Supabase mode
// when configured; otherwise an offline Demo Mode backed by IndexedDB.

import type { DailyRecord, FacilityKey, StockKbe, StockMos, StockTank, Well } from './types';
import { isSupabaseConfigured, supabase } from './supabase/client';
import {
  backupLocal,
  cacheData,
  enqueueOffline,
  getOutbox,
  readCache,
  removeFromOutbox,
} from './backup/local-backup';
import { generateSeedDaily, generateSeedStocks, generateSeedWells, SEED_DATA_VERSION, SEED_FIRST_DATE, REPORT_DATE } from './demo/seed';
import { availableToLift, closingStockKbe, closingStockMos, roundStock } from './calc/production';
import { facilityByKey } from './facilities';

export interface DataSnapshot {
  wells: Well[];
  daily: DailyRecord[];
  kbe: StockKbe[];
  mos: StockMos[];
  cpa: StockTank[];
  // False when the CPA Mudi table is not usable yet (the schema SQL has not
  // been re-run since the facility was added). Everything else keeps working.
  cpaReady: boolean;
  source: 'supabase' | 'demo' | 'cache';
  fetchedAt: string;
}

type SnapshotCore = Omit<DataSnapshot, 'cpa' | 'cpaReady'>;

// Snapshots cached or seeded before CPA Mudi existed carry no `cpa`; fill the
// gap here so every consumer can treat it as an array.
function withCpa(snap: SnapshotCore & Partial<Pick<DataSnapshot, 'cpa' | 'cpaReady'>>): DataSnapshot {
  return { ...snap, cpa: snap.cpa ?? [], cpaReady: snap.cpaReady ?? true };
}

// PostgREST answers 42P01 when a table is not in the schema cache and 42501
// when it exists but the API roles were never granted access. For a table the
// schema SQL creates together with its grant, both mean "re-run the schema";
// any other error is a real failure.
function isSchemaNotApplied(error: { code?: string; message: string }): boolean {
  return error.code === '42P01' || error.code === '42501';
}

export interface AuditUser {
  username: string;
  email: string; // synthetic in Supabase mode, demo.local in Demo Mode
}

const CACHE_KEY = 'last-snapshot';

// ---------- Demo Mode local store (IndexedDB) ----------

const DEMO_DB = 'jwells-demo';
const DEMO_STORE = 'data';

// Older rows may carry the retired 'srp' lift label; it reads as 'ssp' now.
const normalizeLift = (w: Well): Well =>
  (w.lift_type as string) === 'srp' ? { ...w, lift_type: 'ssp' } : w;

function openDemoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DEMO_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DEMO_STORE)) {
        req.result.createObjectStore(DEMO_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(DEMO_STORE, 'readonly').objectStore(DEMO_STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEMO_STORE, 'readwrite');
    tx.objectStore(DEMO_STORE).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function demoStore(key: string, value?: unknown): Promise<unknown | undefined> {
  const db = await openDemoDb();
  if (value !== undefined) await idbPut(db, { key, value });
  const res = await idbGet<{ key: string; value: unknown }>(db, key);
  db.close();
  return res?.value;
}

async function demoSnapshot(): Promise<DataSnapshot> {
  let wells = (await demoStore('wells')) as Well[] | undefined;
  let daily = (await demoStore('daily')) as DailyRecord[] | undefined;
  let stocks = (await demoStore('stocks')) as { kbe: StockKbe[]; mos: StockMos[]; cpa?: StockTank[] } | undefined;
  const storedVersion = (await demoStore('dataVersion')) as string | undefined;
  // Migration: browsers holding an older dataset (previous dummy seed has no
  // row on the real history's first day; an older real dataset carries a
  // different version stamp) are reseeded with the current real data.
  const stale = daily && daily.length > 0 && !daily.some((r) => r.date === SEED_FIRST_DATE);
  if (!wells || !daily || !stocks || stale || storedVersion !== SEED_DATA_VERSION) {
    wells = generateSeedWells();
    daily = generateSeedDaily();
    stocks = generateSeedStocks();
    await demoStore('wells', wells);
    await demoStore('daily', daily);
    await demoStore('stocks', stocks);
    await demoStore('dataVersion', SEED_DATA_VERSION);
  }
  // CPA Mudi is a new facility: it has no seed history and starts empty.
  return withCpa({
    wells: wells as Well[],
    daily: daily as DailyRecord[],
    kbe: stocks.kbe,
    mos: stocks.mos,
    cpa: stocks.cpa,
    source: 'demo',
    fetchedAt: new Date().toISOString(),
  });
}

// ---------- Load ----------

export async function loadAll(): Promise<DataSnapshot> {
  if (!isSupabaseConfigured || !supabase) return demoSnapshot();

  try {
    const [wellsRes, dailyRes, kbeRes, mosRes] = await Promise.all([
      supabase.from('wells').select('*').order('id'),
      supabase.from('daily_production').select('*').order('date'),
      supabase.from('stock_kbe').select('*').order('date'),
      supabase.from('stock_mos').select('*').order('date'),
    ]);
    const err = wellsRes.error || dailyRes.error || kbeRes.error || mosRes.error;
    if (err) throw err;

    // CPA Mudi was added after the first schema run. On a project that has not
    // re-run the schema yet its table is unusable; report the facility as not
    // ready instead of failing the whole load.
    const cpaRes = await supabase.from('stock_cpa').select('*').order('date');
    const cpaReady = !cpaRes.error;
    if (cpaRes.error && !isSchemaNotApplied(cpaRes.error)) throw cpaRes.error;

    const snapshot: DataSnapshot = {
      wells: ((wellsRes.data as Well[]) ?? []).map(normalizeLift),
      daily: (dailyRes.data as DailyRecord[]) ?? [],
      kbe: (kbeRes.data as StockKbe[]) ?? [],
      mos: (mosRes.data as StockMos[]) ?? [],
      cpa: cpaReady ? ((cpaRes.data as StockTank[]) ?? []) : [],
      cpaReady,
      source: 'supabase',
      fetchedAt: new Date().toISOString(),
    };
    await cacheData(CACHE_KEY, snapshot);
    return snapshot;
  } catch {
    const cached = await readCache<DataSnapshot>(CACHE_KEY);
    if (cached) return withCpa({ ...cached, source: 'cache' });
    throw new Error('FETCH_FAILED');
  }
}

// ---------- Single write path ----------

function stamp<T>(row: T, user: AuditUser): T & { username: string; user_email: string; created_at: string } {
  return {
    ...row,
    username: user.username,
    user_email: user.email,
    created_at: new Date().toISOString(),
  };
}

type WriteResult = { error: { code?: string; message: string } | null };

async function writeThrough(
  table: string,
  insertFn: () => WriteResult | PromiseLike<WriteResult>,
  row: unknown,
): Promise<'saved' | 'queued'> {
  if (!isSupabaseConfigured || !supabase) {
    await backupLocal({ table, op: 'INSERT', row });
    return 'saved';
  }
  try {
    const { error } = await insertFn();
    if (error) throw error;
    await backupLocal({ table, op: 'INSERT', row });
    return 'saved';
  } catch (err) {
    // Offline or rejected: queue locally so the audit stamp and backup still exist.
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueOffline({ table, payload: row });
      return 'queued';
    }
    throw err;
  }
}

export async function saveDailyRecord(
  record: DailyRecord,
  user: AuditUser,
): Promise<{ status: 'saved' | 'queued'; row: DailyRecord }> {
  if (record.bopd < 0 || record.bwpd < 0 || record.online_hours < 0) {
    throw new Error('NEGATIVE_VALUES');
  }
  // Same well+date upserts (no duplicate daily report); updated_at marks edits.
  const row = stamp({ ...record, updated_at: new Date().toISOString() }, user);

  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const daily = [...(snapshot.daily as DailyRecord[]).filter((r) => !(r.well_id === row.well_id && r.date === row.date)), row];
    await demoStore('daily', daily);
    await backupLocal({ table: 'daily_production', op: 'INSERT', row });
    return { status: 'saved', row };
  }

  const status = await writeThrough(
    'daily_production',
    () => supabase!.from('daily_production').upsert(row, { onConflict: 'well_id,date' }),
    row,
  );
  return { status, row };
}

export async function saveStockKbe(input: Omit<StockKbe, 'closing_stock'>, user: AuditUser): Promise<StockKbe> {
  const row = stamp({ ...input, closing_stock: roundStock(closingStockKbe(input)) }, user);
  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const kbe = [...(snapshot.kbe as StockKbe[]).filter((r) => r.date !== row.date), row];
    await demoStore('stocks', { kbe, mos: snapshot.mos, cpa: snapshot.cpa });
    await backupLocal({ table: 'stock_kbe', op: 'INSERT', row });
    return row;
  }
  await writeThrough('stock_kbe', () => supabase!.from('stock_kbe').upsert(row, { onConflict: 'date' }), row);
  return row;
}

// One save path for every storage facility (MOS Menggung, CPA Mudi): same mass
// balance, own table, replace-by-date like Demo Mode.
export async function saveStockTank(
  facility: FacilityKey,
  input: Omit<StockTank, 'closing_stock' | 'available_to_lift'>,
  user: AuditUser,
): Promise<StockTank> {
  const row = stamp(
    {
      ...input,
      closing_stock: roundStock(closingStockMos(input)),
      available_to_lift: roundStock(availableToLift(input)),
    },
    user,
  );
  const { table, snapshotKey } = facilityByKey(facility);
  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const stocks = { kbe: snapshot.kbe, mos: snapshot.mos, cpa: snapshot.cpa };
    stocks[snapshotKey] = [...stocks[snapshotKey].filter((r) => r.date !== row.date), row];
    await demoStore('stocks', stocks);
    await backupLocal({ table, op: 'INSERT', row });
    return row;
  }
  await writeThrough(table, () => supabase!.from(table).upsert(row, { onConflict: 'date' }), row);
  return row;
}

export const saveStockMos = (
  input: Omit<StockMos, 'closing_stock' | 'available_to_lift'>,
  user: AuditUser,
): Promise<StockMos> => saveStockTank('mos', input, user);

export const saveStockCpa = (
  input: Omit<StockTank, 'closing_stock' | 'available_to_lift'>,
  user: AuditUser,
): Promise<StockTank> => saveStockTank('cpa', input, user);

export async function upsertWell(well: Well, user: AuditUser): Promise<Well> {
  const row = stamp(well, user);
  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const wells = [...(snapshot.wells as Well[]).filter((w) => w.id !== row.id), row];
    await demoStore('wells', wells);
    await backupLocal({ table: 'wells', op: 'INSERT', row });
    return row;
  }
  await writeThrough('wells', () => supabase!.from('wells').upsert(row), row);
  return row;
}

// ---------- Offline flush ----------

// Upsert targets keep the offline replay idempotent: re-sending a row that
// already arrived overwrites it instead of duplicating (Demo Mode parity).
const CONFLICT_TARGETS: Record<string, string> = {
  daily_production: 'well_id,date',
  stock_kbe: 'date',
  stock_mos: 'date',
  stock_cpa: 'date',
};

export async function flushOutbox(): Promise<number> {
  if (!isSupabaseConfigured || !supabase) return 0;
  const items = await getOutbox();
  let sent = 0;
  for (const item of items) {
    const target = CONFLICT_TARGETS[item.table];
    const { error } = target
      ? await supabase.from(item.table).upsert(item.payload as Record<string, unknown>, { onConflict: target })
      : await supabase.from(item.table).upsert(item.payload as Record<string, unknown>);
    if (!error && item.id !== undefined) {
      await removeFromOutbox(item.id);
      sent += 1;
    } else {
      break; // stop at the first failure to keep queue order
    }
  }
  return sent;
}

// Full dump for the JSON backup export.
export async function buildBackupPayload(): Promise<Record<string, unknown>> {
  const snapshot = await loadAll();
  return {
    app: 'jwells-surveillance',
    exported_at: new Date().toISOString(),
    report_date: REPORT_DATE,
    data: {
      wells: snapshot.wells,
      daily_production: snapshot.daily,
      stock_kbe: snapshot.kbe,
      stock_mos: snapshot.mos,
      stock_cpa: snapshot.cpa,
    },
    source: snapshot.source,
  };
}
