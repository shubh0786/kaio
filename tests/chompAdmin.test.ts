import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHOMP_ADMIN_KEYS, DOCUMENT_FOLDERS, SUPPLIER_PROFILE_FIELDS, TASK_CATEGORIES,
  activeReceivers, documentAlerts, documentsByFolder, expandWeeklyClosed,
  isClosedOn, isWeeklyClosedDay, loadDocuments, loadReceivers,
  loadSupplierExtras, loadTaskTemplates, loadTeamAccess, loadWeeklyClosedRules,
  pendingAssignmentsFor, photoSatisfied, reassignTraining, reviewFor,
  sanitizeDocuments, sanitizeReceivers, sanitizeTaskTemplates,
  sanitizeWeeklyClosedRules, saveDocuments, saveReceivers, saveSupplierExtras,
  saveTaskTemplates, saveTeamAccess, saveWeeklyClosedRules,
  supplierProfileCompleteness, tasksByCategory, teamAccessFor,
  upsertSupplierExtras, upsertTeamAccess, verifyTraining, weekdayOf,
  type AdminDocument, type AdminTaskTemplate,
} from '../src/lib/chompAdmin';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

test('all new storage keys are kaio- prefixed', () => {
  for (const key of Object.values(CHOMP_ADMIN_KEYS)) assert.ok(key.startsWith('kaio-'), key);
});

test('supplier profile has 12 canonical fields incl. address; extras complete it', () => {
  assert.equal(SUPPLIER_PROFILE_FIELDS.length, 12);
  assert.ok(SUPPLIER_PROFILE_FIELDS.includes('address'));
  // Shape of the pre-existing Supplier record (10 fields, no address/website).
  const existing = {
    id: 's1', name: 'Bidfood', contactPerson: 'Sam', email: 'sam@example.nz',
    phone: '0800 000', productsSupplied: 'Dairy', registrationNumber: 'RMP1',
    registrationType: 'RMP', approved: true, notes: 'Deliver to rear door',
  };
  const before = supplierProfileCompleteness(existing, undefined);
  assert.equal(before.filled, 9); // 9 of the canonical 12 (registrationVerified is a 13th)
  assert.deepEqual(before.missing, ['address', 'website', 'deliveryDays']);

  const extras = upsertSupplierExtras([], {
    supplierId: 's1', address: '1 Main St, Auckland', website: 'https://example.nz',
    deliveryDays: 'Mon, Wed', accountNumber: 'A-1', orderCutoff: '2pm',
  });
  const after = supplierProfileCompleteness(existing, extras[0]);
  assert.equal(after.filled, 12);
  assert.deepEqual(after.missing, []);

  // Upsert replaces, all-blank extras are dropped, and it round-trips.
  const replaced = upsertSupplierExtras(extras, { ...extras[0], address: '2 Main St' });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].address, '2 Main St');
  assert.equal(upsertSupplierExtras(replaced, {
    supplierId: 's1', address: '', website: '', deliveryDays: '', accountNumber: '', orderCutoff: '',
  }).length, 0);
  saveSupplierExtras(extras);
  assert.deepEqual(loadSupplierExtras(), extras);
  assert.ok(store.getItem(CHOMP_ADMIN_KEYS.supplierExtras));
});

test('receivers sanitize, default active, and round-trip', () => {
  const receivers = sanitizeReceivers([
    { id: 'r1', name: ' Aroha ', role: 'Chef', phone: '021 000' },
    { id: 'r2', name: 'Ben', active: false },
    { name: '  ' },
    'junk',
  ]);
  assert.equal(receivers.length, 2);
  assert.equal(receivers[0].name, 'Aroha');
  assert.equal(receivers[0].active, true);
  assert.deepEqual(activeReceivers(receivers).map((r) => r.id), ['r1']);
  saveReceivers(receivers);
  assert.deepEqual(loadReceivers(), receivers);
});

const doc = (patch: Partial<AdminDocument>): AdminDocument => ({
  id: 'd1', folder: 'Licences', title: 'Food registration', expiryDate: '',
  owner: '', notes: '', link: '', ...patch,
});

test('documents: six folders, grouping, expiry alerts sorted by urgency', () => {
  assert.deepEqual([...DOCUMENT_FOLDERS], ['Plan', 'Task', 'Staff', 'Licences', 'SOP', 'Menus']);
  const docs = sanitizeDocuments([
    doc({ id: 'a', folder: 'Licences', expiryDate: '2026-12-20' }), // expired 5d before 25th
    doc({ id: 'b', folder: 'SOP', title: 'Cleaning SOP', expiryDate: '2027-01-10' }), // due in 16d
    doc({ id: 'c', folder: 'Menus', title: 'Summer menu', expiryDate: '2027-06-01' }), // ok
    doc({ id: 'd', folder: 'Plan', title: 'Food control plan' }), // no expiry
    { id: 'e', folder: 'Bogus', title: 'Odd', expiryDate: 'not-a-date' },
  ]);
  assert.equal(docs[4].folder, 'Plan'); // unknown folder falls back
  assert.equal(docs[4].expiryDate, '');

  const grouped = documentsByFolder(docs);
  assert.equal(grouped.Licences.length, 1);
  assert.equal(grouped.Plan.length, 2);

  const alerts = documentAlerts(docs, '2026-12-25');
  assert.deepEqual(alerts.map((a) => [a.document.id, a.state, a.daysLeft]), [
    ['a', 'expired', -5],
    ['b', 'due-soon', 16],
  ]);
  assert.match(alerts[0].message, /expired 5 days ago/);
  assert.equal(documentAlerts([doc({ expiryDate: '2026-12-25' })], '2026-12-25')[0].daysLeft, 0);

  saveDocuments(docs);
  assert.deepEqual(loadDocuments(), docs);
});

