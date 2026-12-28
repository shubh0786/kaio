import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();

import {
  assignmentCounts, assignmentState, completeAssignment, createAssignment,
  loadTrainingAssignments, saveTrainingAssignments, sortedPendingAssignments,
} from '../src/lib/chompAdmin';
import {
  createEquipmentItem, equipmentCounts, equipmentDueState, loadEquipment,
  logEquipmentService, sanitizeEquipment, saveEquipment, sortedEquipment,
} from '../src/lib/equipment';
import { computeWeeklyDigest, formatWeeklyDigestText } from '../src/lib/weeklyDigest';

const TODAY = '2026-12-28';

test('training assignments: state, counts and urgency order', () => {
  const mk = (id: string, dueDate: string, status: 'pending' | 'done' = 'pending') => ({
    ...createAssignment({ id, staffId: 's1', topic: `Topic ${id}`, assignedBy: 'Mgr', nowIso: '2026-12-20T00:00:00Z', dueDate }),
    status,
  });
  const list = [mk('a', '2026-12-20'), mk('b', '2027-01-02'), mk('c', '2027-02-01'), mk('d', ''), mk('e', '2026-12-01', 'done')];
  assert.equal(assignmentState(list[0], TODAY), 'overdue');
  assert.equal(assignmentState(list[1], TODAY), 'due-soon'); // within 7 days
  assert.equal(assignmentState(list[2], TODAY), 'pending');
  assert.equal(assignmentState(list[3], TODAY), 'pending'); // no due date
  assert.equal(assignmentState(list[4], TODAY), 'done');
  assert.deepEqual(assignmentCounts(list, TODAY), { pending: 4, overdue: 1, dueSoon: 1, done: 1 });
  assert.deepEqual(sortedPendingAssignments(list, TODAY).map((a) => a.id), ['a', 'b', 'c', 'd']);
});

test('training assignments: create validation + complete links record + round-trip', () => {
  assert.throws(() => createAssignment({ id: 'x', staffId: '', topic: 'T', assignedBy: '', nowIso: '' }), /staff member/);
  assert.throws(() => createAssignment({ id: 'x', staffId: 's', topic: ' ', assignedBy: '', nowIso: '' }), /topic/);
  assert.throws(() => createAssignment({ id: 'x', staffId: 's', topic: 'T', assignedBy: '', nowIso: '', dueDate: '28/12/2026' }), /dd\/mm\/yyyy/);
  const a = createAssignment({ id: 'a1', staffId: 's1', topic: 'Personal hygiene', assignedBy: 'Mgr', nowIso: '2026-12-28T00:00:00Z', dueDate: '2027-01-05' });
  const done = completeAssignment([a], 'a1', { completedBy: 'Mgr', nowIso: '2026-12-28T01:00:00Z', trainingId: 't1' });
  assert.equal(done[0].status, 'done');
  assert.equal(done[0].trainingId, 't1');
  // Completing twice is a no-op.
  assert.equal(completeAssignment(done, 'a1', { completedBy: 'X', nowIso: 'y', trainingId: 't2' })[0].trainingId, 't1');
  assert.equal(saveTrainingAssignments(done), true);
  assert.deepEqual(loadTrainingAssignments(), done);
});

test('equipment: due states, counts, sorting, service log', () => {
  const fridge = createEquipmentItem({ id: 'e1', name: 'Walk-in chiller', kind: 'Fridge', location: 'Kitchen', serviceDueDate: '2026-12-20' });
  const probe = createEquipmentItem({ id: 'e2', name: 'Probe thermometer', kind: 'Thermometer', serviceDueDate: '2027-01-15' });
  const oven = createEquipmentItem({ id: 'e3', name: 'Deck oven', kind: 'Oven', serviceDueDate: '2027-06-01', status: 'Out of service' });
  const spare = createEquipmentItem({ id: 'e4', name: 'Spare freezer', kind: 'Freezer' });
  const list = [oven, spare, probe, fridge];
  assert.equal(equipmentDueState(fridge, TODAY), 'overdue');
  assert.equal(equipmentDueState(probe, TODAY), 'due-soon');
  assert.equal(equipmentDueState(oven, TODAY), 'ok');
  assert.equal(equipmentDueState(spare, TODAY), 'no-date');
  assert.deepEqual(equipmentCounts(list, TODAY), { total: 4, overdue: 1, dueSoon: 1, outOfService: 1 });
  assert.deepEqual(sortedEquipment(list, TODAY).map((i) => i.id), ['e1', 'e2', 'e3', 'e4']);

  const serviced = logEquipmentService(list, 'e1', {
    entryId: 'svc1', date: TODAY, by: 'Tech Co', notes: 'Regassed', nextDueDate: '2027-06-28',
  });
  const after = serviced.find((i) => i.id === 'e1')!;
  assert.equal(after.serviceDueDate, '2027-06-28');
  assert.equal(after.serviceLog.length, 1);
  assert.equal(after.serviceLog[0].by, 'Tech Co');
  assert.equal(equipmentDueState(after, TODAY), 'ok');
  assert.throws(() => logEquipmentService(list, 'e1', { entryId: 'x', date: '28/12/2026', by: '' }), /dd\/mm\/yyyy/);
  assert.throws(() => createEquipmentItem({ id: 'x', name: ' ', kind: 'Other' }), /name/);
});

