import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKaioStorageKey, STORAGE_KEYS, STORAGE_PREFIXES } from '../src/lib/storageKeys';
import { validateBackup, restoreBackup, gatherBackupData } from '../src/lib/backup';
import { installLocalStorageStub } from './localStorageStub';

/**
 * Restore filtering: a backup file is untrusted input. Only Kaio's own
 * localStorage keys (kaio- / cafe- prefixed) may be written back on
 * restore; everything else — the `_backup` metadata block, foreign app
 * keys, near-miss prefixes — must be skipped. `isKaioStorageKey` is the
 * predicate the restore loop must apply to every entry.
 */

test('accepts kaio- and cafe- prefixed keys', () => {
  assert.equal(isKaioStorageKey('kaio-audit-trail-v1'), true);
  assert.equal(isKaioStorageKey('cafe-tl-records'), true);
  assert.equal(isKaioStorageKey('kaio-'), true);
  assert.equal(isKaioStorageKey('cafe-'), true);
});

test('every registered storage key passes the filter', () => {
  for (const key of Object.values(STORAGE_KEYS)) {
    assert.equal(isKaioStorageKey(key), true, `${key} should be restorable`);
  }
  assert.deepEqual([...STORAGE_PREFIXES], ['cafe-', 'kaio-']);
});

test('rejects backup metadata and foreign keys', () => {
  for (const key of [
    '_backup',
    'other-app-data',
    'theme',
    'user-session',
    '__proto__',
    'constructor',
  ]) {
    assert.equal(isKaioStorageKey(key), false, `${key} must not be restored`);
  }
});

test('rejects near-miss prefixes (case, missing dash, leading space, embedded)', () => {
  for (const key of [
    'kaio', // no dash
    'cafe', // no dash
    'KAIO-records', // case-sensitive
    'Cafe-records',
    ' kaio-records', // leading space
    'xkaio-records', // prefix not at start
    'my-cafe-records',
    '',
  ]) {
    assert.equal(isKaioStorageKey(key), false, `${JSON.stringify(key)} must not be restored`);
  }
});

test('filtering a mixed backup payload keeps only Kaio entries', () => {
  const payload: Record<string, unknown> = {
    _backup: { app: 'Kaio', version: '1.0.0' },
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
    'kaio-audit-trail-v1': [],
    'cafe-recorder': 'Shubh',
    'evil-key': 'should be dropped',
    'KAIO-records': 'should be dropped',
  };
  const kept = Object.keys(payload).filter(isKaioStorageKey);
  assert.deepEqual(kept.sort(), ['cafe-recorder', 'cafe-tl-records', 'kaio-audit-trail-v1']);
});

test('validateBackup keeps kaio-/cafe- entries and counts ignored foreign ones', () => {
  const { entries, ignored } = validateBackup({
    _backup: { app: 'Kaio', version: '1.0.0', schemaVersion: 1 },
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
    'cafe-recorder': 'Shubh',
    'evil-key': 'dropped',
    'other-app': { x: 1 },
  });
  assert.equal(ignored, 2);
  assert.deepEqual(entries.map(([k]) => k).sort(), ['cafe-recorder', 'cafe-tl-records']);
  // Raw-string keys stay raw; JSON keys are serialised.
  assert.equal(entries.find(([k]) => k === 'cafe-recorder')?.[1], 'Shubh');
  assert.deepEqual(
    JSON.parse(entries.find(([k]) => k === 'cafe-tl-records')?.[1] ?? 'null'),
    [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
  );
});

test('validateBackup rejects non-backups, empty backups and newer schema versions', () => {
  assert.throws(() => validateBackup(null), /Invalid backup file/);
  assert.throws(() => validateBackup('nope'), /Invalid backup file/);
  assert.throws(() => validateBackup({ _backup: { app: 'Kaio' } }), /no Kaio data/);
  assert.throws(() => validateBackup({ 'foreign-only': 1 }), /no Kaio data/);
  assert.throws(
    () => validateBackup({ _backup: { app: 'Other' }, 'cafe-recorder': 'Shubh' }),
    /not made by Kaio/,
  );
  assert.throws(
    () => validateBackup({ _backup: { app: 'Kaio', schemaVersion: 999 }, 'cafe-recorder': 'Shubh' }),
    /newer version of Kaio/,
  );
});

test('validateBackup rejects malformed Kaio keys and wrong-shaped records', () => {
  assert.throws(() => validateBackup({ 'kaio-': 'x' }), /not a recognised Kaio data key/);
  assert.throws(() => validateBackup({ 'kaio-Foo_Bar': 'x' }), /not a recognised Kaio data key/);
  assert.throws(
    () => validateBackup({ 'cafe-tl-records': 'not-a-list' }),
    /should be a list of records/,
  );
  assert.throws(
    () => validateBackup({ 'cafe-tl-records': [42] }),
    /should be a list of records/,
  );
});

test('restoreBackup writes only Kaio keys, clears stale Kaio keys, keeps foreign keys', () => {
  const store = installLocalStorageStub();
  store.setItem('kaio-stale-key', '"old"');
  store.setItem('cafe-tl-records', '[{"unitId":"old"}]');
  store.setItem('other-app', 'keep-me');

  const result = restoreBackup({
    _backup: { app: 'Kaio', schemaVersion: 1 },
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' }],
    'cafe-recorder': 'Shubh',
    'evil-key': 'dropped',
  });

  assert.equal(result.restored, 2);
  assert.equal(result.ignored, 1);
  assert.deepEqual(result.pinKeysIgnored, []);
  assert.deepEqual(result.unknownKeysIgnored, []);
  assert.equal(store.getItem('evil-key'), null);
  assert.equal(store.getItem('kaio-stale-key'), null);
  assert.equal(store.getItem('other-app'), 'keep-me');
  assert.equal(store.getItem('cafe-recorder'), 'Shubh');
  assert.deepEqual(JSON.parse(store.getItem('cafe-tl-records') ?? 'null'), [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' },
  ]);
  assert.equal(store.getItem('kaio-schema-version'), '1');
});

test('a failed restore validation leaves current data untouched', () => {
  const store = installLocalStorageStub();
  store.setItem('cafe-tl-records', '[{"unitId":"keep"}]');
  assert.throws(
    () => restoreBackup({ 'cafe-tl-records': 'corrupt-shape' }),
    /Invalid backup file/,
  );
  assert.equal(store.getItem('cafe-tl-records'), '[{"unitId":"keep"}]');
});

test('gatherBackupData collects only Kaio keys, raw strings raw and JSON parsed', () => {
  const store = installLocalStorageStub();
  store.setItem('cafe-recorder', 'Shubh');
  store.setItem('cafe-tl-records', '[{"unitId":"fridge-1"}]');
  store.setItem('other-app', 'not-included');

  const backup = gatherBackupData();
  assert.equal(backup['cafe-recorder'], 'Shubh');
  assert.deepEqual(backup['cafe-tl-records'], [{ unitId: 'fridge-1' }]);
  assert.equal('other-app' in backup, false);
});
