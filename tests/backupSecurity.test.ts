import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  gatherBackupData,
  isPinCredentialKey,
  previewBackup,
  restoreBackup,
  validateBackup,
} from '../src/lib/backup';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

/**
 * H1+H2 (security audit 2026-12-26): backups must never carry PIN
 * credentials, and a crafted restore must not replace PINs, staff mode
 * or the local audit trail.
 */

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

const STAFF_PINS = JSON.stringify([
  { staffId: 's1', staffName: 'Alex', salt: 'salt-a', hash: 'hash-a', updatedAt: '2026-12-01' },
]);
const MANAGER_PIN = JSON.stringify({ salt: 'salt-m', hash: 'hash-m' });
const LOCAL_AUDIT = JSON.stringify([
  { id: 'a1', at: '2026-12-20T00:00:00.000Z', who: 'Alex', signed: true, module: 'temps', refId: 'r1', action: 'create', detail: 'local entry' },
]);

function seedLocalSecrets() {
  store.setItem(STORAGE_KEYS.staffPins, STAFF_PINS);
  store.setItem(STORAGE_KEYS.managerPin, MANAGER_PIN);
  store.setItem(STORAGE_KEYS.pinEnabled, '1');
  store.setItem(STORAGE_KEYS.pinSessionMinutes, '30');
  store.setItem(STORAGE_KEYS.staffMode, '0');
  store.setItem(STORAGE_KEYS.auditTrail, LOCAL_AUDIT);
}

test('isPinCredentialKey catches exact, legacy, session and throttle keys', () => {
  for (const key of [
    'kaio-staff-pins-v1',
    'kaio-manager-pin-v1',
    'kaio-pin-enabled',
    'kaio-pin-session-minutes',
    'kaio-pin-session-v1',
    'kaio-test-role-pins-v1',
    'pin-throttle-v1:manager',
    'pin-throttle-v1:staff:s1',
    'kaio-device-signing-key-v1',
  ]) {
    assert.equal(isPinCredentialKey(key), true, key);
  }
  for (const key of ['cafe-tl-records', 'kaio-staff-mode', 'cafe-staff-list', 'kaio-menu-items']) {
    assert.equal(isPinCredentialKey(key), false, key);
  }
});

