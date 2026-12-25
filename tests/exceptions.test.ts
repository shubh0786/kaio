import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExceptions,
  buildExceptionsFrom,
  deriveTodayExceptionTasks,
  severityCounts,
  sortExceptions,
  type ExceptionItem,
  type ExceptionTodayTask,
} from '../src/lib/exceptions';
import type { CorrectiveAction } from '../src/lib/correctiveActions';
import type { Certificate } from '../src/lib/expiry';
import type { TemperatureRecord, Unit } from '../src/temp-log/types';

// Local-time construction so the hour-based escalation is timezone-proof.
const at = (hour: number) => new Date(2026, 11, 25, hour, 0, 0); // 25 Dec 2026
const TODAY = '2026-12-25';

const task = (over: Partial<ExceptionTodayTask>): ExceptionTodayTask => ({
  id: 'diary',
  label: 'Daily diary',
  location: 'Opening & closing',
  due: 'Daily',
  status: 'due',
  tab: 'diary',
  ...over,
});

const fridge: Unit = { id: 'f1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 };
const freezer: Unit = { id: 'z1', name: 'Freezer 1', minTemp: -25, maxTemp: -18 };

const record = (over: Partial<TemperatureRecord>): TemperatureRecord => ({
  unitId: 'f1',
  date: TODAY,
  temperature: '3',
  ...over,
});

const corrective = (over: Partial<CorrectiveAction>): CorrectiveAction => ({
  id: 'ca-1',
  module: 'temps',
  refId: 'f1-2026-12-25',
  date: TODAY,
  whatHappened: 'Door left open',
  actionTaken: 'Closed door and rechecked',
  foodAtRisk: false,
  foodDiscarded: false,
  handledBy: 'Sam',
  followUpNeeded: true,
  createdAt: '2026-12-25T08:00:00.000Z',
  ...over,
});

const cert = (over: Partial<Certificate>): Certificate => ({
  id: 'c1',
  name: 'Food registration',
  category: 'registration',
  expiryDate: '2027-06-01',
  ...over,
});

/* ---- empty / all clear ---- */

test('no data means no exceptions (board shows All clear)', () => {
  assert.deepEqual(buildExceptionsFrom({ now: at(19) }), []);
  assert.deepEqual(severityCounts([]), { total: 0, critical: 0, urgent: 0, watch: 0 });
});

test('buildExceptions() reads storage safely with nothing stored', () => {
  // Morning: diary/cleaning are due but not yet exceptions, nothing stored.
  assert.deepEqual(buildExceptions(at(9)), []);
});

/* ---- overdue / missed tasks ---- */

test('overdue and needs-action today tasks are urgent exceptions', () => {
  const items = buildExceptionsFrom({
    now: at(9),
    todayTasks: [
      task({ id: 'review', label: '4-week review', location: '10 days overdue', due: 'Overdue', status: 'overdue', tab: 'review' }),
      task({ id: 'x', label: 'Something', location: undefined, status: 'needs_action', tab: 'cleaning' }),
      task({ id: 'done', status: 'completed' }),
    ],
  });
  assert.equal(items.length, 2);
  const review = items.find((i) => i.id === 'overdue-task-review');
  assert.ok(review);
  assert.equal(review.kind, 'overdue');
  assert.equal(review.severity, 2);
  assert.equal(review.route, '#/app/review');
  assert.match(review.detail, /10 days overdue/);
  assert.equal(items.find((i) => i.id === 'overdue-task-x')?.dueLabel, 'Needs action');
});

test('daily checks only escalate late in the day; weekly due is not an exception', () => {
  const tasks = [
    task({}),
    task({ id: 'cooking', label: 'Cooking validation', due: 'Weekly', tab: 'cooking' }),
  ];
  assert.deepEqual(buildExceptionsFrom({ now: at(9), todayTasks: tasks }), []);

  const afternoon = buildExceptionsFrom({ now: at(15), todayTasks: tasks });
  assert.equal(afternoon.length, 1);
  assert.equal(afternoon[0].severity, 1);
  assert.equal(afternoon[0].dueLabel, 'Due today');

  const evening = buildExceptionsFrom({ now: at(19), todayTasks: tasks });
  assert.equal(evening.length, 1);
  assert.equal(evening[0].severity, 2);
  assert.equal(evening[0].route, '#/app/diary');
});

test('deriveTodayExceptionTasks mirrors buildTodayTasks for exception purposes', () => {
  const derived = deriveTodayExceptionTasks({
    today: TODAY,
    units: [fridge, freezer],
    tempRecords: [record({ temperature: '3' })], // fridge done, freezer not
    diaryChecks: {},
    cleaningLog: [{ date: TODAY }],
    reviews: [{ periodEnd: '2026-11-01' }], // 54 days ago
  });
  assert.deepEqual(
    derived.map((t) => [t.id, t.status]),
    [['temp-z1', 'due'], ['diary', 'due'], ['review', 'overdue']],
  );
  assert.equal(derived[2].location, '54 days overdue');

  // Paused (closed/non-trading) and config-excluded modules produce nothing.
  assert.deepEqual(deriveTodayExceptionTasks({ today: TODAY, paused: true, units: [fridge] }), []);
  assert.deepEqual(
    deriveTodayExceptionTasks({
      today: TODAY,
      includeDiary: false,
      includeCleaning: false,
      reviews: [{ date: '2026-12-20' }],
    }),
    [],
  );
});

test('missed tasks age into severity, future ones are ignored, routes map by category', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    missedCategories: [
      {
        id: 'fridge',
        name: 'Fridge Temperatures',
        tasks: [
          { id: 'a', name: 'Walk-in chiller', due: '2026-12-25T06:00:00' }, // 6h
          { id: 'b', name: 'Display fridge', due: '2026-12-23T06:00:00' }, // ~2.25d
          { id: 'c', name: 'Prep fridge', due: '2026-12-20T06:00:00' }, // ~5d
          { id: 'd', name: 'Not yet due', due: '2026-12-26T06:00:00' },
        ],
      },
      { id: 'clean', name: 'Daily Cleaning', tasks: [{ id: 'e', name: 'Benches', due: '2026-12-25T05:00:00' }] },
    ],
  });
  assert.equal(items.length, 4);
  const byId = new Map(items.map((i) => [i.id, i]));
  assert.equal(byId.get('overdue-missed-fridge-a')?.severity, 1);
  assert.equal(byId.get('overdue-missed-fridge-b')?.severity, 2);
  assert.equal(byId.get('overdue-missed-fridge-c')?.severity, 3);
  assert.equal(byId.get('overdue-missed-fridge-c')?.route, '#/app/temps');
  assert.equal(byId.get('overdue-missed-clean-e')?.route, '#/app/cleaning');
  assert.match(byId.get('overdue-missed-fridge-c')?.dueLabel ?? '', /Missed · 5 days ago/);
});

