import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import {
  missedTaskCompletion,
  validateComplaint,
  validateSicknessRecord,
  validateTrainingRecord,
} from '../src/lib/mpiRecords';
import { MAJESTIC_SEED, importMajesticSeed } from '../src/lib/majesticSeed';
import { expiryAlerts, loadCertificates } from '../src/lib/expiry';
import { correctiveCanSave, correctiveSuggestions, previousCorrective, type CorrectiveAnswers } from '../src/lib/correctiveActions';
import { load, save } from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

/* ---- Supplier certificate seed + alerts ---- */

test('Majestic seed carries the extracted supplier certificate expiries', () => {
  const byHolder = new Map(MAJESTIC_SEED.supplierCertificates.map((c) => [c.holder, c.expiryDate]));
  assert.equal(byHolder.get('Bidfood Auckland'), '2026-08-07'); // expired
  assert.equal(byHolder.get('DKSH'), '2026-11-27'); // expired
  assert.equal(byHolder.get('Molly Woppy'), '2026-11-06'); // expired
  assert.equal(byHolder.get('Anchor'), '2026-12-31'); // expiring
  assert.equal(MAJESTIC_SEED.supplierCertificates.length, MAJESTIC_SEED.suppliers.length);
});

test('seed import puts supplier certs in the expiry store and alerts fire', () => {
  const first = importMajesticSeed();
  assert.equal(first.certificatesAdded, MAJESTIC_SEED.supplierCertificates.length);
  const second = importMajesticSeed();
  assert.equal(second.certificatesAdded, 0); // idempotent

  const certs = loadCertificates();
  assert.equal(certs.filter((c) => c.category === 'supplier').length, 12);
  // As at extraction day: 3 expired + Anchor due-soon (1 day left).
  const alerts = expiryAlerts(certs, '2026-12-30');
  const expired = alerts.filter((a) => a.state === 'expired').map((a) => a.cert.holder).sort();
  assert.deepEqual(expired, ['Bidfood Auckland', 'DKSH', 'Molly Woppy']);
  const anchor = alerts.find((a) => a.cert.holder === 'Anchor');
  assert.equal(anchor?.state, 'due-soon');
  assert.equal(anchor?.daysLeft, 1);
});

test('seed never rolls a hand-renewed supplier certificate back', () => {
  const certs = load<{ holder?: string; expiryDate: string }[]>(STORAGE_KEYS.certificates, []);
  save(STORAGE_KEYS.certificates, certs.map((c) =>
    c.holder === 'Bidfood Auckland' ? { ...c, expiryDate: '2027-08-07' } : c));
  const again = importMajesticSeed();
  assert.equal(again.certificatesAdded, 0);
  assert.equal(
    loadCertificates().find((c) => c.holder === 'Bidfood Auckland')?.expiryDate,
    '2027-08-07',
  );
});

/* ---- Training trainer + trainee signatures ---- */

const training = {
  staffId: 's1', topic: 'Personal hygiene', date: '2026-12-30',
  traineeSignature: 'Melissa', trainerSignature: 'Shivam Singh',
};

test('training record needs both trainee and trainer signatures', () => {
  assert.equal(validateTrainingRecord(training), null);
  assert.match(validateTrainingRecord({ ...training, traineeSignature: '  ' }) ?? '', /Trainee signature/);
  assert.match(validateTrainingRecord({ ...training, trainerSignature: '' }) ?? '', /Trainer signature/);
  assert.match(validateTrainingRecord({ ...training, staffId: '' }) ?? '', /staff member/);
  assert.match(validateTrainingRecord({ ...training, topic: '' }) ?? '', /topic/);
});

/* ---- Sickness return date ---- */

test('sickness return date is optional but cannot precede the sickness date', () => {
  const base = { name: 'Melissa', symptoms: 'Vomiting', date: '2026-12-28', returnDate: '' };
  assert.equal(validateSicknessRecord(base), null); // not back yet
  assert.equal(validateSicknessRecord({ ...base, returnDate: '2026-12-30' }), null);
  assert.match(validateSicknessRecord({ ...base, returnDate: '2026-12-27' }) ?? '', /Return-to-work/);
  assert.match(validateSicknessRecord({ ...base, name: ' ' }) ?? '', /name/);
});

/* ---- Complaints batch/lot + cause ---- */

test('complaint needs affected food, batch/lot and suspected cause', () => {
  const ok = {
    customerName: 'Aroha', complaint: 'Hair in food', affectedFood: 'Chicken wrap',
    batchLot: 'unknown', cause: 'not yet known',
  };
  assert.deepEqual(validateComplaint(ok), {});
  const errors = validateComplaint({ ...ok, affectedFood: '', batchLot: ' ', cause: '' });
  assert.match(errors.affectedFood ?? '', /Affected food/);
  assert.match(errors.batchLot ?? '', /Batch\/lot/);
  assert.match(errors.cause ?? '', /Suspected cause/);
});