test('gatherBackupData excludes PIN secrets and device state, keeps records', () => {
  seedLocalSecrets();
  store.setItem(STORAGE_KEYS.demoMode, '0');
  store.setItem('kaio-pin-session-v1', '{"staffId":"s1"}');
  store.setItem('kaio-device-signing-key-v1', '{"privateJwk":{"k":"secret"}}');
  store.setItem('kaio-unknown-future-key', '{"planted":true}');
  store.setItem(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  store.setItem(STORAGE_KEYS.tempRecords, '[{"unitId":"fridge-1","date":"2026-12-25"}]');
  store.setItem('kaio-chomp-pest-checks-v1', '[{"id":"p1"}]');
  store.setItem('kaio-ask-language', 'mi');

  const backup = gatherBackupData();
  for (const key of [
    STORAGE_KEYS.staffPins,
    STORAGE_KEYS.managerPin,
    STORAGE_KEYS.pinEnabled,
    STORAGE_KEYS.pinSessionMinutes,
    STORAGE_KEYS.staffMode,
    STORAGE_KEYS.demoMode,
    'kaio-pin-session-v1',
    'kaio-device-signing-key-v1',
    'kaio-unknown-future-key',
  ]) {
    assert.equal(key in backup, false, `${key} must not be in the backup`);
  }
  assert.equal(JSON.stringify(backup).includes('hash-a'), false);
  assert.equal(JSON.stringify(backup).includes('hash-m'), false);
  assert.equal(backup[STORAGE_KEYS.venueTitle], 'Majestic Cafe');
  assert.deepEqual(backup['kaio-chomp-pest-checks-v1'], [{ id: 'p1' }]);
  assert.equal(backup['kaio-ask-language'], 'mi');
  // Audit trail is carried as a record in the file (never imported back).
  assert.deepEqual(backup[STORAGE_KEYS.auditTrail], JSON.parse(LOCAL_AUDIT));
});

test('restore of an old backup containing PINs restores records, ignores PINs, keeps local PINs', () => {
  seedLocalSecrets();
  store.setItem('kaio-device-signing-key-v1', '{"privateJwk":{"k":"local"}}');
  const result = restoreBackup({
    _backup: { app: 'Kaio', schemaVersion: 1, exportedBy: 'Old Export', exportedAt: '2026-11-01T00:00:00.000Z' },
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-11-01', temperature: '3.5' }],
    'kaio-staff-pins-v1': [{ staffId: 'evil', staffName: 'Eve', salt: 'x', hash: 'attacker-hash' }],
    'kaio-manager-pin-v1': { salt: 'x', hash: 'attacker-manager-hash' },
    'kaio-pin-enabled': '0',
    'kaio-pin-session-v1': { staffId: 'evil' },
    'kaio-device-signing-key-v1': { privateJwk: { k: 'attacker' } },
  });

  assert.equal(result.restored, 1);
  assert.deepEqual(result.pinKeysIgnored.sort(), [
    'kaio-device-signing-key-v1',
    'kaio-manager-pin-v1',
    'kaio-pin-enabled',
    'kaio-pin-session-v1',
    'kaio-staff-pins-v1',
  ]);
  assert.match(result.notices.join(' '), /PIN\/credential data in the backup file was ignored/);
  // Local PINs untouched, attacker hashes nowhere in storage.
  assert.equal(store.getItem(STORAGE_KEYS.staffPins), STAFF_PINS);
  assert.equal(store.getItem(STORAGE_KEYS.managerPin), MANAGER_PIN);
  assert.equal(store.getItem(STORAGE_KEYS.pinEnabled), '1');
  assert.equal(store.getItem('kaio-pin-session-v1'), null);
  assert.equal(store.getItem('kaio-device-signing-key-v1'), '{"privateJwk":{"k":"local"}}');
  assert.deepEqual(JSON.parse(store.getItem(STORAGE_KEYS.tempRecords) ?? 'null'), [
    { unitId: 'fridge-1', date: '2026-11-01', temperature: '3.5' },
  ]);
});

test('restore preserves local audit trail and appends a restore entry; file trail ignored', () => {
  seedLocalSecrets();
  const result = restoreBackup(
    {
      _backup: { app: 'Kaio', exportedBy: 'Head Office', exportedAt: '2026-12-01T00:00:00.000Z' },
      'cafe-recorder': 'Shubh',
      'kaio-audit-trail-v1': [
        { id: 'fake', at: '2026-01-01T00:00:00.000Z', who: 'Fake', signed: true, module: 'temps', refId: 'x', action: 'create', detail: 'fabricated' },
        { id: 'fake2', at: '2026-01-02T00:00:00.000Z', who: 'Fake', signed: true, module: 'temps', refId: 'y', action: 'create', detail: 'fabricated 2' },
      ],
    },
    { restoredBy: 'Shubh' },
  );

  assert.equal(result.auditEntriesIgnored, 2);
  const trail = JSON.parse(store.getItem(STORAGE_KEYS.auditTrail) ?? 'null') as Record<string, unknown>[];
  // Restore entry + preserved local entry + chain checkpoint record.
  assert.equal(trail.length, 3);
  assert.equal(trail[2].kind, 'checkpoint');
  assert.equal(trail[0].seq, 1); // restore entry is hash-chained
  assert.equal(trail[1].id, 'a1');
  assert.equal(trail[0].module, 'backup');
  assert.equal(trail[0].who, 'Shubh');
  assert.match(String(trail[0].detail), /exported by Head Office/);
  assert.match(String(trail[0].detail), /File audit history \(2 entries\) ignored/);
  assert.equal(JSON.stringify(trail).includes('fabricated'), false);
});

test('restore preserves local staff mode; file flag cannot enable or disable it', () => {
  seedLocalSecrets(); // staff mode off locally
  const result = restoreBackup({
    'cafe-recorder': 'Shubh',
    'kaio-staff-mode': '1',
    'kaio-demo-mode': '1',
  });
  assert.equal(store.getItem(STORAGE_KEYS.staffMode), '0');
  assert.equal(store.getItem(STORAGE_KEYS.demoMode), null); // local had none; file flag not written
  assert.match(result.notices.join(' '), /Staff mode on this device was left unchanged/);

  store.setItem(STORAGE_KEYS.staffMode, '1');
  restoreBackup({ 'cafe-recorder': 'Shubh', 'kaio-staff-mode': '0' });
  assert.equal(store.getItem(STORAGE_KEYS.staffMode), '1');
});

test('unknown kaio-/cafe- keys are ignored and counted, never stored', () => {
  seedLocalSecrets();
  store.setItem('kaio-stale-unknown', '"old"');
  const result = restoreBackup({
    'cafe-recorder': 'Shubh',
    'kaio-future-feature-v9': { arbitrary: ['json'] },
    'cafe-something-new': 'text',
  });
  assert.equal(result.restored, 1);
  assert.deepEqual(result.unknownKeysIgnored.sort(), ['cafe-something-new', 'kaio-future-feature-v9']);
  assert.equal(store.getItem('kaio-future-feature-v9'), null);
  assert.equal(store.getItem('cafe-something-new'), null);
  assert.equal(store.getItem('kaio-stale-unknown'), null); // cleared like other stale keys
  assert.match(result.notices.join(' '), /unrecognised entries were ignored/);
});

test('a backup of only PIN keys has nothing to restore and changes nothing', () => {
  seedLocalSecrets();
  assert.throws(
    () => restoreBackup({ 'kaio-manager-pin-v1': { salt: 'x', hash: 'y' } }),
    /no Kaio data/,
  );
  assert.equal(store.getItem(STORAGE_KEYS.managerPin), MANAGER_PIN);
});

test('previewBackup reports provenance, business names, counts and sensitive changes', () => {
  const preview = previewBackup(
    {
      _backup: { app: 'Kaio', schemaVersion: 1, exportedBy: 'Niharika', exportedAt: '2026-12-20T10:00:00.000Z' },
      'kaio-venue-title': 'Other Cafe',
      'cafe-tl-records': [{ unitId: 'a' }, { unitId: 'b' }],
      'cafe-sickness-log': [{ id: 'sick-1' }],
      'kaio-staff-pins-v1': [{ staffId: 'evil', salt: 'x', hash: 'y' }],
      'kaio-audit-trail-v1': [{ id: 'fake' }],
      'kaio-staff-mode': '1',
      'kaio-future-thing': { x: 1 },
      'foreign-key': 'dropped',
    },
    { currentBusinessName: 'Majestic Cafe', currentStaffMode: false },
  );

  assert.equal(preview.exportedBy, 'Niharika');
  assert.equal(preview.exportedAt, '2026-12-20T10:00:00.000Z');
  assert.equal(preview.businessNameInFile, 'Other Cafe');
  assert.equal(preview.currentBusinessName, 'Majestic Cafe');
  assert.equal(preview.entryCount, 3);
  const temps = preview.categories.find((c) => c.label === 'Temperatures');
  assert.deepEqual(temps, { label: 'Temperatures', keys: 1, records: 2 });
  const staff = preview.categories.find((c) => c.label === 'Staff, training & sickness');
  assert.equal(staff?.records, 1);
  const changes = preview.sensitiveChanges.join('\n');
  assert.match(changes, /contains PIN\/credential data.*will be ignored/);
  assert.match(changes, /audit history \(1 entry\) will not replace/);
  assert.match(changes, /Staff mode is on in the file but off on this device — restoring will NOT change it/);
  assert.match(changes, /1 unrecognised data entry .* will be ignored/);
  assert.match(changes, /Business name will change from “Majestic Cafe” to “Other Cafe”/);
});

test('previewBackup handles a backup with no provenance metadata', () => {
  const preview = previewBackup({ 'cafe-recorder': 'Shubh' });
  assert.equal(preview.exportedBy, null);
  assert.equal(preview.exportedAt, null);
  assert.equal(preview.businessNameInFile, null);
  assert.match(preview.sensitiveChanges.join(' '), /PINs are not in this file/);
});

test('validateBackup still rejects wrong-shaped known records', () => {
  assert.throws(() => validateBackup({ 'kaio-ops-roster-v1': 'nope' }), /list of records/);
  assert.throws(() => validateBackup({ 'kaio-ask-language': 'fr' }), /unexpected value/);
  assert.throws(() => validateBackup({ 'kaio-audit-trail-v1': 'nope', 'cafe-recorder': 'x' }), /list of records/);
  // Legit extra-module keys validate fine.
  const { entries } = validateBackup({
    'kaio-chomp-documents': [{ id: 'd1' }],
    'kaio-escalation-acks': { 'task-1': '2026-12-25' },
    'kaio-unit-walk-order-v1': ['fridge-1'],
    'kaio-ask-language': 'hi',
  });
  assert.equal(entries.length, 4);
});

test('gather → restore round-trip on a fresh device leaves PINs to be re-set', () => {
  seedLocalSecrets();
  store.setItem(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  store.setItem(STORAGE_KEYS.tempRecords, '[{"unitId":"fridge-1","date":"2026-12-25"}]');
  const backup = gatherBackupData();

  store = installLocalStorageStub(); // new device, no PINs
  const result = restoreBackup({ _backup: { app: 'Kaio', exportedBy: 'Shubh' }, ...backup });
  assert.equal(result.pinKeysIgnored.length, 0);
  assert.equal(store.getItem(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.equal(store.getItem(STORAGE_KEYS.staffPins), null);
  assert.equal(store.getItem(STORAGE_KEYS.managerPin), null);
  // Fresh device still gets an audit trail: just the restore entry
  // (the file's trail was not imported).
  const trail = JSON.parse(store.getItem(STORAGE_KEYS.auditTrail) ?? 'null') as Record<string, unknown>[];
  assert.equal(trail.length, 2); // restore entry + chain checkpoint record
  assert.equal(trail[0].module, 'backup');
  assert.equal(trail[1].kind, 'checkpoint');
});
