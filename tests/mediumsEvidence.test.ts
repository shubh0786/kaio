import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  addClosedRange,
  loadClosedRanges,
  mergeRanges,
  removeClosedRange,
  reopenDate,
  sanitizeClosedRanges,
} from '../src/lib/closedDays';
import { listAuditTrail } from '../src/lib/auditTrail';
import {
  MAX_BACKUP_FILE_BYTES,
  assertBackupFileSize,
  parseBackupJsonText,
  restoreBackup,
  validateBackup,
} from '../src/lib/backup';
import { load } from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { loadGuidedQueue } from '../src/lib/guidedQueue';
import { computeMissingDays, gatherPack } from '../src/lib/verificationPack';
import { PIN_SESSION_KEY, clearPinSession } from '../src/lib/pinAuth';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

/**
 * Batch A evidence items (security re-audit 2026-12-27): M13 closed-day
 * audit/declaredAt/reason, M15 crash-subset sanitizers, M12 uncapped
 * expected-checks missing days, L12 file-size caps, M5 restore clears the
 * PIN session.
 */

let store: Stub;
let sessionStore: LocalStorageStub;

beforeEach(() => {
  store = installLocalStorageStub();
  sessionStore = new LocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = sessionStore;
  clearPinSession();
});

/* ---- M13 closed days ---- */

test('M13: past closed range without a reason is refused, nothing saved or audited', () => {
  assert.throws(
    () => addClosedRange('2026-12-01', '2026-12-03', undefined, { today: '2026-12-27' }),
    /reason is required/i,
  );
  assert.throws(
    () => addClosedRange('2026-12-01', '2026-12-03', '   ', { today: '2026-12-27' }),
    /reason is required/i,
  );
  assert.deepEqual(loadClosedRanges(), []);
  assert.deepEqual(listAuditTrail(), []);
});

test('M13: past range with reason stamps declaredAt and audits unconditionally (unsigned)', () => {
  const ranges = addClosedRange('2026-12-24', '2026-12-26', 'Christmas shutdown', {
    today: '2026-12-27',
    declaredAt: '2026-12-27T09:00:00.000Z',
    who: 'Shubh',
  });
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].declaredAt, '2026-12-27T09:00:00.000Z');
  assert.equal(ranges[0].note, 'Christmas shutdown');
  const audit = listAuditTrail();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].module, 'closed-days');
  assert.equal(audit[0].action, 'create');
  assert.equal(audit[0].signed, false);
  assert.equal(audit[0].who, 'Shubh');
  assert.match(audit[0].detail, /past dates, declared retrospectively/);
  assert.match(audit[0].detail, /declared 2026-12-27/);
});

test('M13: today/future range needs no reason but is still audited', () => {
  addClosedRange('2026-12-27', '2026-12-27', undefined, { today: '2026-12-27', who: 'Shubh' });
  addClosedRange('2027-01-01', '2027-01-02', undefined, { today: '2026-12-27', who: 'Shubh' });
  const audit = listAuditTrail().filter((e) => e.module === 'closed-days');
  assert.equal(audit.length, 2);
  assert.ok(loadClosedRanges().every((r) => typeof r.declaredAt === 'string'));
});

test('M13: reopen and delete are audited even with no PIN session', () => {
  const [range] = addClosedRange('2026-12-27', '2026-12-29', undefined, {
    today: '2026-12-27',
    who: 'Shubh',
  });
  reopenDate('2026-12-28', { who: 'Shubh' });
  removeClosedRange(range.id, { who: 'Shubh' });
  const actions = listAuditTrail()
    .filter((e) => e.module === 'closed-days')
    .map((e) => e.action)
    .sort();
  assert.deepEqual(actions, ['create', 'delete', 'edit']);
  // Reopening a day that is not closed writes no audit entry.
  const before = listAuditTrail().length;
  reopenDate('2026-11-01', { who: 'Shubh' });
  assert.equal(listAuditTrail().length, before);
});

