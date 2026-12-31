import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHOMP_KEYS, DIARY_TOPICS, addChompRecord, assessCalibration, assessCooling,
  assessHotHolding, assessReceivingItem, boilingPointAtAltitude,
  deleteChompRecord, listChompRecords, receivingIssues, receivingTempChips, summariseRecord, validateRecord,
  type ReceivingSendingRecord,
} from '../src/lib/chompRecords';
import { listAuditTrail } from '../src/lib/auditTrail';
import type { SignOff } from '../src/lib/pinAuth';
import { installLocalStorageStub } from './localStorageStub';

beforeEach(() => {
  installLocalStorageStub();
});

const signed: SignOff = { staffName: 'Shubh', signed: true, signedAt: '2026-12-25T00:00:00.000Z' };
const base = { id: 'r1', date: '2026-12-25', recorder: 'Shubh', signed: false, createdAt: '2026-12-25T00:00:00.000Z' };

const receiving = (over: Partial<ReceivingSendingRecord> = {}): ReceivingSendingRecord => ({
  ...base,
  direction: 'receiving',
  supplierId: 's1',
  supplierName: 'Bidfood',
  items: [
    { id: 'i1', name: 'Milk', storageClass: 'chilled', tempC: 3.5, quantity: '6', unit: 'packs', batch: 'M123' },
    { id: 'i2', name: 'Chips', storageClass: 'frozen', tempC: -20, quantity: '2', unit: 'boxes', frozenFirm: true },
    { id: 'i3', name: 'Flour', storageClass: 'dry', tempC: null, quantity: '1', unit: 'bags' },
  ],
  problems: false,
  problemDetail: '',
  correctiveAction: '',
  photoDataUrl: '',
  ...over,
});

test('all storage keys are kaio- prefixed and unique', () => {
  const keys = Object.values(CHOMP_KEYS);
  assert.ok(keys.every((k) => k.startsWith('kaio-')));
  assert.equal(new Set(keys).size, keys.length);
});

test('receiving categories: chilled ≤5, shellfish ≤10, hot ≥60, frozen firm, dry n/a', () => {
  const item = (over: object) => ({ id: 'a', name: 'X', quantity: '1', tempC: null, storageClass: 'chilled', ...over } as never);
  assert.equal(assessReceivingItem(item({ tempC: 5 })), 'pass');
  assert.equal(assessReceivingItem(item({ tempC: 5.1 })), 'fail');
  assert.equal(assessReceivingItem(item({ storageClass: 'live-shellfish', tempC: 10 })), 'pass');
  assert.equal(assessReceivingItem(item({ storageClass: 'live-shellfish', tempC: 10.1 })), 'fail');
  assert.equal(assessReceivingItem(item({ storageClass: 'hot', tempC: 60 })), 'pass');
  assert.equal(assessReceivingItem(item({ storageClass: 'hot', tempC: 59 })), 'fail');
  assert.equal(assessReceivingItem(item({ storageClass: 'frozen', frozenFirm: true })), 'pass');
  assert.equal(assessReceivingItem(item({ storageClass: 'frozen', frozenFirm: false, tempC: -20 })), 'fail');
  assert.equal(assessReceivingItem(item({ storageClass: 'dry' })), 'na');
  assert.ok(receivingTempChips('chilled').includes(5));
  assert.ok(receivingTempChips('live-shellfish').includes(10));
  assert.ok(receivingTempChips('hot').includes(60));
  assert.deepEqual(receivingIssues([{ id: 'a', name: 'Milk', storageClass: 'chilled', tempC: 8, quantity: '1' }]),
    ['Milk: 8°C (above 5°C)']);
});

test('receiving validation: supplier, item temps, problems Yes/No + corrective', () => {
  assert.deepEqual(validateRecord('receivingSending', receiving()), []);
  assert.ok(validateRecord('receivingSending', receiving({ supplierName: ' ' })).some((e) => /Supplier/.test(e)));
  assert.ok(validateRecord('receivingSending', receiving({ problems: null })).some((e) => /Anything wrong/.test(e)));
  const noTemp = receiving();
  noTemp.items = [{ id: 'i1', name: 'Milk', storageClass: 'chilled', tempC: null, quantity: '' }];
  assert.ok(validateRecord('receivingSending', noTemp).some((e) => /Temperature required/.test(e)));
  assert.ok(
    validateRecord('receivingSending', receiving({ problems: true })).filter((e) => /wrong|Corrective|Photo/i.test(e)).length >= 2,
  );
  assert.deepEqual(
    validateRecord('receivingSending', receiving({
      direction: 'sending', problems: true,
      problemDetail: 'Warm milk', correctiveAction: 'Returned to supplier', photoDataUrl: 'data:image/jpeg;base64,x',
    })),
    [],
  );
});

