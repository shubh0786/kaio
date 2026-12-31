/* Phase 1: offline outbox. Records are append-only; the outbox only
   queues inserts. Server insert is idempotent by record UUID, so a
   retry after a lost response never duplicates a record.
   Config (Supabase project/keys) comes later — this module works
   fully offline with no backend configured. */

export interface OutboxEntry {
  /** Record UUID generated on device; also the server primary key. */
  id: string;
  storeId: string;
  kind: string;
  payload: Record<string, unknown>;
  recordedAt: string;
  attempts: number;
  lastError?: string;
}

export interface OutboxStore {
  put(entry: OutboxEntry): Promise<void>;
  all(): Promise<OutboxEntry[]>;
  remove(id: string): Promise<void>;
}

export function newRecordId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Fallback for older webviews: RFC4122 v4 shape from getRandomValues.
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class MemoryOutboxStore implements OutboxStore {
  private map = new Map<string, OutboxEntry>();
  async put(entry: OutboxEntry): Promise<void> { this.map.set(entry.id, { ...entry }); }
  async all(): Promise<OutboxEntry[]> {
    return [...this.map.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }
  async remove(id: string): Promise<void> { this.map.delete(id); }
}

/** IndexedDB-backed store for the browser. One object store, key = id. */
export class IndexedDbOutboxStore implements OutboxStore {
  private dbName: string;
  constructor(dbName = 'kaio-outbox-v1') { this.dbName = dbName; }
  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('entries', { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  private async tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction('entries', mode);
      const req = run(t.objectStore('entries'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      t.oncomplete = () => db.close();
    });
  }
  async put(entry: OutboxEntry): Promise<void> { await this.tx('readwrite', (s) => s.put(entry)); }
  async all(): Promise<OutboxEntry[]> {
    const rows = await this.tx<OutboxEntry[]>('readonly', (s) => s.getAll() as IDBRequest<OutboxEntry[]>);
    return rows.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }
  async remove(id: string): Promise<void> { await this.tx('readwrite', (s) => s.delete(id)); }
}

export class Outbox {
  private store: OutboxStore;
  constructor(store: OutboxStore) { this.store = store; }

  /** Enqueue is idempotent by id: re-enqueueing the same record is a no-op. */
  async enqueue(entry: Omit<OutboxEntry, 'attempts'>): Promise<OutboxEntry> {
    const existing = (await this.store.all()).find((e) => e.id === entry.id);
    if (existing) return existing;
    const full: OutboxEntry = { ...entry, attempts: 0 };
    await this.store.put(full);
    return full;
  }

  async pending(): Promise<OutboxEntry[]> { return this.store.all(); }
  async unsyncedCount(): Promise<number> { return (await this.store.all()).length; }

  /**
   * Push pending entries through `send`. An entry is removed only after
   * send resolves (server accepted or already had the UUID). Failures
   * stay queued with attempts incremented — never dropped, never edited.
   */
  async flush(send: (entry: OutboxEntry) => Promise<void>): Promise<{ sent: number; failed: number }> {
    let sent = 0; let failed = 0;
    for (const entry of await this.store.all()) {
      try {
        await send(entry);
        await this.store.remove(entry.id);
        sent += 1;
      } catch (err) {
        failed += 1;
        await this.store.put({
          ...entry,
          attempts: entry.attempts + 1,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { sent, failed };
  }
}
