import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  deliveryCorrectiveAction,
  listCorrectiveActions,
  sanitizeCorrectiveActions,
  saveCorrectiveAction,
} from '../src/lib/correctiveActions';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

installLocalStorageStub();

const problemDelivery = {
  deliveryId: 'd-1',
  date: '2026-12-31',
  supplierName: 'Bidfood',
  itemsReceived: 'Milk x4',
  problems: ['Temperature not acceptable'],
  accepted: true,
  correctiveAction: 'Moved to chiller, rechecked at 4°C',
  handledBy: 'Shubh',
};

test('delivery problem builds a unified register entry (B4)', () => {
  const entry = deliveryCorrectiveAction(problemDelivery);
  assert.ok(entry);
  assert.equal(entry.module, 'deliveries');
  assert.equal(entry.refId, 'd-1');
  assert.equal(entry.sourceKey, 'delivery:d-1');
  assert.match(entry.whatHappened, /Bidfood.*Temperature not acceptable.*Milk x4/);
  assert.equal(entry.foodAtRisk, true);
  assert.equal(entry.foodDiscarded, false);
  // Accepted despite a problem => manager follow-up; nothing invented.
  assert.equal(entry.followUpNeeded, true);
  assert.equal(entry.foodMadeSafe, undefined);
  assert.equal(entry.preventRecurrence, undefined);
});

test('rejected delivery is closed out, not put into stock', () => {
  const entry = deliveryCorrectiveAction({
    ...problemDelivery, accepted: false, correctiveAction: 'Returned with driver',
  });
  assert.ok(entry);
  assert.equal(entry.foodDiscarded, true);
  assert.equal(entry.followUpNeeded, false);
  assert.match(entry.foodMadeSafe ?? '', /not put into stock/);
});

test('no problems or no staff action means no register entry', () => {
  assert.equal(deliveryCorrectiveAction({ ...problemDelivery, problems: [] }), null);
  assert.equal(deliveryCorrectiveAction({ ...problemDelivery, correctiveAction: '  ' }), null);
  assert.equal(deliveryCorrectiveAction({ ...problemDelivery, deliveryId: '' }), null);
});

test('mirrored saves are idempotent by sourceKey', () => {
  localStorage.clear();
  const entry = deliveryCorrectiveAction(problemDelivery)!;
  const first = saveCorrectiveAction(entry);
  const second = saveCorrectiveAction(entry);
  assert.equal(second.id, first.id);
  assert.equal(listCorrectiveActions().length, 1);
  // Direct corrective-screen entries (no sourceKey) still append.
  saveCorrectiveAction({
    module: 'temps', refId: 'f1-2026-12-31', date: '2026-12-31',
    whatHappened: 'Door left open', actionTaken: 'Closed door and rechecked',
    foodAtRisk: false, foodDiscarded: false, handledBy: 'Shubh', followUpNeeded: false,
  });
  assert.equal(listCorrectiveActions().length, 2);
});

test('impossible dates fall back to recording day; junk rows are dropped (B5)', () => {
  localStorage.clear();
  const rec = saveCorrectiveAction({
    ...deliveryCorrectiveAction(problemDelivery)!,
    date: '2026-02-30',
  });
  assert.match(rec.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(rec.date, '2026-02-30');

  localStorage.setItem(STORAGE_KEYS.correctiveActions, JSON.stringify([
    rec,
    { id: 'x', module: 'temps', refId: 'r', date: '2026-02-30', whatHappened: 'a', actionTaken: 'b' },
    { id: 'y', module: 'temps', refId: 'r', date: '2026-12-31', whatHappened: '', actionTaken: 'b' },
    'junk',
    null,
  ]));
  assert.deepEqual(listCorrectiveActions().map((a) => a.id), [rec.id]);
  assert.deepEqual(sanitizeCorrectiveActions('not-an-array'), []);
});
