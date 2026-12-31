import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTempRecord, escapeSpreadsheetText, latestTempRecord,
  sanitizeTempImport, tempRecordHistory, BULK_OVERWRITE_DISABLED,
} from '../src/temp-log/tempSecurity';
import type { TemperatureRecord } from '../src/temp-log/types';
import {
  assertBackupFileSize, parseBackupJsonText, previewBackup,
  restoreBackup, validateBackup, MAX_BACKUP_FILE_BYTES,
} from '../src/lib/backup';
import { mergeSetupStaff, mergeSetupUnits, save } from '../src/lib/storage';
import { isKnownStorageKey, STORAGE_KEYS } from '../src/lib/storageKeys';
import { clearTodaysRecords } from '../src/lib/demoMode';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => { store = installLocalStorageStub(); });

const rec = (temperature: string, enteredAt: string, recorder = 'Alex'): TemperatureRecord => ({
  id: `id-${temperature}-${enteredAt}`, unitId: 'f1', date: '2026-12-31',
  temperature, recorder, signed: true, signedAt: enteredAt, enteredAt,
});

test('recheck appends history; latest wins, original recorder/signature kept', () => {
  const first = rec('8.5', '2026-12-31T08:00:00.000Z');
  const recheck = rec('3.5', '2026-12-31T09:00:00.000Z', 'Sam');
  const records = appendTempRecord([first], recheck);
  assert.equal(records.length, 2);
  assert.equal(records[0], first); // untouched
  assert.equal(latestTempRecord(records, 'f1', '2026-12-31')?.temperature, '3.5');
  assert.deepEqual(
    tempRecordHistory(records, 'f1', '2026-12-31').map((r) => r.recorder),
    ['Alex', 'Sam'],
  );
  // A tombstone (cleared) entry reads as cleared without erasing history.
  const cleared = appendTempRecord(records, { ...recheck, id: 'id-clear', temperature: '', enteredAt: '2026-12-31T10:00:00.000Z' });
  assert.equal(latestTempRecord(cleared, 'f1', '2026-12-31')?.temperature, '');
  assert.equal(tempRecordHistory(cleared, 'f1', '2026-12-31').length, 3);
});

test('excel formula escape covers =, +, -, @, tab; plain negatives untouched', () => {
  assert.equal(escapeSpreadsheetText('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.equal(escapeSpreadsheetText('+2+2'), '\'+2+2');
  assert.equal(escapeSpreadsheetText('@SUM(A1)'), '\'@SUM(A1)');
  assert.equal(escapeSpreadsheetText('\t=cmd'), '\'\t=cmd');
  assert.equal(escapeSpreadsheetText('  -cmd'), '\'  -cmd');
  assert.equal(escapeSpreadsheetText('-19°C'), '-19°C');
  assert.equal(escapeSpreadsheetText('Fridge 1'), 'Fridge 1');
  assert.equal(escapeSpreadsheetText(''), '');
});

test('bulk overwrite is disabled with a plain-language reason', () => {
  assert.match(BULK_OVERWRITE_DISABLED, /disabled/);
  assert.match(BULK_OVERWRITE_DISABLED, /history/);
});

test('temp import: arrays and foreign-app files rejected, recheck history kept unsigned', () => {
  const opts = { today: '2026-12-31', nowISO: '2026-12-31T12:00:00.000Z', allowHistory: true };
  assert.equal(sanitizeTempImport([], [], opts).ok, false);
  assert.equal(sanitizeTempImport({ _backup: { app: 'Other' }, units: [] }, [], opts).ok, false);
  const ok = sanitizeTempImport({
    units: [{ id: 'f1', name: 'Fridge', minTemp: 0, maxTemp: 5 }],
    records: [
      { id: 'a', unitId: 'f1', date: '2026-12-31', temperature: '8.5', recorder: 'Alex', signed: true, enteredAt: '2026-12-31T08:00:00.000Z' },
      { id: 'b', unitId: 'f1', date: '2026-12-31', temperature: '3.5', recorder: 'Sam', signed: true, enteredAt: '2026-12-31T09:00:00.000Z' },
    ],
  }, [], opts);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.records?.length, 2);
    assert.ok(ok.data.records?.every((r) => r.signed === false));
    assert.equal(ok.data.records?.[0].enteredAt, '2026-12-31T08:00:00.000Z');
  }
});

test('restore validation: no arrays, app check, allowed keys only, size cap', () => {
  assert.throws(() => validateBackup([]), /Invalid backup file/);
  assert.throws(() => validateBackup({ _backup: { app: 'Other' }, 'cafe-recorder': 'x' }), /not made by Kaio/);
  assert.throws(() => validateBackup({ _backup: { version: '1' }, 'cafe-recorder': 'x' }), /not made by Kaio/);
  const { entries, ignored } = validateBackup(JSON.parse(
    '{"_backup":{"app":"Kaio","schemaVersion":1},"cafe-recorder":"Shubh",' +
    '"kaio-not-a-real-key-v1":{"evil":true},"foreign-key":1,' +
    '"__proto__":{"polluted":true}}',
  ) as unknown);
  assert.deepEqual(entries.map(([k]) => k), ['cafe-recorder']);
  assert.equal(ignored, 3);
  assert.equal(isKnownStorageKey('cafe-recorder'), true);
  assert.equal(isKnownStorageKey('kaio-not-a-real-key-v1'), false);
  assert.throws(() => assertBackupFileSize({ size: MAX_BACKUP_FILE_BYTES + 1 }), /too large/);
  assert.throws(() => parseBackupJsonText('x'.repeat(MAX_BACKUP_FILE_BYTES + 1)), /too large/);
  assert.throws(() => parseBackupJsonText('{nope'), /not a valid Kaio backup/);
});

