import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { gatherBackupData, restoreBackup, validateBackup } from '../src/lib/backup';
import {
  KAIO_SCHEMA_VERSION,
  ensureSchemaVersion,
  getLastStorageError,
  load,
  loadStr,
  save,
  saveStr,
} from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

function quotaError(): Error {
  return Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
}

test('restore writes only kaio-/cafe- keys and clears old Kaio keys first', () => {
  store.setItem('cafe-tl-records', '[{"unitId":"old","date":"2026-01-01","temperature":"4"}]');
  store.setItem('kaio-stale-key', '["gone after restore"]');
  store.setItem('other-app', 'keep me');

  // Via JSON.parse so __proto__ is a real own key, as in a backup file.
  const json = JSON.stringify({
    _backup: { app: 'Kaio', version: '1.0.0', schemaVersion: KAIO_SCHEMA_VERSION },
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
    'kaio-venue-title': 'Majestic Cafe',
    'evil-key': 'dropped',
  });
  const result = restoreBackup(JSON.parse(`${json.slice(0, -1)}, "__proto__": {"polluted": true}}`));

  assert.equal(result.restored, 2);
  assert.equal(result.ignored, 2);
  assert.equal(store.getItem('kaio-stale-key'), null);
  assert.equal(store.getItem('other-app'), 'keep me');
  assert.equal(store.getItem('evil-key'), null);
  assert.deepEqual(load(STORAGE_KEYS.tempRecords, []), [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' },
  ]);
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.equal(store.getItem(STORAGE_KEYS.schemaVersion), String(KAIO_SCHEMA_VERSION));
});

test('invalid backup shape is rejected before anything changes', () => {
  store.setItem('cafe-tl-records', '[{"unitId":"keep","date":"2026-01-01","temperature":"4"}]');
  for (const bad of [
    null,
    [],
    'nope',
    {},
    { _backup: { app: 'Kaio' } },
    { 'other-app': [1] },
    { 'cafe-tl-records': 'not-a-list' },
    { 'cafe-tl-records': [42] },
    { 'kaio-venue-title': 42 },
    { 'cafe-theme': 'purple' },
    { 'kaio-': [] },
    { _backup: { app: 'Other' }, 'cafe-tl-records': [] },
    { _backup: { app: 'Kaio', schemaVersion: KAIO_SCHEMA_VERSION + 1 }, 'cafe-tl-records': [] },
  ]) {
    assert.throws(() => restoreBackup(bad), /Invalid backup file:/);
  }
  assert.equal(
    store.getItem('cafe-tl-records'),
    '[{"unitId":"keep","date":"2026-01-01","temperature":"4"}]',
  );
});

test('restore rolls back previous data if a write fails part-way', () => {
  store.setItem('cafe-tl-records', '[{"unitId":"keep","date":"2026-01-01","temperature":"4"}]');
  store.setItem('kaio-venue-title', 'Old Cafe');
  const original = store.setItem.bind(store);
  let failed = false;
  store.setItem = (key: string, value: string) => {
    if (key === 'cafe-tl-records' && !failed) {
      failed = true;
      throw quotaError();
    }
    original(key, value);
  };

  assert.throws(
    () =>
      restoreBackup({
        'kaio-venue-title': 'New Cafe',
        'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
      }),
    /previous data has been put back/,
  );
  assert.equal(store.getItem('kaio-venue-title'), 'Old Cafe');
  assert.equal(
    store.getItem('cafe-tl-records'),
    '[{"unitId":"keep","date":"2026-01-01","temperature":"4"}]',
  );
});

test('backup gather/restore round-trips plain strings and JSON strings', () => {
  saveStr(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  saveStr(STORAGE_KEYS.setupComplete, '1');
  save(STORAGE_KEYS.tempScreen, 'records');
  save(STORAGE_KEYS.tempRecords, [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }]);

  const backup = gatherBackupData();
  assert.equal(backup[STORAGE_KEYS.venueTitle], 'Majestic Cafe');
  assert.equal(backup[STORAGE_KEYS.setupComplete], '1');
  assert.equal(backup[STORAGE_KEYS.tempScreen], 'records');
  assert.equal(backup[STORAGE_KEYS.schemaVersion], String(KAIO_SCHEMA_VERSION));

  store = installLocalStorageStub();
  restoreBackup({ _backup: { app: 'Kaio', schemaVersion: KAIO_SCHEMA_VERSION }, ...backup });
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.equal(loadStr(STORAGE_KEYS.setupComplete), '1');
  assert.equal(load(STORAGE_KEYS.tempScreen, 'landing'), 'records');
});

test('validateBackup accepts legacy flag numbers; demo flag is device state, ignored', () => {
  const { entries, ignored, sensitive } = validateBackup({
    'kaio-setup-complete': 1,
    'kaio-demo-mode': 0,
  });
  assert.deepEqual(entries, [['kaio-setup-complete', '1']]);
  assert.equal(ignored, 1);
  assert.equal(sensitive.demoModeInFile, false);
});

test('save/saveStr report quota failures instead of throwing, then clear on success', () => {
  const original = store.setItem.bind(store);
  store.setItem = () => {
    throw quotaError();
  };
  assert.equal(save('cafe-tl-records', []), false);
  assert.equal(getLastStorageError()?.quota, true);
  assert.match(getLastStorageError()?.message ?? '', /storage is full/);
  assert.equal(saveStr(STORAGE_KEYS.venueTitle, 'Majestic Cafe'), false);

  store.setItem = original;
  assert.equal(save('cafe-tl-records', []), true);
  assert.equal(getLastStorageError(), null);
});

test('ensureSchemaVersion stamps kaio-schema-version once', () => {
  assert.equal(store.getItem(STORAGE_KEYS.schemaVersion), null);
  assert.equal(ensureSchemaVersion(), true);
  assert.equal(store.getItem(STORAGE_KEYS.schemaVersion), String(KAIO_SCHEMA_VERSION));
  assert.equal(ensureSchemaVersion(), true);
});

test('business name reads back whether stored raw or JSON-quoted', () => {
  saveStr(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.equal(load(STORAGE_KEYS.venueTitle, ''), 'Majestic Cafe');

  store.setItem(STORAGE_KEYS.venueTitle, '"Majestic Cafe"');
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.equal(load(STORAGE_KEYS.venueTitle, ''), 'Majestic Cafe');
});