/* ---- out-of-range temperatures ---- */

test('out-of-range today: well over is critical, just over is urgent, one item per unit', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    units: [fridge, freezer],
    tempRecords: [
      record({ date: '2026-12-24', temperature: '7' }),
      record({ temperature: '9', recorder: 'Sam' }), // 4° over today
      record({ unitId: 'z1', temperature: '-16' }), // 2° over today
      record({ date: '2026-12-10', temperature: '12' }), // outside 7-day window
    ],
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'out-of-range-f1-2026-12-25');
  assert.equal(items[0].severity, 3);
  assert.equal(items[0].owner, 'Sam');
  assert.equal(items[0].actionLabel, 'Recheck');
  assert.equal(items[0].route, '#/app/temps');
  assert.match(items[0].detail, /9°C/);
  assert.match(items[0].detail, /2 times in the last 7 days/);
  assert.equal(items[1].severity, 2);
});

test('a reading with a corrective action is not double-reported', () => {
  const base = {
    now: at(12),
    units: [fridge],
    tempRecords: [record({ temperature: '9' })],
  };
  // Follow-up still needed: surfaces once, as the corrective item.
  const followUp = buildExceptionsFrom({ ...base, correctiveActions: [corrective({})] });
  assert.deepEqual(followUp.map((i) => i.kind), ['corrective']);
  // Fully handled: no exception at all.
  const handled = buildExceptionsFrom({
    ...base,
    correctiveActions: [corrective({ followUpNeeded: false })],
  });
  assert.deepEqual(handled, []);
});

test('recovered unit drops to watch; in-range and stale readings are ignored', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    units: [fridge, freezer],
    tempRecords: [
      record({ date: '2026-12-23', temperature: '8' }),
      record({ date: '2026-12-24', temperature: '3' }), // back in range
      record({ unitId: 'z1', date: '2026-12-01', temperature: '-5' }), // stale
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].severity, 1);
  assert.match(items[0].detail, /back in range since/);
});

/* ---- corrective actions ---- */