test('out-of-limit auto-requires anything-wrong + corrective + photo; frozen needs firm answer', () => {
  const warm = receiving({ items: [{ id: 'i1', name: 'Milk', storageClass: 'chilled', tempC: 8, quantity: '6', unit: 'packs' }] });
  const errs = validateRecord('receivingSending', warm);
  assert.ok(errs.some((e) => /Anything wrong must be Yes/.test(e)));
  assert.ok(errs.some((e) => /Corrective action/.test(e)));
  assert.ok(errs.some((e) => /Photo evidence/.test(e)));
  assert.deepEqual(validateRecord('receivingSending', {
    ...warm, problems: true, problemDetail: 'Milk 8°C',
    correctiveAction: 'Rejected / returned to supplier', photoDataUrl: 'data:image/jpeg;base64,x',
  }), []);
  const soft = receiving({ items: [{ id: 'i1', name: 'Chips', storageClass: 'frozen', tempC: null, quantity: '2', frozenFirm: null }] });
  assert.ok(validateRecord('receivingSending', soft).some((e) => /Frozen firm/.test(e)));
  const noQty = receiving({ items: [{ id: 'i1', name: 'Mussels', storageClass: 'live-shellfish', tempC: 6, quantity: '', unit: 'kg', batch: 'S1' }] });
  assert.ok(validateRecord('receivingSending', noQty).some((e) => /Quantity/.test(e)));
  assert.match(summariseRecord('receivingSending', receiving()), /Milk \(Chilled, 6 packs, batch M123, 3.5°C\)/);
});

test('diary topics include the Chomp dropdown options and require one', () => {
  for (const topic of ['Opening checks', 'Pest control', 'Food recall', 'Temperature problem', 'Other']) {
    assert.ok((DIARY_TOPICS as readonly string[]).includes(topic), topic);
  }
  assert.ok(validateRecord('diaryTopics', { ...base, topic: '', note: 'x', actionTaken: '' }).length > 0);
  assert.deepEqual(
    validateRecord('diaryTopics', { ...base, topic: 'Pest control', note: 'Ants by door', actionTaken: 'Sealed gap' }),
    [],
  );
});

test('pest Yes/No: Yes needs detail + corrective, No saves clean', () => {
  assert.ok(validateRecord('pestChecks', { ...base, signsOfPests: null, detail: '', correctiveAction: '' }).length > 0);
  assert.ok(validateRecord('pestChecks', { ...base, signsOfPests: true, detail: '', correctiveAction: '' }).length >= 2);
  assert.deepEqual(validateRecord('pestChecks', { ...base, signsOfPests: false, detail: '', correctiveAction: '' }), []);
});

test('maintenance + recall required fields', () => {
  assert.ok(validateRecord('maintenance', {
    ...base, areaOrEquipment: '', issue: '', actionTaken: '', status: 'open', completedBy: '',
  }).length >= 2);
  assert.ok(validateRecord('maintenance', {
    ...base, areaOrEquipment: 'Chiller', issue: 'Seal torn', actionTaken: '', status: 'done', completedBy: 'Shubh',
  }).some((e) => /Action taken/.test(e)));
  assert.deepEqual(validateRecord('foodRecalls', {
    ...base, product: 'Ham', batchOrLot: 'B12', supplierName: 'Bidfood', reason: 'Listeria',
    quantityOnHand: '3 packs', actionTaken: 'Quarantined', notified: 'Supplier', status: 'open',
  }), []);
});

