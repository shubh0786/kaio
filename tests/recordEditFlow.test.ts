import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  addChompRecord, listChompRecords, updateChompRecord,
  type ReceivingSendingRecord,
} from '../src/lib/chompRecords';
import {
  deliveryCorrectiveAction, listCorrectiveActions, syncMirroredCorrectiveAction,
} from '../src/lib/correctiveActions';
import { listAuditTrail } from '../src/lib/auditTrail';
import type { SignOff } from '../src/lib/pinAuth';

beforeEach(() => {
  installLocalStorageStub();
});

const manager: SignOff = { staffName: 'Sam', signed: true, signedAt: '2026-12-31T00:00:00.000Z' };

const receiving = (over: Partial<ReceivingSendingRecord> = {}): ReceivingSendingRecord => ({
  id: 'r1', date: '2026-12-30', recorder: 'Ben', signed: true,
  createdAt: '2026-12-30T01:00:00.000Z',
  direction: 'receiving', supplierId: 's1', supplierName: 'Bidfood',
  orderId: 'ord-9', orderReference: 'INV-9',
  items: [{ id: 'i1', name: 'Milk', storageClass: 'chilled', tempC: 4, quantity: '6', unit: 'packs' }],
  problems: false, problemDetail: '',
  correctiveAction: '', photoDataUrl: '',
  ...over,
});

test('updateChompRecord preserves id/createdAt/order link, re-attributes, audits before → after', () => {
  addChompRecord('receivingSending', receiving(), { staffName: 'Ben', signed: true, signedAt: '2026-12-30T01:00:00.000Z' });
  const edited = receiving({
    recorder: 'Ben', signed: true,
    createdAt: '2026-12-31T09:00:00.000Z', // form rebuild must not move it
    orderId: '', orderReference: '', // form does not carry the order link
    items: [{ id: 'i1', name: 'Milk', storageClass: 'chilled', tempC: 4, quantity: '5', unit: 'packs' }],
    problems: false, problemDetail: '', correctiveAction: '',
  });
  const { errors, saved } = updateChompRecord('receivingSending', edited, manager);
  assert.deepEqual(errors, []);
  assert.equal(saved, true);
  const [stored] = listChompRecords('receivingSending') as ReceivingSendingRecord[];
  assert.equal(stored.id, 'r1');
  assert.equal(stored.createdAt, '2026-12-30T01:00:00.000Z');
  assert.equal(stored.orderId, 'ord-9');
  assert.equal(stored.orderReference, 'INV-9');
  assert.equal(stored.recorder, 'Sam');
  assert.equal(stored.signed, true);
  assert.equal(stored.editedBy, 'Sam');
  assert.ok(stored.editedAt);
  const audit = listAuditTrail().find((a) => a.action === 'edit');
  assert.ok(audit);
  assert.match(audit.detail, /→/);
});

test('updateChompRecord refuses a missing record and invalid edits', () => {
  const missing = updateChompRecord('receivingSending', receiving(), manager);
  assert.equal(missing.saved, false);
  assert.match(missing.errors[0], /no longer exists/);
  addChompRecord('receivingSending', receiving(), manager);
  const invalid = updateChompRecord('receivingSending', receiving({ supplierName: '', supplierId: '' }), manager);
  assert.equal(invalid.saved, false);
  assert.ok(invalid.errors.length > 0);
});

test('syncMirroredCorrectiveAction creates, updates in place, then removes', () => {
  const problem = {
    deliveryId: 'd-1', date: '2026-12-31', supplierName: 'Bidfood',
    itemsReceived: 'Milk x4', problems: ['Temperature not acceptable'],
    accepted: true, correctiveAction: 'Moved to chiller', handledBy: 'Ben',
  };
  assert.equal(syncMirroredCorrectiveAction('delivery:d-1', deliveryCorrectiveAction(problem)), 'created');
  const [created] = listCorrectiveActions();
  assert.equal(created.handledBy, 'Ben');

  const fixed = { ...problem, correctiveAction: 'Rejected and returned', accepted: false };
  assert.equal(syncMirroredCorrectiveAction('delivery:d-1', deliveryCorrectiveAction(fixed)), 'updated');
  const all = listCorrectiveActions();
  assert.equal(all.length, 1);
  assert.equal(all[0].id, created.id);
  assert.equal(all[0].createdAt, created.createdAt);
  assert.match(all[0].actionTaken, /Rejected/);

  // Edit shows there was never a problem: mirror removed, no error.
  assert.equal(syncMirroredCorrectiveAction('delivery:d-1', null), 'removed');
  assert.equal(listCorrectiveActions().length, 0);
  assert.equal(syncMirroredCorrectiveAction('delivery:d-1', null), 'none');
});
