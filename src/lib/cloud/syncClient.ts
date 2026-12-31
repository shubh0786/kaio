/* Phase 1 sync client (config later).
   No Supabase project exists yet: with no VITE_SUPABASE_URL /
   VITE_SUPABASE_ANON_KEY the client reports disabled and the app
   keeps working offline exactly as today. When config is added,
   records push to PostgREST with ignore-duplicates on the UUID
   primary key, and pull by synced_at cursor. The anon key is
   public by design; row-level security is the enforcement layer.
   Service-role keys must never reach the client. */
import type { OutboxEntry } from './outbox';

export interface SyncConfig { url: string; anonKey: string; accessToken?: string }

export function syncConfigFromEnv(env: Record<string, string | undefined>): SyncConfig | null {
  const url = env.VITE_SUPABASE_URL?.trim();
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url: url.replace(/\/$/, ''), anonKey };
}

export interface SyncStatus {
  enabled: boolean;
  unsynced: number;
  lastSyncAt: string | null;
}

export class SyncClient {
  private config: SyncConfig | null;
  private fetchFn: typeof fetch;
  constructor(config: SyncConfig | null, fetchFn: typeof fetch = fetch) { this.config = config; this.fetchFn = fetchFn; }

  get enabled(): boolean { return this.config !== null; }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    if (!this.config) throw new Error('sync not configured');
    return {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${this.config.accessToken ?? this.config.anonKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  /** Idempotent insert: duplicate UUID is success, not an error. */
  async pushRecord(entry: OutboxEntry): Promise<void> {
    if (!this.config) throw new Error('sync not configured');
    const res = await this.fetchFn(`${this.config.url}/rest/v1/record`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'resolution=ignore-duplicates,return=minimal' }),
      body: JSON.stringify({
        id: entry.id,
        store_id: entry.storeId,
        kind: entry.kind,
        payload: entry.payload,
        recorded_at: entry.recordedAt,
      }),
    });
    if (!res.ok) throw new Error(`push failed ${res.status}`);
  }

  /** Pull records for a store after a synced_at cursor (ISO string). */
  async pullRecords(storeId: string, afterCursor: string | null): Promise<Array<Record<string, unknown>>> {
    if (!this.config) throw new Error('sync not configured');
    const q = new URLSearchParams({
      store_id: `eq.${storeId}`,
      order: 'synced_at.asc',
      select: '*',
    });
    if (afterCursor) q.set('synced_at', `gt.${afterCursor}`);
    const res = await this.fetchFn(`${this.config.url}/rest/v1/record?${q}`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`pull failed ${res.status}`);
    return (await res.json()) as Array<Record<string, unknown>>;
  }
}