test('hot holding ≥60, reheating >75 and meat-poultry ≥75 need corrective below', () => {
  assert.equal(assessHotHolding(60), 'pass');
  assert.equal(assessHotHolding(59.9), 'fail');
  assert.ok(validateRecord('hotHolding', { ...base, food: 'Curry', time: '12:00', tempC: 55, correctiveAction: '' }).length > 0);
  assert.deepEqual(validateRecord('hotHolding', { ...base, food: 'Curry', time: '12:00', tempC: 55, correctiveAction: 'Reheated to 78°C' }), []);
  assert.ok(validateRecord('reheating', { ...base, food: 'Soup', method: 'Oven', tempC: 70, correctiveAction: '' }).length > 0);
  assert.ok(validateRecord('meatPoultry', { ...base, product: 'Chicken', protein: 'poultry', batch: '', tempC: 72, correctiveAction: '' }).length > 0);
  assert.deepEqual(validateRecord('meatPoultry', { ...base, product: 'Chicken', protein: 'poultry', batch: 'W52', tempC: 76, correctiveAction: '' }), []);
});

test('cooling 3-stage: 60→21 in 2h, 21→5 in 4h more, incl. past midnight', () => {
  const ok = assessCooling({
    startTempC: 65, startTime: '14:00', midTempC: 20, midTime: '15:30', endTempC: 4, endTime: '19:00',
  });
  assert.equal(ok.pass, true);
  assert.equal(ok.stage1Minutes, 90);
  assert.equal(ok.stage2Minutes, 210);

  const slow = assessCooling({
    startTempC: 65, startTime: '14:00', midTempC: 25, midTime: '17:00', endTempC: 8, endTime: '23:00',
  });
  assert.equal(slow.pass, false);
  assert.ok(slow.problems.length >= 3);

  const overnight = assessCooling({
    startTempC: 60, startTime: '23:00', midTempC: 21, midTime: '00:30', endTempC: 5, endTime: '04:00',
  });
  assert.equal(overnight.pass, true);
});

test('calibration: ice, boiling, and altitude-adjusted boiling', () => {
  assert.equal(boilingPointAtAltitude(0), 100);
  assert.equal(boilingPointAtAltitude(855), 97);
  assert.deepEqual(assessCalibration('ice-point', 0.5, null), { expectedC: 0, accurate: true });
  assert.deepEqual(assessCalibration('boiling-point', 97, null), { expectedC: 100, accurate: false });
  // Same 97°C reading is accurate at 855 m — the point of the altitude method.
  assert.deepEqual(assessCalibration('boiling-altitude', 97, 855), { expectedC: 97, accurate: true });
  assert.ok(validateRecord('calibration', {
    ...base, thermometerId: 'T-1', method: 'boiling-altitude', readingC: 97, altitudeM: null,
    expectedC: 100, accurate: false, actionTaken: '',
  }).some((e) => /Altitude/.test(e)));
});

test('add persists newest-first, stamps sign-off, audits; delete audits', () => {
  assert.deepEqual(addChompRecord('receivingSending', receiving(), signed), { errors: [], saved: true });
  assert.deepEqual(
    addChompRecord('receivingSending', receiving({ id: 'r2', direction: 'sending' }), signed),
    { errors: [], saved: true },
  );
  const list = listChompRecords<ReceivingSendingRecord>('receivingSending');
  assert.deepEqual(list.map((r) => r.id), ['r2', 'r1']);
  assert.equal(list[0].signed, true);
  assert.match(summariseRecord('receivingSending', list[0]), /Sent to Bidfood: Milk \(Chilled, 6 packs, batch M123, 3.5°C\)/);

  const audit = listAuditTrail();
  assert.equal(audit.length, 2);
  assert.equal(audit[0].module, 'chomp-records');
  assert.equal(audit[0].signed, true);

  assert.equal(deleteChompRecord('receivingSending', 'r1', signed), true);
  assert.deepEqual(listChompRecords('receivingSending').map((r) => r.id), ['r2']);
  assert.equal(listAuditTrail()[0].action, 'delete');
  assert.equal(deleteChompRecord('receivingSending', 'nope', signed), false);
});

test('invalid record is not saved or audited; corrupt storage reads as empty', () => {
  const { errors, saved } = addChompRecord('hotHolding',
    { ...base, food: '', time: '', tempC: null, correctiveAction: '' }, signed);
  assert.ok(errors.length > 0);
  assert.equal(saved, false);
  assert.deepEqual(listChompRecords('hotHolding'), []);
  assert.deepEqual(listAuditTrail(), []);

  localStorage.setItem(CHOMP_KEYS.hotHolding, '{broken');
  assert.deepEqual(listChompRecords('hotHolding'), []);
});
