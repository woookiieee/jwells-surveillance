// Local backup safety net: IndexedDB copy after every write + download offer.
// Stores: backups (log), outbox (offline queue), cache (last fetched data).

export interface BackupEntry {
  table: string;
  op: 'INSERT' | 'UPDATE';
  row: unknown;
  at: string;
}

export interface QueuedWrite {
  id?: number; // autoIncrement key assigned by IndexedDB
  table: string;
  payload: unknown;
  queuedAt: string;
}

type BackupDbStores = { backups: BackupEntry; outbox: QueuedWrite; cache: unknown };

const DB_NAME = 'jwells-backup';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('backups')) {
        db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('cache')) {
        db.createObjectStore('cache', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function backupLocal(entry: Omit<BackupEntry, 'at'>): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('backups', 'readwrite');
  tx.objectStore('backups').put({ ...entry, at: new Date().toISOString() });
  await txDone(tx);
  db.close();
}

export async function getBackupLog(limit = 200): Promise<BackupEntry[]> {
  const db = await openDb();
  const entries = await new Promise<BackupEntry[]>((resolve, reject) => {
    const req = db.transaction('backups', 'readonly').objectStore('backups').getAll();
    req.onsuccess = () => resolve(req.result as BackupEntry[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return entries.slice(-limit).reverse();
}

export async function clearBackupLog(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('backups', 'readwrite');
  tx.objectStore('backups').clear();
  await txDone(tx);
  db.close();
}

export async function enqueueOffline(entry: Omit<QueuedWrite, 'queuedAt'>): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  tx.objectStore('outbox').put({ ...entry, queuedAt: new Date().toISOString() });
  await txDone(tx);
  db.close();
}

export async function getOutbox(): Promise<QueuedWrite[]> {
  const db = await openDb();
  const entries = await new Promise<QueuedWrite[]>((resolve, reject) => {
    const req = db.transaction('outbox', 'readonly').objectStore('outbox').getAll();
    req.onsuccess = () => resolve(req.result as QueuedWrite[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return entries;
}

export async function removeFromOutbox(id: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  tx.objectStore('outbox').delete(id);
  await txDone(tx);
  db.close();
}

export async function cacheData(key: string, data: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('cache', 'readwrite');
  tx.objectStore('cache').put({ key, data, at: new Date().toISOString() });
  await txDone(tx);
  db.close();
}

export async function readCache<T>(key: string): Promise<T | null> {
  const db = await openDb();
  const row = await new Promise<{ key: string; data: T } | undefined>((resolve, reject) => {
    const req = db.transaction('cache', 'readonly').objectStore('cache').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return row?.data ?? null;
}
