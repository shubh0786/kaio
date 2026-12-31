import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { computeMissingDays, gatherPack } from '../src/lib/verificationPack';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

/**
 * E6 gap coverage for gatherPack/computeMissingDays beyond the
 * audit-fix and proven-qualification suites: range filtering,
 * minimized-vs-sensitive detail, temp status rows, missing days.
 */

let local: Stub;
beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});
const seed = (key: string, value: unknown) => local.setItem(key, JSON.stringify(value));
const completeDiary = {
  openingChecks: [true, true, true],
  closingChecks: [true, true, true, true, true],
  recorder: 'Aroha',
};

function seedVenue() {
  local.setItem(STORAGE_KEYS.venueTitle, 'Test Cafe');
  seed(STORAGE_KEYS.tempUnits, [{ id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 }]);
  seed(STORAGE_KEYS.tempRecords, [
    { unitId: 'fridge-1', date: '2026-12-28', temperature: '3.5', recorder: 'Aroha' },
    { unitId: 'fridge-1', date: '2026-12-29', temperature: '8.0', recorder: 'Ben', correctiveAction: 'Moved food' },
    { unitId: 'fridge-1', date: '2026-11-01', temperature: '3.0', recorder: 'Aroha' }, // out of range
  ]);
  seed(STORAGE_KEYS.diaryChecks, { '2026-12-28': completeDiary });
  seed(STORAGE_KEYS.sicknessLog, [
    { name: 'Private Person', symptoms: 'fever', date: '2026-12-28', actionTaken: 'Sent home', returnDate: '2026-12-30' },
  ]);
}

test('gatherPack filters to the range and totals sections', () => {
  seedVenue();
  const pack = gatherPack('2026-12-28', '2026-12-29');
  assert.equal(pack.business, 'Test Cafe');
  assert.equal(pack.isDemo, false);
  const temps = pack.sections.find((s) => s.id === 'temps');
  assert.equal(temps?.count, 2, 'November record excluded');
  assert.equal(pack.totalRecords, pack.sections.reduce((sum, s) => sum + s.count, 0));
  const tempDetail = pack.details.find((d) => d.id === 'temps');
  assert.equal(tempDetail?.rows.length, 2);
  assert.match(tempDetail!.rows[0].join(' '), /In range/);
  assert.match(tempDetail!.rows[1].join(' '), /OUT OF RANGE/);
  // Embedded corrective on the warm temp counts once.
  assert.equal(pack.correctiveActions, 1);
});

test('gatherPack minimized by default; sensitive only on explicit opt-in', () => {
  seedVenue();
  const minimized = gatherPack('2026-12-28', '2026-12-29');
  const minimizedText = JSON.stringify(minimized.details);
  assert.ok(!minimizedText.includes('Private Person'));
  assert.ok(!minimizedText.includes('fever'));
  assert.match(minimized.personalDataNotice ?? '', /withheld/);

  const full = gatherPack('2026-12-28', '2026-12-29', { includeSensitiveDetails: true });
  assert.ok(JSON.stringify(full.details).includes('Private Person'));
  assert.match(full.personalDataNotice ?? '', /included by choice/);
});

test('gatherPack on an empty device is a valid empty pack, not a crash', () => {
  const pack = gatherPack('2026-12-28', '2026-12-29');
  assert.equal(pack.totalRecords, 0);
  assert.ok(pack.sections.every((s) => s.count === 0));
  assert.deepEqual(pack.details, []);
});

test('computeMissingDays: expected unit temps + complete diary, closed/future excluded', () => {
  const missing = computeMissingDays({
    from: '2026-12-27',
    to: '2026-12-30',
    today: '2026-12-29',
    closedRanges: [{ id: 'c1', from: '2026-12-27', to: '2026-12-27' } as never],
    unitIds: ['fridge-1'],
    tempRecords: [
      { unitId: 'fridge-1', date: '2026-12-28', temperature: '3.5' },
      { unitId: 'fridge-1', date: '2026-12-29', temperature: '' }, // blank does not clear the day
    ],
    diary: { '2026-12-28': completeDiary },
    diaryExpected: true,
  });
  // 27th closed, 28th complete, 29th missing, 30th is in the future.
  assert.deepEqual(missing, ['2026-12-29']);
});

test('computeMissingDays: nothing expected means nothing missing', () => {
  assert.deepEqual(computeMissingDays({
    from: '2026-12-01', to: '2026-12-31', today: '2026-12-31',
    closedRanges: [], unitIds: [], tempRecords: [], diary: {}, diaryExpected: false,
  }), []);
});