test('legacy temp-only backup restores partially and keeps other data', () => {
  save(STORAGE_KEYS.staffList, [{ id: 's-1', name: 'Alex' }]);
  store.setItem(STORAGE_KEYS.venueTitle, 'Majestic');
  const file = {
    units: [{ id: 'f1', name: '=Fridge', minTemp: 0, maxTemp: 5 }],
    records: [{ unitId: 'f1', date: '2026-12-31', temperature: '3.5', recorder: 'Alex', signed: true }],
    notes: [],
  };
  const preview = previewBackup(file);
  assert.ok(preview.sensitiveChanges.some((c) => /temperature-only/.test(c)));
  const result = restoreBackup(file, { restoredBy: 'Sam' });
  assert.equal(result.restored, 3);
  // Other data untouched; imported temp record unsigned.
  assert.equal(store.getItem(STORAGE_KEYS.venueTitle), 'Majestic');
  assert.match(store.getItem(STORAGE_KEYS.staffList) ?? '', /Alex/);
  const records = JSON.parse(store.getItem(STORAGE_KEYS.tempRecords) ?? '[]') as TemperatureRecord[];
  assert.equal(records[0].signed, false);
  assert.equal(records[0].recorder, 'Alex');
});

test('restore rolls back to snapshot when a write fails part-way', () => {
  store.setItem(STORAGE_KEYS.venueTitle, 'Before');
  save(STORAGE_KEYS.tempRecords, [{ unitId: 'f1', date: '2026-12-30', temperature: '3' }]);
  const original = store.setItem.bind(store);
  let calls = 0;
  store.setItem = (key: string, value: string) => {
    calls += 1;
    // Fail during the restore writes, succeed during rollback.
    if (calls === 2) throw new Error('QuotaExceededError');
    original(key, value);
  };
  assert.throws(
    () => restoreBackup({
      _backup: { app: 'Kaio', schemaVersion: 1 },
      [STORAGE_KEYS.venueTitle]: 'After',
      [STORAGE_KEYS.tempRecords]: [],
    }),
    /put back/,
  );
  store.setItem = original;
  assert.equal(store.getItem(STORAGE_KEYS.venueTitle), 'Before');
  assert.match(store.getItem(STORAGE_KEYS.tempRecords) ?? '', /2026-12-30/);
});

test('setup merge preserves existing staff/unit IDs, appends only additions', () => {
  const staff = mergeSetupStaff(
    [{ id: 'staff-9', name: 'Alex', position: 'Chef', email: 'a@x.nz' }],
    [{ id: 'staff-9', name: 'Alexander' }, { id: null, name: 'Sam' }],
  );
  assert.equal(staff[0].id, 'staff-9');
  assert.equal(staff[0].name, 'Alexander');
  assert.equal(staff[0].position, 'Chef');
  assert.equal(staff.length, 2);
  assert.notEqual(staff[1].id, 'staff-9');
  // Nobody deleted by re-running with fewer names.
  assert.equal(mergeSetupStaff(staff, []).length, 2);

  const existing = [{ id: 'majestic-fridge-1', name: 'Cake fridge', minTemp: 0, maxTemp: 5 }];
  const generated = [
    { id: 'f-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 },
    { id: 'f-2', name: 'Fridge 2', minTemp: 0, maxTemp: 5 },
  ];
  const units = mergeSetupUnits(existing, generated);
  assert.equal(units[0].id, 'majestic-fridge-1');
  assert.equal(units[0].name, 'Cake fridge');
  assert.equal(units.length, 2);
  assert.equal(mergeSetupUnits(existing, generated.slice(0, 1)).length, 1);
  assert.deepEqual(mergeSetupUnits([], generated), generated);
});

test('demo clear-today rolls back exactly when a write fails', () => {
  const now = new Date('2026-12-31T10:00:00');
  save(STORAGE_KEYS.tempRecords, [
    { unitId: 'f1', date: '2026-12-31', temperature: '3' },
    { unitId: 'f1', date: '2026-12-30', temperature: '4' },
  ]);
  save(STORAGE_KEYS.cleaningLog, [{ date: '2026-12-31', task: 'Bins' }]);
  const original = store.setItem.bind(store);
  let failed = false;
  store.setItem = (key: string, value: string) => {
    if (!failed && key === STORAGE_KEYS.cleaningLog) {
      failed = true;
      throw new Error('QuotaExceededError');
    }
    original(key, value);
  };
  assert.throws(() => clearTodaysRecords(now), /put back exactly/);
  store.setItem = original;
  const records = JSON.parse(store.getItem(STORAGE_KEYS.tempRecords) ?? '[]') as unknown[];
  assert.equal(records.length, 2); // today's record restored, not half-cleared
});

test('calibration photo in a backup must be capped JPEG or is dropped', () => {
  const { entries } = validateBackup({
    _backup: { app: 'Kaio', schemaVersion: 1 },
    [STORAGE_KEYS.calibrations]: [
      { id: '1', date: '2026-12-31', photoDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
      { id: '2', date: '2026-12-31', photoDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(100) },
      { id: '3', date: '2026-12-31', photoDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(300_000) },
    ],
  });
  const calibrations = JSON.parse(entries[0][1]) as { photoDataUrl?: string }[];
  assert.equal(calibrations[0].photoDataUrl, undefined);
  assert.ok(calibrations[1].photoDataUrl?.startsWith('data:image/jpeg'));
  assert.equal(calibrations[2].photoDataUrl, undefined);
});
