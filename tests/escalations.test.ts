import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  acknowledgeEscalation,
  buildEscalations,
  clearEscalationAck,
  escalationLevel,
  loadEscalationAcks,
  loadMissedEscalationTasks,
  managerAlertList,
  pruneEscalationAcks,
  snoozeEscalation,
  todayTasksToEscalationTasks,
  unacknowledgedCount,
  ESCALATION_ACKS_KEY,
  type EscalationTaskInput,
} from '../src/lib/escalations';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

// Local-time anchor so "next calendar day" cases don't depend on the
// timezone the tests run in: Wednesday 2026-12-23, 10:00 local.
const NOW = new Date(2026, 11, 23, 10, 0, 0);
const MIN = 60_000;
const HOUR = 3_600_000;
const at = (offsetMs: number) => NOW.getTime() + offsetMs;

test('escalationLevel thresholds: ok / due_soon boundary at 60 min', () => {
  assert.equal(escalationLevel(at(4 * HOUR), NOW), 'ok');
  assert.equal(escalationLevel(at(60 * MIN + 1), NOW), 'ok');
  assert.equal(escalationLevel(at(60 * MIN), NOW), 'due_soon');
  assert.equal(escalationLevel(at(1 * MIN), NOW), 'due_soon');
  assert.equal(escalationLevel(at(0), NOW), 'due_soon'); // exactly due, not yet past
});

test('escalationLevel thresholds: overdue >0, escalated >2h, critical >6h', () => {
  assert.equal(escalationLevel(at(-1), NOW), 'overdue');
  assert.equal(escalationLevel(at(-2 * HOUR), NOW), 'overdue');
  assert.equal(escalationLevel(at(-2 * HOUR - 1), NOW), 'escalated');
  assert.equal(escalationLevel(at(-6 * HOUR), NOW), 'escalated');
  assert.equal(escalationLevel(at(-6 * HOUR - 1), NOW), 'critical');
  assert.equal(escalationLevel(at(-30 * HOUR), NOW), 'critical');
});

test('escalationLevel: still undone next calendar day is critical', () => {
  // Due 23:50 yesterday, now 00:10 today — only 20 min past due.
  const due = new Date(2026, 11, 22, 23, 50);
  const now = new Date(2026, 11, 23, 0, 10);
  assert.equal(escalationLevel(due, now), 'critical');
  // Same clock times but same day stays overdue.
  assert.equal(
    escalationLevel(new Date(2026, 11, 23, 9, 40), new Date(2026, 11, 23, 10, 0)),
    'overdue',
  );
});

test('escalationLevel: completed and unparseable are ok; accepts string/Date/number', () => {
  assert.equal(escalationLevel(at(-30 * HOUR), NOW, true), 'ok');
  assert.equal(escalationLevel('not a date', NOW), 'ok');
  assert.equal(escalationLevel(NaN, NOW), 'ok');
  assert.equal(escalationLevel(new Date(at(-30 * MIN)).toISOString(), NOW), 'overdue');
  assert.equal(escalationLevel(new Date(at(-30 * MIN)), NOW.getTime()), 'overdue');
});

const task = (id: string, offsetMs: number, extra: Partial<EscalationTaskInput> = {}): EscalationTaskInput => ({
  id,
  label: `Task ${id}`,
  dueAt: at(offsetMs),
  ...extra,
});

test('buildEscalations filters ok/completed and sorts most urgent first', () => {
  const alerts = buildEscalations(
    [
      task('soon', 30 * MIN),
      task('later', 5 * HOUR),
      task('done', -10 * HOUR, { completed: true }),
      task('crit', -7 * HOUR),
      task('over', -30 * MIN),
      task('esc', -3 * HOUR),
      task('over-older', -90 * MIN),
    ],
    NOW,
  );
  assert.deepEqual(
    alerts.map((a) => [a.id, a.level]),
    [
      ['crit', 'critical'],
      ['esc', 'escalated'],
      ['over-older', 'overdue'], // same level: earliest due first
      ['over', 'overdue'],
      ['soon', 'due_soon'],
    ],
  );
  assert.equal(alerts[2].overdueMs, 90 * MIN);
  assert.equal(alerts[4].dueInMs, 30 * MIN);
  assert.equal(unacknowledgedCount(alerts), 5);
});

