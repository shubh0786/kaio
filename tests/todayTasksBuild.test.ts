import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildTodayTasks, computeCompliance } from '../src/lib/todayTasks';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

/**
 * E6 gap coverage for the real buildTodayTasks (tests/todayTasks.test.ts
 * covers the compliance.ts due-count model). Legacy no-setup-config
 * venue: one temp task per unit + diary + cleaning, review overdue.
 */

let local: LocalStorageStub;
const TODAY = '2026-12-28'; // Monday
beforeEach(() => {
  local = installLocalStorageStub();
});
const seed = (key: string, value: unknown) => local.setItem(key, JSON.stringify(value));
const completeDiary = {
  openingChecks: [true, true, true],
  closingChecks: [true, true, true, true, true],
};

test('buildTodayTasks: due by default, completed only on real records today', () => {
  seed(STORAGE_KEYS.tempUnits, [
    { id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 },
    { id: 'freezer-1', name: 'Freezer', minTemp: -25, maxTemp: -18 },
  ]);
  seed(STORAGE_KEYS.tempRecords, [
    { unitId: 'fridge-1', date: TODAY, temperature: '3.5', recorder: 'Aroha' },
    { unitId: 'freezer-1', date: '2026-12-27', temperature: '-20', recorder: 'Aroha' }, // yesterday
  ]);
  seed(STORAGE_KEYS.diaryChecks, { [TODAY]: { openingChecks: [true, true, true], closingChecks: [true] } });
  seed(STORAGE_KEYS.cleaningLog, [{ date: TODAY, task: 'Benches', cleanedBy: 'Aroha' }]);

  const tasks = buildTodayTasks(TODAY);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  assert.equal(byId.get('temp-fridge-1')?.status, 'completed');
  assert.equal(byId.get('temp-freezer-1')?.status, 'due', "yesterday's temp does not complete today");
  assert.equal(byId.get('diary')?.status, 'due', 'partial diary is not complete');
  assert.equal(byId.get('cleaning')?.status, 'completed');

  seed(STORAGE_KEYS.diaryChecks, { [TODAY]: completeDiary });
  assert.equal(buildTodayTasks(TODAY).find((t) => t.id === 'diary')?.status, 'completed');
});

test('buildTodayTasks: cleared (blank latest) temp re-queues as due', () => {
  seed(STORAGE_KEYS.tempUnits, [{ id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 }]);
  seed(STORAGE_KEYS.tempRecords, [
    { unitId: 'fridge-1', date: TODAY, temperature: '3.5', enteredAt: `${TODAY}T08:00:00.000Z` },
    { unitId: 'fridge-1', date: TODAY, temperature: '', enteredAt: `${TODAY}T09:00:00.000Z` },
  ]);
  assert.equal(
    buildTodayTasks(TODAY).find((t) => t.id === 'temp-fridge-1')?.status,
    'due',
  );
});

test('buildTodayTasks: 4-week review surfaces only when overdue', () => {
  seed(STORAGE_KEYS.reviews, [{ periodEnd: '2026-11-20', date: '2026-11-20' }]); // 38 days before
  const overdue = buildTodayTasks(TODAY).find((t) => t.id === 'review');
  assert.equal(overdue?.status, 'overdue');
  assert.match(overdue?.location ?? '', /days overdue/);

  seed(STORAGE_KEYS.reviews, [{ periodEnd: '2026-12-20', date: '2026-12-20' }]);
  assert.equal(buildTodayTasks(TODAY).find((t) => t.id === 'review'), undefined);
});

test('computeCompliance (todayTasks): pct, labels and tones', () => {
  const task = (id: string, status: 'completed' | 'due' | 'overdue') => ({
    id, label: id, due: 'Daily', status, tab: 'diary' as never, icon: undefined as never,
  });
  assert.deepEqual(
    (({ pct, completed, missing, overdue, total }) => ({ pct, completed, missing, overdue, total }))(
      computeCompliance([task('a', 'completed'), task('b', 'due'), task('c', 'overdue'), task('d', 'completed')]),
    ),
    { pct: 50, completed: 2, missing: 1, overdue: 1, total: 4 },
  );
  assert.equal(computeCompliance([task('a', 'completed')]).insideLabel, 'All done');
  assert.equal(computeCompliance([]).insideLabel, 'Set up');
  assert.equal(computeCompliance([task('a', 'overdue')]).statusTone, 'bad');
  assert.equal(computeCompliance([task('a', 'due')]).statusLabel, '1 check left today');
});