/* ---- Corrective prevent-recurrence + food-made-safe mandatory ---- */

const answers = (over: Partial<CorrectiveAnswers> = {}): CorrectiveAnswers => ({
  whatHappened: 'Door left open',
  actionTaken: 'Closed door and rechecked',
  handledBy: 'Aroha',
  foodAtRisk: false,
  foodDiscarded: null,
  followUpNeeded: false,
  foodMadeSafe: 'No food affected',
  preventRecurrence: 'Retrained staff on this check',
  recheckTemperature: '3.8',
  minTemp: 0,
  maxTemp: 5,
  ...over,
});

test('corrective cannot save without food-made-safe and prevent-recurrence', () => {
  assert.equal(correctiveCanSave(answers()), true);
  assert.equal(correctiveCanSave(answers({ foodMadeSafe: '' })), false);
  assert.equal(correctiveCanSave(answers({ foodMadeSafe: '   ' })), false);
  assert.equal(correctiveCanSave(answers({ preventRecurrence: '' })), false);
});

test('suggestions and same-as-previous never pre-answer the mandatory fields', () => {
  for (const s of correctiveSuggestions(9, 0, 5)) {
    assert.equal(s.foodMadeSafe, '');
    assert.equal(s.preventRecurrence, '');
  }
  const prev = previousCorrective('fridge-1-2026-12-30', 'temps', [{
    id: 'ca-1', module: 'temps', refId: 'fridge-2-2026-12-29', date: '2026-12-29',
    whatHappened: 'Door left open', actionTaken: 'Closed door and rechecked',
    foodAtRisk: false, foodDiscarded: false,
    foodMadeSafe: 'No food affected', preventRecurrence: 'Retrained staff on this check',
    handledBy: 'Sam', followUpNeeded: false, createdAt: '2026-12-29T08:00:00.000Z',
  }], '2026-12-30');
  assert.equal(prev?.draft.foodMadeSafe, '');
  assert.equal(prev?.draft.preventRecurrence, '');
});

/* ---- Missed tasks: manager reason + late flag ---- */

test('missed completion needs a manager and a manager reason', () => {
  const base = {
    due: '2026-12-29T06:00:00', performedDate: '2026-12-30',
    managerReason: 'Busy service, check done next morning',
    isManager: true, enteredAt: '2026-12-30T09:00:00.000Z',
  };
  assert.match(String(missedTaskCompletion({ ...base, isManager: false })), /Only a manager/);
  assert.match(String(missedTaskCompletion({ ...base, managerReason: ' ' })), /Manager reason/);
  assert.match(String(missedTaskCompletion({ ...base, performedDate: '2026-12-31' })), /future/);
});

test('missed completion flags late performance and late entry separately', () => {
  const late = missedTaskCompletion({
    due: '2026-12-29T06:00:00', performedDate: '2026-12-30',
    managerReason: 'Done next morning', isManager: true,
    enteredAt: '2026-12-30T09:00:00.000Z',
  });
  assert.deepEqual(late, { late: true, lateEntry: true });

  const lateEntryOnly = missedTaskCompletion({
    due: '2026-12-29T06:00:00', performedDate: '2026-12-29',
    managerReason: 'Done on the day, entered late', isManager: true,
    enteredAt: '2026-12-30T09:00:00.000Z',
  });
  assert.deepEqual(lateEntryOnly, { late: false, lateEntry: true });
});

/* ---- UI wiring (source guards: no DOM test harness in this repo) ---- */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('forms expose the new MPI fields', () => {
  const trainingUi = read('src/components/StaffTraining.tsx');
  assert.match(trainingUi, /Trainee signature \*/);
  assert.match(trainingUi, /Trainer signature \*/);
  assert.match(trainingUi, /Return-to-work date/);
  assert.match(trainingUi, /validateTrainingRecord/);
  assert.match(trainingUi, /validateSicknessRecord/);

  const complaintsUi = read('src/components/CustomerComplaints.tsx');
  assert.match(complaintsUi, /Batch \/ Lot \*/);
  assert.match(complaintsUi, /Suspected Cause \*/);
  assert.match(complaintsUi, /validateComplaint\(form\)/);

  const correctiveUi = read('src/components/CorrectiveActionScreen.tsx');
  assert.match(correctiveUi, /How was the food made safe\? \*/);
  assert.match(correctiveUi, /What will prevent this happening again\? \*/);

});