test('M13: merged range keeps the latest declaredAt; legacy ranges load without one', () => {
  const merged = mergeRanges([
    { id: 'a', from: '2026-12-24', to: '2026-12-25', declaredAt: '2026-12-20T00:00:00.000Z' },
    { id: 'b', from: '2026-12-26', to: '2026-12-27', declaredAt: '2026-12-27T00:00:00.000Z' },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].declaredAt, '2026-12-27T00:00:00.000Z');

  store.setItem(STORAGE_KEYS.closedDays, JSON.stringify([{ id: 'old', from: '2026-12-24', to: '2026-12-25' }]));
  const legacy = loadClosedRanges();
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].declaredAt, undefined);
});

/* ---- M15 crash-subset sanitizers ---- */

test('M15: restore sanitizes menu/allergen lists, dated lists, closed days and diary', () => {
  const { entries } = validateBackup({
    [STORAGE_KEYS.menuItems]: [
      { id: 'm1', name: 'Soup', category: 'Mains', allergens: 'Milk', notes: 42, photo: 'data:image/png;base64,keepme' },
      { name: { evil: true }, allergens: ['Egg', 7, null] },
    ],
    [STORAGE_KEYS.outsourcedProducts]: [
      { id: 'o1', name: 'Sauce', allergens: null, mayContain: 'Nuts', specSheetAvailable: 'yes' },
    ],
    [STORAGE_KEYS.cleaningLog]: [{ date: 20261227, task: 'Deep clean' }, { date: '2026-12-27', task: 'Benches' }],
    [STORAGE_KEYS.reviews]: [{ periodEnd: 123, date: '2026-12-20' }],
    [STORAGE_KEYS.closedDays]: [
      { id: 'c1', from: '2026-12-24', to: '2026-12-26', note: 'Xmas', declaredAt: '2026-12-27T00:00:00.000Z' },
      { id: 'c2', from: 20261224, to: '2026-12-26' },
      { id: 'c3', from: '2026-02-30', to: '2026-03-01' },
    ],
    [STORAGE_KEYS.diaryChecks]: {
      '2026-12-27': { openingChecks: [true, 'yes', 1], closingChecks: 'done', notes: 5, recorder: 'Shubh' },
      '2026-12-26': 'blank',
    },
    [STORAGE_KEYS.tempUnits]: [
      { id: 'fridge-1', name: 'Fridge', minTemp: 0, maxTemp: 5 },
      { id: 9, name: 'Bad', minTemp: '0', maxTemp: 5 },
    ],
  });
  const byKey = new Map(entries);
  const menu = JSON.parse(byKey.get(STORAGE_KEYS.menuItems)!);
  assert.deepEqual(menu[0].allergens, []);
  assert.equal(menu[0].notes, '');
  assert.equal(menu[0].photo, 'data:image/png;base64,keepme'); // photos untouched
  assert.equal(menu[1].name, '');
  assert.deepEqual(menu[1].allergens, ['Egg']);
  assert.ok(typeof menu[1].id === 'string' && menu[1].id);

  const outsourced = JSON.parse(byKey.get(STORAGE_KEYS.outsourcedProducts)!);
  assert.deepEqual(outsourced[0].allergens, []);
  assert.deepEqual(outsourced[0].mayContain, []);
  assert.equal(outsourced[0].specSheetAvailable, false);

  const cleaning = JSON.parse(byKey.get(STORAGE_KEYS.cleaningLog)!);
  assert.equal('date' in cleaning[0], false); // numeric date dropped, record kept
  assert.equal(cleaning[1].date, '2026-12-27');

  const reviews = JSON.parse(byKey.get(STORAGE_KEYS.reviews)!);
  assert.equal('periodEnd' in reviews[0], false);
  assert.equal(reviews[0].date, '2026-12-20');

  const closed = JSON.parse(byKey.get(STORAGE_KEYS.closedDays)!);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].declaredAt, '2026-12-27T00:00:00.000Z');

  const diary = JSON.parse(byKey.get(STORAGE_KEYS.diaryChecks)!);
  assert.deepEqual(diary['2026-12-27'].openingChecks, [true, false, false]);
  assert.deepEqual(diary['2026-12-27'].closingChecks, []);
  assert.equal('notes' in diary['2026-12-27'], false);
  assert.equal(diary['2026-12-27'].recorder, 'Shubh');
  assert.equal('2026-12-26' in diary, false);

  const units = JSON.parse(byKey.get(STORAGE_KEYS.tempUnits)!);
  assert.equal(units.length, 1);
  assert.equal(units[0].id, 'fridge-1');
});

