import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { saveGridEntries } from '../src/lib/chillerGrid';
import { buildGuidedQueue, lastTempValue } from '../src/lib/guidedFlow';
import { gatherPack } from '../src/lib/verificationPack';
import { buildTodayTasks } from '../src/lib/todayTasks';
import { computeDashboardStats } from '../src/lib/dashboardStats';
import { getRecordStatus, isTradingToday } from '../src/lib/recordsStatus';
import {
  attachCorrectiveToLatest, latestTempRecord,
} from '../src/temp-log/tempSecurity';
import type { SignOff } from '../src/lib/pinAuth';
import type { TemperatureRecord, Unit } from '../src/temp-log/types';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

/**
 * Audit-fix integration (2026-12-31): K03 append/latest-wins in the
 * chiller grid + guided queue, delivery corrective de-duplication in
 * the verification pack, and opening-days/closed-day wiring into
 * Today tasks, dashboard stats and record statuses.
 * 2026-12-27 is a Sunday, 2026-12-28 a Monday.
 */

let local: Stub;
const fridge: Unit = { id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 };
const signed: SignOff = { staffName: 'Aroha', signed: true, signedAt: '2026-12-28T08:00:00.000Z' };

beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});

const seed = (key: string, value: unknown) => local.setItem(key, JSON.stringify(value));
const storedRecords = (): TemperatureRecord[] =>
  JSON.parse(local.getItem(STORAGE_KEYS.tempRecords) ?? '[]') as TemperatureRecord[];

/* ---- K03 follow-up: grid appends history, latest wins ---- */

test('grid save after a cleared tombstone appends; earlier history untouched', () => {
  seed(STORAGE_KEYS.tempRecords, [
    { id: 'a', unitId: 'fridge-1', date: '2026-12-28', temperature: '8.5', recorder: 'Alex', enteredAt: '2026-12-28T08:00:00.000Z' },
    { id: 'b', unitId: 'fridge-1', date: '2026-12-28', temperature: '', recorder: 'Alex', enteredAt: '2026-12-28T09:00:00.000Z' },
  ]);
  const result = saveGridEntries([{ unit: fridge, temperature: 3.5 }], '2026-12-28', signed);
  assert.equal(result.saved.length, 1);
  assert.deepEqual(result.duplicates, []);
  const records = storedRecords();
  assert.deepEqual(records.map((r) => r.temperature), ['8.5', '', '3.5']);
  assert.equal(records[0].recorder, 'Alex');
  assert.equal(latestTempRecord(records, 'fridge-1', '2026-12-28')?.temperature, '3.5');
  assert.ok(records[2].id && records[2].enteredAt);
});

test('grid duplicate check reads the latest entry, not the first', () => {
  seed(STORAGE_KEYS.tempRecords, [
    { id: 'a', unitId: 'fridge-1', date: '2026-12-28', temperature: '', enteredAt: '2026-12-28T08:00:00.000Z' },
    { id: 'b', unitId: 'fridge-1', date: '2026-12-28', temperature: '9.9', enteredAt: '2026-12-28T09:00:00.000Z' },
  ]);
  const result = saveGridEntries([{ unit: fridge, temperature: 3.0 }], '2026-12-28', signed);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].existingTemperature, '9.9');
  assert.deepEqual(storedRecords().map((r) => r.temperature), ['', '9.9']);
});

test('corrective summary attaches to the latest entry only', () => {
  const records: TemperatureRecord[] = [
    { id: 'a', unitId: 'fridge-1', date: '2026-12-28', temperature: '8.5', correctiveAction: 'first' },
    { id: 'b', unitId: 'fridge-1', date: '2026-12-28', temperature: '9.1', correctiveAction: 'pending' },
  ];
  const next = attachCorrectiveToLatest(records, 'fridge-1', '2026-12-28', 'summary');
  assert.deepEqual(next.map((r) => r.correctiveAction), ['first', 'summary']);
  assert.deepEqual(attachCorrectiveToLatest(records, 'nope', '2026-12-28', 'x'), records);
});

