import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryOutboxStore, Outbox, newRecordId } from '../src/lib/cloud/outbox';
import { SyncClient, syncConfigFromEnv } from '../src/lib/cloud/syncClient';

const entry = (id: string) => ({
  id, storeId: 'store-1', kind: 'temperature',
  payload: { temp: 3.4 }, recordedAt: '2026-12-31T09:00:00+13:00',
});

test('phase1 outbox: enqueue idempotent, flush removes only on success', async () => {
  const outbox = new Outbox(new MemoryOutboxStore());
  const id = newRecordId();
  await outbox.enqueue(entry(id));
  await outbox.enqueue(entry(id)); // retry of same record: no duplicate
  assert.equal(await outbox.unsyncedCount(), 1);

  const fail = await outbox.flush(async () => { throw new Error('offline'); });
  assert.deepEqual(fail, { sent: 0, failed: 1 });
  assert.equal(await outbox.unsyncedCount(), 1); // kept, not dropped
  assert.equal((await outbox.pending())[0].attempts, 1);

  const ok = await outbox.flush(async () => {});
  assert.deepEqual(ok, { sent: 1, failed: 0 });
  assert.equal(await outbox.unsyncedCount(), 0);
});

test('phase1 sync: disabled without config, push is idempotent insert', async () => {
  assert.equal(syncConfigFromEnv({}), null);
  assert.equal(new SyncClient(null).enabled, false);

  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return { ok: true, status: 201, json: async () => [] } as Response;
  };
  const client = new SyncClient(
    syncConfigFromEnv({ VITE_SUPABASE_URL: 'https://example.supabase.co/', VITE_SUPABASE_ANON_KEY: 'anon' }),
    fakeFetch as typeof fetch,
  );
  assert.equal(client.enabled, true);
  await client.pushRecord({ ...entry('r1'), attempts: 0 });
  assert.match(calls[0].url, /\/rest\/v1\/record$/);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.match(headers.Prefer, /ignore-duplicates/);
});
