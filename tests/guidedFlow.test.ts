import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGuidedQueue,
  summariseGuided,
  nextGuidedIndex,
  guidedProgress,
  guidedPeriod,
  orderUnitsByWalk,
  moveWalkOrder,
  lastTempValue,
  OPENING_LABELS,
  CLOSING_LABELS,
  type GuidedQueueInput,
  type DueExtraInput,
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

test('already-logged units are never re-queued, even with recheck set', () => {
  const records: TemperatureRecord[] = [
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '3.5' },
  ];
  for (const recheck of [false, true]) {
    const q = buildGuidedQueue(input({ records, recheck }));
    assert.deepEqual(q.doneUnits, [{ unit: units[0], temperature: '3.5' }]);
    const temps = q.items.filter((i) => i.kind === 'temp');
    assert.equal(temps.length, 1);
    assert.equal(temps[0].id, 'temp-freezer-1');
    assert.equal(temps[0].kind === 'temp' && temps[0].alreadyLogged, null);
  }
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

  // Opening unfinished at 5pm: one queue finishes the day — remaining
  // opening checks first, then the closing checks.
  const lateOpening = buildGuidedQueue(
    input({ diary: { openingChecks: [true, false, false] }, hour: 17 }),
  );
  const diary = lateOpening.items.filter((i) => i.kind === 'diary');
  assert.equal(diary.length, 2 + CLOSING_LABELS.length);
  assert.deepEqual(
    diary.map((i) => (i.kind === 'diary' ? i.phase : '')),
    ['opening', 'opening', ...CLOSING_LABELS.map(() => 'closing')],
  );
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

const dueExtra = (over: Partial<DueExtraInput>): DueExtraInput => ({
  id: 'due-cooking', dueKind: 'cooking', label: 'Cooking validation due',
  detail: 'Weekly check', tab: 'cooking', due: true, ...over,
});

test('full due-queue: cooking/cooling/calibration/expiry join as open-or-skip items', () => {
  const q = buildGuidedQueue(input({
    cleaningToday: 0,
    reviewDaysOverdue: 40,
    dueExtras: [
      dueExtra({}),
      dueExtra({ id: 'due-cooling', dueKind: 'cooling', label: 'Cooling validation due', tab: 'cooling' }),
      dueExtra({ id: 'due-calibration', dueKind: 'calibration', label: 'Calibration due', tab: 'calibration' }),
      dueExtra({ id: 'due-expiry-c1', dueKind: 'expiry', label: 'Certificate expired', tab: 'verify' }),
      dueExtra({ id: 'due-cooking-done', due: false }), // not due: excluded
    ],
  }));
  assert.deepEqual(kinds(q), [
    'temp', 'temp',
    ...OPENING_LABELS.map(() => 'diary'),
    'cleaning', 'due', 'due', 'due', 'due', 'review',
  ]);
  const dues = q.items.filter((i) => i.kind === 'due');
  assert.deepEqual(
    dues.map((i) => (i.kind === 'due' ? [i.dueKind, i.tab] : [])),
    [['cooking', 'cooking'], ['cooling', 'cooling'], ['calibration', 'calibration'], ['expiry', 'verify']],
  );
});

test('guidedPeriod splits opening / midday / closing', () => {
  assert.equal(guidedPeriod(7), 'opening');
  assert.equal(guidedPeriod(10), 'opening');
  assert.equal(guidedPeriod(11), 'midday');
  assert.equal(guidedPeriod(14), 'midday');
  assert.equal(guidedPeriod(15), 'closing');
  assert.equal(guidedPeriod(21), 'closing');
});

test('midday queue surfaces cooking/cooling before diary and cleaning', () => {
  const q = buildGuidedQueue(input({
    hour: 12,
    cleaningToday: 0,
    dueExtras: [
      dueExtra({}),
      dueExtra({ id: 'due-cooling', dueKind: 'cooling', tab: 'cooling' }),
      dueExtra({ id: 'due-expiry-c1', dueKind: 'expiry', tab: 'verify' }),
    ],
  }));
  assert.equal(q.period, 'midday');
  assert.deepEqual(kinds(q), [
    'temp', 'temp', 'due', 'due',
    ...OPENING_LABELS.map(() => 'diary'),
    'cleaning', 'due',
  ]);
});

test('nextDueLabel points at closing checks once opening is done before 3pm', () => {
  const openingDone = { openingChecks: OPENING_LABELS.map(() => true) };
  assert.equal(
    buildGuidedQueue(input({ diary: openingDone, hour: 10 })).nextDueLabel,
    'Closing diary checks from 3pm',
  );
  assert.equal(buildGuidedQueue(input({ diary: openingDone, hour: 16 })).nextDueLabel, null);
  assert.equal(buildGuidedQueue(input({ hour: 10 })).nextDueLabel, null);
  assert.equal(buildGuidedQueue(input({ closed: true })).nextDueLabel, null);
});

test('walk order reorders temps; default and unknown ids keep config order', () => {
  const three: Unit[] = [
    ...units,
    { id: 'display-1', name: 'Display', minTemp: 0, maxTemp: 5 },
  ];
  const tempIds = (q: ReturnType<typeof buildGuidedQueue>) =>
    q.items.filter((i) => i.kind === 'temp').map((i) => i.id);

  assert.deepEqual(tempIds(buildGuidedQueue(input({ units: three }))),
    ['temp-fridge-1', 'temp-freezer-1', 'temp-display-1']);
  assert.deepEqual(
    tempIds(buildGuidedQueue(input({ units: three, walkOrder: ['display-1', 'fridge-1', 'freezer-1'] }))),
    ['temp-display-1', 'temp-fridge-1', 'temp-freezer-1'],
  );
  // Partial order: listed units first, the rest in config order; stale ids ignored.
  assert.deepEqual(
    tempIds(buildGuidedQueue(input({ units: three, walkOrder: ['gone', 'freezer-1'] }))),
    ['temp-freezer-1', 'temp-fridge-1', 'temp-display-1'],
  );
  assert.deepEqual(orderUnitsByWalk(three, []).map((u) => u.id),
    ['fridge-1', 'freezer-1', 'display-1']);
});

test('moveWalkOrder swaps neighbours and clamps at the ends', () => {
  assert.deepEqual(moveWalkOrder(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(moveWalkOrder(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(moveWalkOrder(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(moveWalkOrder(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  assert.deepEqual(moveWalkOrder(['a', 'b'], 'missing', 1), ['a', 'b']);
});

test('temp items carry the last recorded value before today as context (never a prefill)', () => {
  const records: TemperatureRecord[] = [
    { unitId: 'fridge-1', date: '2026-12-23', temperature: '4.1' },
    { unitId: 'fridge-1', date: '2026-12-24', temperature: '3.2' },
    { unitId: 'fridge-1', date: '2026-12-25', temperature: '9.9' }, // today: not "last"
    { unitId: 'freezer-1', date: '2026-12-24', temperature: '' }, // empty: ignored
  ];
  // fridge-1 is already logged today, so it is done, not queued; its last
  // pre-today value is still available as context via lastTempValue.
  const q = buildGuidedQueue(input({ records, recheck: true }));
  const temps = q.items.filter((i) => i.kind === 'temp');
  assert.equal(temps.length, 1);
  assert.equal(temps[0].kind === 'temp' && temps[0].lastValue, null);
  assert.deepEqual(lastTempValue(records, 'fridge-1', '2026-12-25'),
    { temperature: '3.2', date: '2026-12-24' });
  assert.equal(lastTempValue(records, 'nope', '2026-12-25'), null);
});

test('snoozed due/review items stay out of the queue for today', () => {
  const q = buildGuidedQueue(input({
    reviewDaysOverdue: 40,
    dueExtras: [
      dueExtra({}),
      dueExtra({ id: 'due-expiry-c1', dueKind: 'expiry', tab: 'verify' }),
    ],
    snoozedIds: ['due-expiry-c1', 'review'],
  }));
  const dues = q.items.filter((i) => i.kind === 'due');
  assert.deepEqual(dues.map((i) => i.id), ['due-cooking']);
  assert.ok(!kinds(q).includes('review'));
});