test('M15: load() shape-checks against the fallback; closed-day load never throws', () => {
  store.setItem('kaio-x', '{"not":"a list"}');
  assert.deepEqual(load('kaio-x', []), []);
  store.setItem('kaio-x', '[{"a":1}]');
  assert.deepEqual(load('kaio-x', []), [{ a: 1 }]);
  store.setItem('kaio-y', '[1,2]');
  assert.deepEqual(load('kaio-y', {}), {});
  store.setItem('kaio-y', '{"a":1}');
  assert.deepEqual(load('kaio-y', {}), { a: 1 });
  assert.deepEqual(sanitizeClosedRanges([{ from: 1, to: 2 }, null, 'x']), []);
  assert.deepEqual(sanitizeClosedRanges('nope'), []);
});

test('M15: guided queue loads without throwing on crafted stored shapes', () => {
  store.setItem(STORAGE_KEYS.tempUnits, JSON.stringify([{ id: 'fridge-1', name: 'Fridge', minTemp: 0, maxTemp: 5 }, null, 'x']));
  store.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([{ unitId: 'fridge-1', date: 20261227, temperature: '3' }, null]));
  store.setItem(STORAGE_KEYS.cleaningLog, JSON.stringify([{ date: 20261227, task: 42 }, null]));
  store.setItem(STORAGE_KEYS.weeklyCookingChecks, JSON.stringify([{ date: 20261227 }]));
  store.setItem(STORAGE_KEYS.calibrations, JSON.stringify([{ date: null }]));
  store.setItem(STORAGE_KEYS.reviews, JSON.stringify([{ periodEnd: 20261227 }]));
  store.setItem(STORAGE_KEYS.diaryChecks, JSON.stringify({ '2026-12-27': { openingChecks: 'yes', closingChecks: null } }));
  store.setItem(STORAGE_KEYS.closedDays, JSON.stringify([{ from: 20261227, to: '2026-12-27' }]));
  store.setItem(STORAGE_KEYS.certificates, JSON.stringify([{ name: 'Food cert', expiryDate: 20270101 }]));
  const loaded = loadGuidedQueue({ now: new Date('2026-12-27T09:00:00') });
  assert.ok(loaded.queue);
  assert.equal(loaded.date, '2026-12-27');
});

/* ---- M12 missing days ---- */

const diaryDone = { openingChecks: [true, true, true], closingChecks: [true, true, true, true, true] };

test('M12: missing count is uncapped (90-day gap reports 90, not 60)', () => {
  const missing = computeMissingDays({
    from: '2026-09-01',
    to: '2026-11-29', // 90 days
    today: '2026-12-27',
    closedRanges: [],
    unitIds: ['fridge-1'],
    tempRecords: [],
    diary: {},
    diaryExpected: true,
  });
  assert.equal(missing.length, 90);
});