test('equipment: sanitize drops junk, storage round-trip', () => {
  const clean = sanitizeEquipment([
    { id: 'e1', name: ' Chiller ', kind: 'Fridge', serviceDueDate: '2027-01-05', serviceLog: [{ date: '2026-12-01', by: 'A' }, { date: 'junk' }] },
    { name: '' }, 'nope', null,
    { id: 'e2', name: 'Mystery', kind: 'Spaceship', status: 'Floating', serviceDueDate: 'soon' },
  ]);
  assert.equal(clean.length, 2);
  assert.equal(clean[0].name, 'Chiller');
  assert.equal(clean[0].serviceLog.length, 1);
  assert.equal(clean[1].kind, 'Other');
  assert.equal(clean[1].status, 'In use');
  assert.equal(clean[1].serviceDueDate, '');
  assert.equal(saveEquipment(clean), true);
  assert.deepEqual(loadEquipment(), clean);
});

test('weekly digest: checks %, temps, corrective, training, expiry, text', () => {
  const digest = computeWeeklyDigest({
    today: TODAY,
    venue: 'Test Cafe',
    openDates: ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'],
    units: [{ id: 'u1', minTemp: 0, maxTemp: 5 }],
    tempRecords: [
      { unitId: 'u1', date: '2026-12-22', temperature: '3.5' },
      { unitId: 'u1', date: '2026-12-23', temperature: '8.0' }, // out of range
      { unitId: 'u1', date: '2026-12-28', temperature: '4.0' },
      { unitId: 'u1', date: '2026-12-01', temperature: '9.0' }, // outside window
    ],
    diary: { '2026-12-22': { openingChecks: [true] }, '2026-12-28': { closingChecks: [true] } },
    cleaningDates: ['2026-12-22'],
    deliveryDates: ['2026-12-23', '2026-12-27', '2026-12-01'],
    corrective: [
      { date: '2026-12-23', followUpNeeded: true },
      { date: '2026-12-24', followUpNeeded: false },
      { date: '2026-11-01', followUpNeeded: true },
    ],
    assignments: [
      createAssignment({ id: 'a1', staffId: 's1', topic: 'Personal hygiene', assignedBy: 'Mgr', nowIso: '', dueDate: '2026-12-20' }),
      createAssignment({ id: 'a2', staffId: 's2', topic: 'Cooling and freezing', assignedBy: 'Mgr', nowIso: '', dueDate: '2027-01-02' }),
    ],
    staffNames: { s1: 'Alex', s2: 'Sam' },
    certificates: [{ id: 'c1', name: 'Food registration', category: 'registration', expiryDate: '2027-01-10' }],
    documents: [{ id: 'd1', folder: 'Licences', title: 'Liquor licence', expiryDate: '2026-12-01', owner: '', notes: '', link: '' }],
    equipment: [createEquipmentItem({ id: 'e1', name: 'Chiller', kind: 'Fridge', serviceDueDate: '2026-12-01' })],
    verifierScore: 82,
    verifierLabel: 'Nearly ready',
  });
  assert.equal(digest.from, '2026-12-22');
  assert.equal(digest.checksExpected, 21); // 7 days x (1 unit + diary + cleaning)
  assert.equal(digest.checksDone, 6); // 3 temps + 2 diary + 1 cleaning
  assert.equal(digest.checksMissed, 15);
  assert.equal(digest.checksPct, 29);
  assert.equal(digest.tempsOutOfRange, 1);
  assert.equal(digest.correctiveOpen, 1);
  assert.equal(digest.correctiveClosed, 1);
  assert.equal(digest.deliveries, 2);
  assert.equal(digest.trainingOverdue, 1);
  assert.equal(digest.trainingDueSoon, 1);
  assert.match(digest.trainingOverdueNames[0], /Alex — Personal hygiene \(due 20 Dec 2026\)/);
  assert.equal(digest.expiring.length, 2);
  assert.equal(digest.equipmentOverdue, 1);

  const text = formatWeeklyDigestText(digest);
  assert.match(text, /Kaio weekly summary — Test Cafe/);
  assert.match(text, /22 Dec 2026 to 28 Dec 2026/);
  assert.match(text, /Checks: 6 of 21 done \(29%\), 15 missed\./);
  assert.match(text, /Verifier readiness: 82\/100/);
  assert.match(text, /does not email this summary/);
});

test('weekly digest: no units set up scores nothing, honestly', () => {
  const digest = computeWeeklyDigest({
    today: TODAY, venue: '', openDates: [TODAY], units: [], tempRecords: [],
    diary: {}, cleaningDates: [], deliveryDates: [], corrective: [],
    assignments: [], staffNames: {}, certificates: [], documents: [],
    equipment: [], verifierScore: 0, verifierLabel: 'Getting started',
  });
  assert.equal(digest.checksPct, null);
  assert.match(formatWeeklyDigestText(digest), /no daily checks set up yet/);
});