test('buildEscalations includeOk keeps ok tasks, sorted last', () => {
  const alerts = buildEscalations([task('later', 5 * HOUR), task('over', -MIN)], NOW, { includeOk: true });
  assert.deepEqual(alerts.map((a) => a.level), ['overdue', 'ok']);
});

test('acknowledge/snooze persistence round-trips via kaio-escalation-acks', () => {
  acknowledgeEscalation('a', 'overdue', NOW);
  snoozeEscalation('b', 30, NOW);
  const raw = JSON.parse(store.getItem(ESCALATION_ACKS_KEY) ?? '{}');
  assert.equal(raw.a.acknowledgedAt, NOW.getTime());
  assert.equal(raw.a.acknowledgedLevel, 'overdue');
  assert.equal(raw.b.snoozedUntil, NOW.getTime() + 30 * MIN);

  const acks = loadEscalationAcks();
  assert.equal(acks.a.acknowledgedLevel, 'overdue');
  assert.equal(acks.b.snoozedUntil, NOW.getTime() + 30 * MIN);

  clearEscalationAck('a');
  assert.equal(loadEscalationAcks().a, undefined);
  assert.ok(loadEscalationAcks().b);
});

test('loadEscalationAcks tolerates corrupt / malformed stored values', () => {
  store.setItem(ESCALATION_ACKS_KEY, '{not json');
  assert.deepEqual(loadEscalationAcks(), {});
  store.setItem(ESCALATION_ACKS_KEY, JSON.stringify({
    good: { acknowledgedAt: 123, acknowledgedLevel: 'escalated' },
    badLevel: { acknowledgedAt: 123, acknowledgedLevel: 'nope' },
    junk: 'x',
    empty: {},
  }));
  const acks = loadEscalationAcks();
  assert.deepEqual(Object.keys(acks).sort(), ['badLevel', 'good']);
  assert.equal(acks.badLevel.acknowledgedLevel, undefined);
});

test('acknowledged tasks stay listed but sort after unacknowledged at same level', () => {
  const alerts = buildEscalations(
    [task('acked', -90 * MIN), task('fresh', -30 * MIN)],
    NOW,
    { acks: { acked: { acknowledgedAt: at(-10 * MIN), acknowledgedLevel: 'overdue' } } },
  );
  assert.deepEqual(alerts.map((a) => a.id), ['fresh', 'acked']);
  assert.equal(alerts[1].acknowledged, true);
  assert.equal(unacknowledgedCount(alerts), 1);
});

test('an ack stops covering the task once it escalates past the acked level', () => {
  const acks = { t: { acknowledgedAt: at(-3 * HOUR), acknowledgedLevel: 'overdue' as const } };
  // Now escalated (>2h past due): no longer acknowledged.
  const [alert] = buildEscalations([task('t', -3 * HOUR)], NOW, { acks });
  assert.equal(alert.level, 'escalated');
  assert.equal(alert.acknowledged, false);
  assert.equal(alert.acknowledgedAt, undefined);
});

test('snoozed tasks are hidden until the snooze expires, then return escalated', () => {
  snoozeEscalation('t', 60, NOW);
  const tasks = [task('t', -30 * MIN)];
  assert.deepEqual(managerAlertList(NOW, tasks), []);
  // includeSnoozed surfaces it for inspection.
  const [snoozed] = buildEscalations(tasks, NOW, { acks: loadEscalationAcks(), includeSnoozed: true });
  assert.equal(snoozed.snoozedUntil, NOW.getTime() + 60 * MIN);
  // 61 minutes later it is back, now escalated by age (>2h past due is
  // not reached; 91 min past due is still overdue — check level rises
  // with a longer jump instead).
  const later = new Date(NOW.getTime() + 61 * MIN);
  assert.equal(managerAlertList(later, tasks)[0].level, 'overdue');
  const muchLater = new Date(NOW.getTime() + 3 * HOUR);
  assert.equal(managerAlertList(muchLater, tasks)[0].level, 'escalated');
});