test('M12: blank/single records do not clear a day; complete expected checks do', () => {
  const base = {
    from: '2026-12-20',
    to: '2026-12-23',
    today: '2026-12-27',
    closedRanges: [{ id: 'c', from: '2026-12-23', to: '2026-12-23' }],
    unitIds: ['fridge-1', 'freezer-1'],
    diaryExpected: true,
  };
  const missing = computeMissingDays({
    ...base,
    tempRecords: [
      // 20th: blank temp + diary key with no checks — still missing.
      { unitId: 'fridge-1', date: '2026-12-20', temperature: '' },
      { unitId: 'freezer-1', date: '2026-12-20', temperature: '  ' },
      // 21st: only one of two units recorded — still missing.
      { unitId: 'fridge-1', date: '2026-12-21', temperature: '3.1' },
      // 22nd: all units + diary opening & closing — clears.
      { unitId: 'fridge-1', date: '2026-12-22', temperature: '3.1' },
      { unitId: 'freezer-1', date: '2026-12-22', temperature: '-18' },
    ],
    diary: {
      '2026-12-20': { openingChecks: [false], closingChecks: [false] },
      '2026-12-21': diaryDone,
      '2026-12-22': diaryDone,
    },
  });
  assert.deepEqual(missing, ['2026-12-20', '2026-12-21']); // 23rd closed, excluded
});

test('M12: future days are never missing; no expected checks means none missing', () => {
  assert.deepEqual(
    computeMissingDays({
      from: '2026-12-28', to: '2027-01-05', today: '2026-12-27',
      closedRanges: [], unitIds: ['fridge-1'], tempRecords: [], diary: {}, diaryExpected: true,
    }),
    [],
  );
  assert.deepEqual(
    computeMissingDays({
      from: '2026-12-01', to: '2026-12-20', today: '2026-12-27',
      closedRanges: [], unitIds: [], tempRecords: [], diary: {}, diaryExpected: false,
    }),
    [],
  );
});

test('M12+M13: pack shows uncapped missing count and closed declared-at', () => {
  store.setItem(STORAGE_KEYS.tempUnits, JSON.stringify([{ id: 'fridge-1', name: 'Fridge', minTemp: 0, maxTemp: 5 }]));
  store.setItem(STORAGE_KEYS.closedDays, JSON.stringify([
    { id: 'c1', from: '2026-12-02', to: '2026-12-02', note: 'Closed for repairs', declaredAt: '2026-12-27T09:00:00.000Z' },
    { id: 'c2', from: '2026-12-03', to: '2026-12-03' },
  ]));
  const pack = gatherPack('2026-12-01', '2026-12-03');
  assert.equal(pack.missingDays.length, 1); // only 1 Dec; 2–3 Dec closed
  assert.equal(pack.closedRanges?.length, 2);
  const closedTable = pack.details.find((t) => t.id === 'closed');
  assert.ok(closedTable);
  assert.match(closedTable.rows[0][2], /27 Dec 2026/);
  assert.match(closedTable.rows[1][2], /Not recorded/);
});

/* ---- L12 file-size caps ---- */

test('L12: file-size cap rejects oversized imports before parse', () => {
  assert.doesNotThrow(() => assertBackupFileSize({ size: 1024 }));
  assert.doesNotThrow(() => assertBackupFileSize({ size: MAX_BACKUP_FILE_BYTES }));
  assert.throws(() => assertBackupFileSize({ size: MAX_BACKUP_FILE_BYTES + 1 }), /too large/i);
  assert.throws(() => assertBackupFileSize({ size: Number.NaN }), /could not be read/i);
  assert.deepEqual(parseBackupJsonText('{"a":1}'), { a: 1 });
  assert.throws(() => parseBackupJsonText('{nope'), /not a valid Kaio backup JSON/i);
});

/* ---- M5 restore session-clear ---- */

test('M5: restore clears any live PIN session', () => {
  sessionStore.setItem(
    PIN_SESSION_KEY,
    JSON.stringify({ staffId: 's1', staffName: 'Alex', startedAt: 1, lastActivityAt: 1 }),
  );
  const result = restoreBackup({
    [STORAGE_KEYS.venueTitle]: 'Majestic Cafe',
    [STORAGE_KEYS.tempRecords]: [{ unitId: 'fridge-1', date: '2026-12-25', temperature: '3' }],
  });
  assert.equal(sessionStore.getItem(PIN_SESSION_KEY), null);
  assert.ok(result.notices.some((n) => /signed out of PIN/i.test(n)));
});