test('only follow-up corrective actions surface, aged by severity, owner kept', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    correctiveActions: [
      corrective({ id: 'today', refId: 'a' }),
      corrective({ id: 'old', refId: 'b', date: '2026-12-20', module: 'deliveries' }),
      corrective({ id: 'risky', refId: 'c', date: '2026-12-24', foodAtRisk: true }),
      corrective({ id: 'done', refId: 'd', followUpNeeded: false }),
    ],
  });
  assert.equal(items.length, 3);
  const byId = new Map(items.map((i) => [i.id, i]));
  assert.equal(byId.get('corrective-today')?.severity, 1);
  assert.equal(byId.get('corrective-today')?.owner, 'Sam');
  assert.equal(byId.get('corrective-today')?.dueLabel, 'Follow-up today');
  // 5 days old + food at risk undiscarded would be 3; plain 5 days is 2.
  assert.equal(byId.get('corrective-old')?.severity, 2);
  assert.equal(byId.get('corrective-old')?.route, '#/app/suppliers');
  // Food at risk, not discarded: at least urgent even at 1 day old.
  assert.equal(byId.get('corrective-risky')?.severity, 2);
  assert.match(byId.get('corrective-risky')?.detail ?? '', /food was at risk/);

  const ancient = buildExceptionsFrom({
    now: at(12),
    correctiveActions: [corrective({ date: '2026-12-10' })],
  });
  assert.equal(ancient[0].severity, 3);
});

/* ---- expiring certificates / training ---- */

test('certificates: expired critical, ≤7d urgent, ≤30d watch, later ignored', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    certificates: [
      cert({ id: 'expired', expiryDate: '2026-12-20' }),
      cert({ id: 'soon', name: 'Supplier cert', category: 'supplier', holder: 'Acme', expiryDate: '2026-12-30' }),
      cert({ id: 'later', name: 'Training', category: 'training', holder: 'Sam', expiryDate: '2027-01-20' }),
      cert({ id: 'fine', expiryDate: '2027-06-01' }),
    ],
  });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => i.severity), [3, 2, 1]);
  assert.equal(items[0].dueLabel, 'Expired 5 days ago');
  assert.equal(items[0].route, '#/app/verify');
  assert.equal(items[1].owner, 'Acme');
  assert.equal(items[1].dueLabel, '5d left');
  assert.equal(items[2].title, 'Training — Sam');
});

test('training records with an expiryDate surface; plain records do not', () => {
  const items = buildExceptionsFrom({
    now: at(12),
    trainingRecords: [
      { id: 't1', staffName: 'Sam', topic: 'Food hygiene', date: '2025-01-10', expiryDate: '2027-01-05' },
      { id: 't2', staffName: 'Jo', topic: 'Allergens', date: '2026-12-01' },
    ],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'expiring');
  assert.equal(items[0].route, '#/app/staff');
  assert.equal(items[0].owner, 'Sam');
});

/* ---- sorting + counts ---- */

const item = (over: Partial<ExceptionItem>): ExceptionItem => ({
  id: 'x',
  kind: 'overdue',
  title: 'T',
  detail: 'D',
  dueLabel: 'Due',
  severity: 1,
  actionLabel: 'Open',
  route: '#/app/today',
  ...over,
});

test('sortExceptions: severity first, then kind priority, stable and non-mutating', () => {
  const input = [
    item({ id: 'watch-temp', kind: 'out_of_range', severity: 1 }),
    item({ id: 'crit-expiry', kind: 'expiring', severity: 3 }),
    item({ id: 'crit-temp', kind: 'out_of_range', severity: 3 }),
    item({ id: 'urgent-overdue', kind: 'overdue', severity: 2 }),
    item({ id: 'crit-corrective', kind: 'corrective', severity: 3 }),
  ];
  const sorted = sortExceptions(input);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ['crit-temp', 'crit-corrective', 'crit-expiry', 'urgent-overdue', 'watch-temp'],
  );
  assert.equal(input[0].id, 'watch-temp', 'input not mutated');
  assert.deepEqual(severityCounts(sorted), { total: 5, critical: 3, urgent: 1, watch: 1 });
});

test('all four kinds aggregate into one ranked list', () => {
  const items = buildExceptionsFrom({
    now: at(19),
    todayTasks: [task({})],
    units: [fridge],
    tempRecords: [record({ temperature: '9' })],
    correctiveActions: [corrective({ id: 'ca-old', refId: 'other', date: '2026-12-10' })],
    certificates: [cert({ expiryDate: '2027-01-20' })],
  });
  assert.deepEqual(
    items.map((i) => i.kind),
    ['out_of_range', 'corrective', 'overdue', 'expiring'],
  );
  assert.deepEqual(severityCounts(items), { total: 4, critical: 2, urgent: 1, watch: 1 });
  for (const i of items) {
    assert.ok(i.title && i.detail && i.dueLabel && i.actionLabel, i.id);
    assert.match(i.route, /^#\/app\//);
  }
});
