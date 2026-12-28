import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStorageBytes,
  getPersistedState,
  getStorageEstimate,
  localStorageUsageBytes,
  requestPersistentStorage,
  summariseStorage,
  LOCAL_STORAGE_BUDGET_BYTES,
  type StorageManagerLike,
} from '../src/lib/storageMeter';

const MB = 1024 * 1024;

test('summariseStorage reports used/quota percent and ok level', () => {
  const s = summariseStorage({ usage: 250 * MB, quota: 1000 * MB, localBytes: MB });
  assert.equal(s.percent, 25);
  assert.equal(s.level, 'ok');
  assert.equal(s.needsBackupPrompt, false);
});

test('warning at 75% and critical at 90% of origin quota prompt a backup', () => {
  const warning = summariseStorage({ usage: 750, quota: 1000, localBytes: 0 });
  assert.equal(warning.level, 'warning');
  assert.equal(warning.needsBackupPrompt, true);
  const critical = summariseStorage({ usage: 950, quota: 1000, localBytes: 0 });
  assert.equal(critical.level, 'critical');
  assert.equal(critical.needsBackupPrompt, true);
});

test('localStorage pressure warns even when origin quota looks empty', () => {
  // 4.5 MB of records against a multi-GB origin quota: the meter
  // must not reassure staff while records near the localStorage cap.
  const s = summariseStorage({
    usage: 5 * MB,
    quota: 10 * 1024 * MB,
    localBytes: Math.floor(LOCAL_STORAGE_BUDGET_BYTES * 0.9),
  });
  assert.equal(s.percent, 0);
  assert.equal(s.localPercent, 90);
  assert.equal(s.level, 'critical');
  assert.equal(s.needsBackupPrompt, true);
});

test('missing or malformed estimate values are unknown, never NaN', () => {
  for (const input of [
    {},
    { usage: undefined, quota: undefined },
    { usage: Number.NaN, quota: 0 },
    { usage: -5, quota: Number.POSITIVE_INFINITY },
  ]) {
    const s = summariseStorage({ ...input, localBytes: null });
    assert.equal(s.percent, null);
    assert.equal(s.level, 'unknown');
    assert.equal(s.needsBackupPrompt, false);
  }
});

test('percent is capped at 100 and persisted state passes through', () => {
  const s = summariseStorage({ usage: 2000, quota: 1000, persisted: true });
  assert.equal(s.percent, 100);
  assert.equal(s.persisted, true);
  assert.equal(summariseStorage({}).persisted, null);
});

test('formatStorageBytes scales units and handles unknowns', () => {
  assert.equal(formatStorageBytes(null), '—');
  assert.equal(formatStorageBytes(undefined), '—');
  assert.equal(formatStorageBytes(512), '512 B');
  assert.equal(formatStorageBytes(2048), '2 KB');
  assert.equal(formatStorageBytes(1.5 * MB), '1.5 MB');
  assert.equal(formatStorageBytes(3 * 1024 * MB), '3 GB');
});

test('localStorageUsageBytes counts key+value as UTF-16 bytes', () => {
  const data = new Map([
    ['kaio-a', '12345'],
    ['kaio-b', 'xy'],
  ]);
  const fake = {
    length: data.size,
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
  };
  // (6+5 + 6+2) chars * 2 bytes
  assert.equal(localStorageUsageBytes(fake), 38);
  assert.equal(localStorageUsageBytes(null), null);
  assert.equal(
    localStorageUsageBytes({
      length: 1,
      key: () => {
        throw new Error('blocked');
      },
      getItem: () => null,
    }),
    null,
  );
});

test('getStorageEstimate / getPersistedState never throw', async () => {
  assert.deepEqual(await getStorageEstimate(null), { usage: null, quota: null });
  assert.equal(await getPersistedState(null), null);
  const throwing: StorageManagerLike = {
    estimate: async () => {
      throw new Error('nope');
    },
    persisted: async () => {
      throw new Error('nope');
    },
  };
  assert.deepEqual(await getStorageEstimate(throwing), { usage: null, quota: null });
  assert.equal(await getPersistedState(throwing), null);
  const ok: StorageManagerLike = {
    estimate: async () => ({ usage: 10, quota: 100 }),
    persisted: async () => true,
  };
  assert.deepEqual(await getStorageEstimate(ok), { usage: 10, quota: 100 });
  assert.equal(await getPersistedState(ok), true);
});

test('requestPersistentStorage: unsupported, already, granted, denied, throwing', async () => {
  assert.deepEqual(await requestPersistentStorage(null), {
    supported: false,
    persisted: null,
    granted: false,
  });
  assert.deepEqual(await requestPersistentStorage({}), {
    supported: false,
    persisted: null,
    granted: false,
  });

  let persistCalls = 0;
  const already: StorageManagerLike = {
    persisted: async () => true,
    persist: async () => {
      persistCalls += 1;
      return true;
    },
  };
  assert.deepEqual(await requestPersistentStorage(already), {
    supported: true,
    persisted: true,
    granted: false,
  });
  assert.equal(persistCalls, 0, 'already-persisted storage is not re-asked');

  const granting: StorageManagerLike = {
    persisted: async () => false,
    persist: async () => true,
  };
  assert.deepEqual(await requestPersistentStorage(granting), {
    supported: true,
    persisted: true,
    granted: true,
  });

  const denying: StorageManagerLike = { persist: async () => false };
  assert.deepEqual(await requestPersistentStorage(denying), {
    supported: true,
    persisted: false,
    granted: false,
  });

  const throwing: StorageManagerLike = {
    persisted: async () => false,
    persist: async () => {
      throw new Error('denied');
    },
  };
  assert.deepEqual(await requestPersistentStorage(throwing), {
    supported: true,
    persisted: false,
    granted: false,
  });
});
