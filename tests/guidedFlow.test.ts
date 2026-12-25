import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGuidedQueue,
  summariseGuided,
  nextGuidedIndex,
  guidedProgress,
  OPENING_LABELS,
  CLOSING_LABELS,
  type GuidedQueueInput,
} from '../src/lib/guidedFlow';
import type { Unit, TemperatureRecord } from '../src/temp-log/types';

const units: Unit[] = [
  { id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 },
  { id: 'freezer-1', name: 'Freezer 1', minTemp: -25, maxTemp: -18 },
];

function input(overrides: Partial<GuidedQueueInput> = {}): GuidedQueueInput {
  return {
    units,
    records: [],
    diary: undefined,
    cleaningToday: 1,
    reviewDaysOverdue: undefined,
    date: '2026-12-25',
    hour: 9,
    closed: false,
    recheck: false,
    ...overrides,
  };
}

const kinds = (q: ReturnType<typeof buildGuidedQueue>) => q.items.map((i) => i.kind);

test('closed day produces an empty queue and no done units', () => {
  const q = buildGuidedQueue(input({ closed: true }));
  assert.deepEqual(q.items, []);
  assert.deepEqual(q.doneUnits, []);
});

test('temperatures come first, in setup order, then diary, cleaning, review', () => {
  const q = buildGuidedQueue(
    input({ cleaningToday: 0, reviewDaysOverdue: 40 }),
  );
  assert.deepEqual(kinds(q), [
    'temp', 'temp',
    ...OPENING_LABELS.map(() => 'diary'),
    'cleaning',
    'review',
  ]);
  assert.deepEqual(
    q.items.filter((i) => i.kind === 'temp').map((i) => i.id),
    ['temp-fridge-1', 'temp-freezer-1'],
  );
});

test('units already logged today are excluded and reported as done', () => {
  const records: TemperatureRecord[] = [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' },
    { unitId: 'freezer-1', date: '2026-12-24', temperature: '-20' }, // yesterday: not done
  ];
  const q = buildGuidedQueue(input({ records }));
  assert.deepEqual(q.doneUnits, [{ unit: units[0], temperature: '3.5' }]);
  const temps = q.items.filter((i) => i.kind === 'temp');
  assert.equal(temps.length, 1);
  assert.equal(temps[0].id, 'temp-freezer-1');
});

test('recheck re-includes logged units with alreadyLogged set', () => {
  const records: TemperatureRecord[] = [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' },
  ];
  const q = buildGuidedQueue(input({ records, recheck: true }));
  assert.deepEqual(q.doneUnits, []);
  const temps = q.items.filter((i) => i.kind === 'temp');
  assert.equal(temps.length, 2);
  assert.equal(temps[0].kind === 'temp' && temps[0].alreadyLogged, '3.5');
  assert.equal(temps[1].kind === 'temp' && temps[1].alreadyLogged, null);
});

test('a record with an empty temperature does not count as logged', () => {
  const records: TemperatureRecord[] = [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '' },
  ];
  const q = buildGuidedQueue(input({ records }));
  assert.deepEqual(q.doneUnits, []);
  assert.equal(q.items.filter((i) => i.kind === 'temp').length, 2);
});

test('only unfinished opening checks are queued, with labels and indices', () => {
  const q = buildGuidedQueue(
    input({ diary: { openingChecks: [true, false, true] } }),
  );
  const diary = q.items.filter((i) => i.kind === 'diary');
  assert.equal(diary.length, 1);
  assert.deepEqual(diary[0], {
    kind: 'diary',
    id: 'diary-opening-1',
    phase: 'opening',
    index: 1,
    label: OPENING_LABELS[1],
  });
});

test('closing checks appear only from 3pm and only once opening is done', () => {
  const openingDone = { openingChecks: OPENING_LABELS.map(() => true) };

  const before3 = buildGuidedQueue(input({ diary: openingDone, hour: 14 }));
  assert.equal(before3.items.filter((i) => i.kind === 'diary').length, 0);

  const at3 = buildGuidedQueue(input({ diary: openingDone, hour: 15 }));
  const closing = at3.items.filter((i) => i.kind === 'diary');
  assert.equal(closing.length, CLOSING_LABELS.length);
  assert.ok(closing.every((i) => i.kind === 'diary' && i.phase === 'closing'));

  // Opening unfinished at 5pm: still opening checks, not closing.
  const lateOpening = buildGuidedQueue(
    input({ diary: { openingChecks: [true, false, false] }, hour: 17 }),
  );
  const diary = lateOpening.items.filter((i) => i.kind === 'diary');
  assert.equal(diary.length, 2);
  assert.ok(diary.every((i) => i.kind === 'diary' && i.phase === 'opening'));
});

test('cleaning is queued only when none logged today', () => {
  assert.ok(kinds(buildGuidedQueue(input({ cleaningToday: 0 }))).includes('cleaning'));
  assert.ok(!kinds(buildGuidedQueue(input({ cleaningToday: 2 }))).includes('cleaning'));
});

test('review prompt only when more than 28 days overdue', () => {
  assert.ok(!kinds(buildGuidedQueue(input({ reviewDaysOverdue: 28 }))).includes('review'));
  assert.ok(!kinds(buildGuidedQueue(input({ reviewDaysOverdue: undefined }))).includes('review'));
  const q = buildGuidedQueue(input({ reviewDaysOverdue: 29 }));
  const review = q.items.find((i) => i.kind === 'review');
  assert.deepEqual(review, { kind: 'review', id: 'review', daysOverdue: 29 });
});

test('includeDiary/includeCleaning false removes those sections entirely', () => {
  const q = buildGuidedQueue(
    input({ cleaningToday: 0, includeDiary: false, includeCleaning: false }),
  );
  assert.deepEqual(kinds(q), ['temp', 'temp']);
});

test('summariseGuided counts passes, fails, other done and skips', () => {
  const summary = summariseGuided([
    { itemId: 'temp-a', kind: 'temp', label: 'A', outcome: 'pass' },
    { itemId: 'temp-b', kind: 'temp', label: 'B', outcome: 'fail' },
    { itemId: 'temp-c', kind: 'temp', label: 'C', outcome: 'skipped' },
    { itemId: 'diary-opening-0', kind: 'diary', label: 'D', outcome: 'done' },
    { itemId: 'cleaning', kind: 'cleaning', label: 'E', outcome: 'skipped' },
  ]);
  assert.deepEqual(summary, {
    tempsLogged: 2,
    tempsPass: 1,
    tempsFail: 1,
    correctiveActions: 1,
    otherDone: 1,
    skipped: 2,
    total: 5,
  });
  assert.deepEqual(summariseGuided([]), {
    tempsLogged: 0, tempsPass: 0, tempsFail: 0,
    correctiveActions: 0, otherDone: 0, skipped: 0, total: 0,
  });
});

test('nextGuidedIndex advances and returns -1 at the end', () => {
  assert.equal(nextGuidedIndex(0, 3), 1);
  assert.equal(nextGuidedIndex(1, 3), 2);
  assert.equal(nextGuidedIndex(2, 3), -1);
  assert.equal(nextGuidedIndex(0, 0), -1);
});

test('guidedProgress labels and percentages', () => {
  assert.deepEqual(guidedProgress(0, 0), { label: '0 of 0', pct: 100 });
  assert.deepEqual(guidedProgress(0, 4), { label: '1 of 4', pct: 0 });
  assert.deepEqual(guidedProgress(2, 4), { label: '3 of 4', pct: 50 });
  assert.deepEqual(guidedProgress(3, 4), { label: '4 of 4', pct: 75 });
});