test('guided queue and last value follow latest-wins (tombstone re-queues)', () => {
  const base = {
    units: [fridge], diary: {}, cleaningToday: 1, date: '2026-12-28', hour: 9,
    closed: false, recheck: false,
  };
  const cleared = buildGuidedQueue({
    ...base,
    records: [
      { unitId: 'fridge-1', date: '2026-12-28', temperature: '3.5', enteredAt: '2026-12-28T08:00:00.000Z' },
      { unitId: 'fridge-1', date: '2026-12-28', temperature: '', enteredAt: '2026-12-28T09:00:00.000Z' },
    ],
  });
  assert.equal(cleared.doneUnits.length, 0);
  assert.ok(cleared.items.some((i) => i.kind === 'temp'));

  const logged = buildGuidedQueue({
    ...base,
    records: [
      { unitId: 'fridge-1', date: '2026-12-28', temperature: '', enteredAt: '2026-12-28T08:00:00.000Z' },
      { unitId: 'fridge-1', date: '2026-12-28', temperature: '3.5', enteredAt: '2026-12-28T09:00:00.000Z' },
    ],
  });
  assert.deepEqual(logged.doneUnits.map((d) => d.temperature), ['3.5']);

  // Yesterday cleared by tombstone: last value falls through to the day before.
  assert.deepEqual(
    lastTempValue([
      { unitId: 'fridge-1', date: '2026-12-26', temperature: '3.1' },
      { unitId: 'fridge-1', date: '2026-12-27', temperature: '8.5', enteredAt: '2026-12-27T08:00:00.000Z' },
      { unitId: 'fridge-1', date: '2026-12-27', temperature: '', enteredAt: '2026-12-27T09:00:00.000Z' },
    ], 'fridge-1', '2026-12-28'),
    { temperature: '3.1', date: '2026-12-26' },
  );
});

/* ---- Verification pack: delivery corrective counted once ---- */

test('pack skips embedded delivery/receiving corrective when a dedicated record exists', () => {
  seed(STORAGE_KEYS.deliveries, [
    { id: 'd1', date: '2026-12-28', supplierId: 's1', itemsReceived: 'Milk', correctiveAction: 'Moved to chiller', recordedBy: 'Aroha' },
    { date: '2026-12-28', supplierId: 's1', itemsReceived: 'Eggs', correctiveAction: 'Legacy embedded only', recordedBy: 'Aroha' },
  ]);
  seed('kaio-chomp-receiving-sending-v1', [{
    id: 'r1', date: '2026-12-28', direction: 'receiving', supplierId: 's1', supplierName: 'Bidfood',
    items: [], problems: true, problemDetail: 'Warm', correctiveAction: 'Chilled fast',
    photoDataUrl: '', recorder: 'Aroha', signed: false, createdAt: '2026-12-28T08:00:00.000Z',
  }]);
  seed(STORAGE_KEYS.correctiveActions, [
    {
      id: 'ca1', module: 'deliveries', refId: 'd1', sourceKey: 'delivery:d1', date: '2026-12-28',
      whatHappened: 'Delivery problem: warm milk', actionTaken: 'Moved to chiller',
      foodAtRisk: true, foodDiscarded: false, handledBy: 'Aroha', followUpNeeded: true,
      createdAt: '2026-12-28T08:00:00.000Z',
    },
    {
      id: 'ca2', module: 'deliveries', refId: 'r1', date: '2026-12-28',
      whatHappened: 'Receiving problem: warm', actionTaken: 'Chilled fast',
      foodAtRisk: true, foodDiscarded: false, handledBy: 'Aroha', followUpNeeded: true,
      createdAt: '2026-12-28T08:00:00.000Z',
    },
  ]);
  const pack = gatherPack('2026-12-28', '2026-12-28');
  // 2 dedicated + 1 legacy embedded (no id) — not 5.
  assert.equal(pack.correctiveActions, 3);
});

/* ---- Opening days / closed day wiring ---- */

test('non-opening weekday pauses today tasks, dashboard and daily record statuses', () => {
  seed(STORAGE_KEYS.openingDays, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  seed(STORAGE_KEYS.tempUnits, [fridge]);

  // Sunday 2026-12-27: closed by opening days (no setup config needed).
  assert.equal(isTradingToday('2026-12-27'), false);
  assert.deepEqual(buildTodayTasks('2026-12-27'), []);
  assert.equal(computeDashboardStats('2026-12-27').closedToday, true);
  assert.equal(getRecordStatus('temps', '2026-12-27').status, undefined);
  assert.equal(getRecordStatus('diary', '2026-12-27').status, undefined);
  assert.equal(getRecordStatus('cleaning', '2026-12-27').status, undefined);

  // Monday 2026-12-28: trading, daily checks due again.
  assert.equal(isTradingToday('2026-12-28'), true);
  assert.ok(buildTodayTasks('2026-12-28').length > 0);
  assert.equal(computeDashboardStats('2026-12-28').closedToday, false);
  assert.equal(getRecordStatus('diary', '2026-12-28').status, 'due');
});

test('declared closure pauses a trading weekday; legacy no-config stays open', () => {
  seed(STORAGE_KEYS.tempUnits, [fridge]);
  // No opening-days config: Sunday still trades (legacy semantics).
  assert.equal(isTradingToday('2026-12-27'), true);
  assert.ok(buildTodayTasks('2026-12-27').length > 0);

  seed(STORAGE_KEYS.closedDays, [{ id: 'c1', from: '2026-12-28', to: '2026-12-28' }]);
  assert.equal(isTradingToday('2026-12-28'), false);
  assert.deepEqual(buildTodayTasks('2026-12-28'), []);
  assert.equal(computeDashboardStats('2026-12-28').closedToday, true);
  assert.equal(getRecordStatus('temps', '2026-12-28').status, undefined);
});
