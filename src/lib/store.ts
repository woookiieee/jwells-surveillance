// Repository: the single write path. Audit stamp (username + timestamp) and
// local backup can never be skipped by a new page or feature. Supabase mode
// when configured; otherwise an offline Demo Mode backed by IndexedDB.

import type { DailyRecord, StockKbe, StockMos, Well } from './types';
import { isSupabaseConfigured, supabase } from './supabase/client';
import {
  backupLocal,
  cacheData,
  enqueueOffline,
  getOutbox,
  readCache,
  removeFromOutbox,
} from './backup/local-backup';
import { generateSeedDaily, generateSeedStocks, generateSeedWells, REPORT_DATE } from './demo/seed';
import { closingStockKbe, closingStockMos } from './calc/production';

export interface DataSnapshot {
  wells: Well[];
  daily: DailyRecord[];
  kbe: StockKbe[];
  mos: StockMos[];
  source: 'supabase' | 'demo' | 'cache';
  fetchedAt: string;
}

export interface AuditUser {
  username: string;
  email: string; // synthetic in Supabase mode, demo.local in Demo Mode
}

const CACHE_KEY = 'last-snapshot';

// ---------- Demo Mode local store (IndexedDB) ----------

const DEMO_DB = 'jwells-demo';
const DEMO_STORE = 'data';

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
  let stocks = (await demoStore('stocks')) as { kbe: StockKbe[]; mos: StockMos[] } | undefined;
  if (!wells || !daily || !stocks) {
    wells = generateSeedWells();
    daily = generateSeedDaily(wells);
    stocks = generateSeedStocks(daily);
    await demoStore('wells', wells);
    await demoStore('daily', daily);
    await demoStore('stocks', stocks);
  }
  return {
    wells: wells as Well[],
    daily: daily as DailyRecord[],
    kbe: stocks.kbe,
    mos: stocks.mos,
    source: 'demo',
    fetchedAt: new Date().toISOString(),
  };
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

    const snapshot: DataSnapshot = {
      wells: (wellsRes.data as Well[]) ?? [],
      daily: (dailyRes.data as DailyRecord[]) ?? [],
      kbe: (kbeRes.data as StockKbe[]) ?? [],
      mos: (mosRes.data as StockMos[]) ?? [],
      source: 'supabase',
      fetchedAt: new Date().toISOString(),
    };
    await cacheData(CACHE_KEY, snapshot);
    return snapshot;
  } catch {
    const cached = await readCache<DataSnapshot>(CACHE_KEY);
    if (cached) return { ...cached, source: 'cache' };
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

type WriteResult = { error: { message: string } | null };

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
  const row = stamp(record, user);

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
  const row = stamp({ ...input, closing_stock: closingStockKbe(input) }, user);
  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const kbe = [...(snapshot.kbe as StockKbe[]).filter((r) => r.date !== row.date), row];
    await demoStore('stocks', { kbe, mos: snapshot.mos });
    await backupLocal({ table: 'stock_kbe', op: 'INSERT', row });
    return row;
  }
  await writeThrough('stock_kbe', () => supabase!.from('stock_kbe').upsert(row, { onConflict: 'date' }), row);
  return row;
}

export async function saveStockMos(
  input: Omit<StockMos, 'closing_stock' | 'available_to_lift'>,
  user: AuditUser,
): Promise<StockMos> {
  const row = stamp(
    {
      ...input,
      closing_stock: closingStockMos(input),
      available_to_lift: input.opening_stock + input.prod_receipt - input.losses,
    },
    user,
  );
  if (!isSupabaseConfigured) {
    const snapshot = await demoSnapshot();
    const mos = [...(snapshot.mos as StockMos[]).filter((r) => r.date !== row.date), row];
    await demoStore('stocks', { kbe: snapshot.kbe, mos });
    await backupLocal({ table: 'stock_mos', op: 'INSERT', row });
    return row;
  }
  await writeThrough('stock_mos', () => supabase!.from('stock_mos').upsert(row, { onConflict: 'date' }), row);
  return row;
}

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
    },
    source: snapshot.source,
  };
}