test('weekly closed rules: weekday maths, bounds, expansion, combined check', () => {
  assert.equal(weekdayOf('2026-12-28'), 1); // Monday
  const rules = sanitizeWeeklyClosedRules([
    { id: 'w1', weekdays: [1, 1, 9, 'x'], note: 'Closed Mondays' },
    { id: 'w2', weekdays: [0], from: '2027-01-01', until: '2027-01-31' },
    { id: 'w3', weekdays: [] },
  ]);
  assert.equal(rules.length, 2);
  assert.deepEqual(rules[0].weekdays, [1]);

  assert.equal(isWeeklyClosedDay('2026-12-28', rules), true); // Monday
  assert.equal(isWeeklyClosedDay('2026-12-29', rules), false); // Tuesday
  assert.equal(isWeeklyClosedDay('2026-12-27', rules), false); // Sunday, before w2 bounds
  assert.equal(isWeeklyClosedDay('2027-01-03', rules), true); // Sunday within bounds

  assert.deepEqual(
    expandWeeklyClosed('2026-12-25', '2027-01-05', rules),
    ['2026-12-28', '2027-01-03', '2027-01-04'],
  );
  assert.deepEqual(expandWeeklyClosed('2027-01-05', '2026-12-25', rules), []);

  // Combined with the pre-existing one-off ranges.
  const ranges = [{ id: 'c1', from: '2026-12-25', to: '2026-12-26' }];
  assert.equal(isClosedOn('2026-12-25', ranges, rules), true);
  assert.equal(isClosedOn('2026-12-28', ranges, rules), true);
  assert.equal(isClosedOn('2026-12-29', ranges, rules), false);

  saveWeeklyClosedRules(rules);
  assert.deepEqual(loadWeeklyClosedRules(), rules);
});

test('team app/no-app flag defaults to no-app and upserts', () => {
  assert.deepEqual(teamAccessFor([], 'staff-1'),
    { staffId: 'staff-1', hasApp: false, inviteStatus: 'not-invited' });
  let list = upsertTeamAccess([], { staffId: 'staff-1', hasApp: true, inviteStatus: 'invited' });
  list = upsertTeamAccess(list, { staffId: 'staff-1', hasApp: true, inviteStatus: 'active' });
  assert.equal(list.length, 1);
  assert.equal(teamAccessFor(list, 'staff-1').inviteStatus, 'active');
  saveTeamAccess(list);
  assert.deepEqual(loadTeamAccess(), list);
});

test('training verify and reassign workflow', () => {
  assert.equal(reviewFor([], 't1').status, 'pending');

  const verified = verifyTraining([], 't1', 'Shubh', '2026-12-25T09:00:00Z');
  assert.equal(reviewFor(verified, 't1').status, 'verified');
  assert.equal(reviewFor(verified, 't1').verifiedBy, 'Shubh');

  const { reviews, assignments } = reassignTraining([], [], {
    trainingId: 't2', topic: 'Allergen management', toStaffId: 'staff-2',
    assignedBy: 'Shubh', nowIso: '2026-12-25T09:00:00Z',
    dueDate: '2027-01-15', assignmentId: 'a1',
  });
  assert.equal(reviewFor(reviews, 't2').status, 'reassigned');
  assert.equal(reviewFor(reviews, 't2').reassignedToStaffId, 'staff-2');
  assert.equal(assignments.length, 1);
  assert.deepEqual(pendingAssignmentsFor(assignments, 'staff-2').map((a) => a.topic),
    ['Allergen management']);
  assert.equal(assignments[0].sourceTrainingId, 't2');
  assert.equal(pendingAssignmentsFor(assignments, 'staff-1').length, 0);
});

test('task templates: five categories incl. Supporting, segment, photo policy', () => {
  assert.deepEqual([...TASK_CATEGORIES], ['Food', 'Equipment', 'Team', 'Facility', 'Supporting']);
  const tasks = sanitizeTaskTemplates([
    { id: 'k1', name: 'Chiller temps', category: 'Food', segment: 'Kitchen', photoRequirement: 'required', instructions: 'Probe top shelf; must be ≤5°C.' },
    { id: 'k2', name: 'Restock napkins', category: 'Supporting', segment: 'FOH', photoRequirement: 'optional', instructions: '' },
    { id: 'k3', name: 'Odd', category: 'Nope', segment: 'Bar', photoRequirement: 'sometimes' },
  ]);
  assert.equal(tasks[2].category, 'Food');
  assert.equal(tasks[2].segment, 'Kitchen');
  assert.equal(tasks[2].photoRequirement, 'off');

  const grouped = tasksByCategory(tasks);
  assert.equal(grouped.Supporting[0].segment, 'FOH');
  assert.equal(grouped.Food.length, 2);

  assert.equal(photoSatisfied(tasks[0], false), false); // required, no photo
  assert.equal(photoSatisfied(tasks[0], true), true);
  assert.equal(photoSatisfied(tasks[1], false), true); // optional
  assert.equal(photoSatisfied(tasks[2] as AdminTaskTemplate, false), true); // off

  saveTaskTemplates(tasks);
  assert.deepEqual(loadTaskTemplates(), tasks);
});