test('pruneEscalationAcks drops entries for tasks that no longer exist', () => {
  acknowledgeEscalation('keep', 'overdue', NOW);
  acknowledgeEscalation('gone', 'overdue', NOW);
  const acks = pruneEscalationAcks(['keep']);
  assert.deepEqual(Object.keys(acks), ['keep']);
  assert.deepEqual(Object.keys(loadEscalationAcks()), ['keep']);
});

test('todayTasksToEscalationTasks anchors daily 2pm, periodic 6pm, review by age', () => {
  const inputs = todayTasksToEscalationTasks(
    [
      { id: 'diary', label: 'Daily diary', due: 'Daily', status: 'due', tab: 'diary' },
      { id: 'cleaning-deep', label: 'Weekly deep clean', due: 'Weekly', status: 'due', tab: 'cleaning' },
      { id: 'temp-u1', label: 'Temperature check', location: 'Prep fridge', due: 'Daily', status: 'completed', tab: 'temps' },
      { id: 'review', label: '4-week review', location: '40 days overdue', due: 'Overdue', status: 'overdue', tab: 'review' },
    ],
    NOW, // 10:00
  );
  const byId = Object.fromEntries(inputs.map((t) => [t.id, t]));
  assert.equal(new Date(byId.diary.dueAt as number).getHours(), 14);
  assert.equal(new Date(byId['cleaning-deep'].dueAt as number).getHours(), 18);
  assert.equal(byId['temp-u1'].completed, true);
  assert.equal(byId.review.dueAt, NOW.getTime() - 40 * 86_400_000);
  assert.equal(byId.diary.source, 'today');

  // At 10am nothing daily is due_soon yet; the review is critical.
  const alerts = buildEscalations(inputs, NOW);
  assert.deepEqual(alerts.map((a) => [a.id, a.level]), [['review', 'critical']]);
  // At 1:30pm the diary is due_soon; by 4:30pm it is escalated.
  const afternoon = new Date(2026, 11, 23, 13, 30);
  assert.equal(buildEscalations(inputs, afternoon).find((a) => a.id === 'diary')?.level, 'due_soon');
  const late = new Date(2026, 11, 23, 16, 30);
  assert.equal(buildEscalations(inputs, late).find((a) => a.id === 'diary')?.level, 'escalated');
});

test('managerAlertList reads stored missed tasks and applies acks', () => {
  store.setItem(STORAGE_KEYS.missedTasks, JSON.stringify([
    {
      id: 'fridge',
      name: 'Fridge Temperatures',
      tasks: [
        { id: 'f1', name: 'Walk-in chiller', due: new Date(at(-3 * HOUR)).toISOString() },
        { id: 'f2', name: 'Display fridge 1', due: new Date(at(30 * MIN)).toISOString() },
        { id: 'broken', name: 'No due time' },
      ],
    },
    { id: 'junk', name: 'Junk', tasks: 'nope' },
  ]));

  const missed = loadMissedEscalationTasks();
  assert.deepEqual(missed.map((t) => t.id), ['missed-f1', 'missed-f2']);
  assert.equal(missed[0].location, 'Fridge Temperatures');
  assert.equal(missed[0].source, 'missed');

  let alerts = managerAlertList(NOW);
  assert.deepEqual(
    alerts.map((a) => [a.id, a.level]),
    [['missed-f1', 'escalated'], ['missed-f2', 'due_soon']],
  );

  acknowledgeEscalation('missed-f1', 'escalated', NOW);
  alerts = managerAlertList(NOW);
  assert.equal(alerts.find((a) => a.id === 'missed-f1')?.acknowledged, true);
  assert.equal(unacknowledgedCount(alerts), 1);
});

test('managerAlertList merges extra tasks and survives empty/corrupt storage', () => {
  assert.deepEqual(managerAlertList(NOW), []);
  store.setItem(STORAGE_KEYS.missedTasks, '{corrupt');
  assert.deepEqual(managerAlertList(NOW), []);
  store.setItem(STORAGE_KEYS.missedTasks, JSON.stringify({ not: 'an array' }));
  const alerts = managerAlertList(NOW, [task('extra', -MIN)]);
  assert.deepEqual(alerts.map((a) => a.id), ['extra']);
});
