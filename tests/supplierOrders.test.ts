import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import { addSupplierOrder, completeSupplierOrder, listSupplierOrders, openSupplierOrders, orderOutcome, receivingItemsFromOrder, validateSupplierOrder, type SupplierOrder } from '../src/lib/supplierOrders';
import { receivingIssues, validateRecord, type ReceivingSendingRecord } from '../src/lib/chompRecords';

const signed = { staffName: 'Manager', signed: true, signedAt: '2026-12-27T00:00:00Z' };
const order = (over: Partial<SupplierOrder> = {}): SupplierOrder => ({
  id: 'o1', supplierId: 's1', supplierName: 'Bidfood', expectedDate: '2026-12-28', reference: 'INV-1', notes: '',
  items: [
    { id: 'i1', name: 'Milk', quantity: '6', unit: 'packs', storageClass: 'chilled' },
    { id: 'i2', name: 'Chips', quantity: '2', unit: 'boxes', storageClass: 'frozen' },
  ],
  status: 'expected', createdAt: '2026-12-27T00:00:00Z', createdBy: 'Manager', ...over,
});

test('supplier order validation + create/open list', () => {
  localStorage.clear();
  assert.deepEqual(validateSupplierOrder(order()), []);
  assert.ok(validateSupplierOrder(order({ supplierName: '' })).some((e) => /Supplier/.test(e)));
  assert.ok(validateSupplierOrder(order({ items: [{ id: 'x', name: 'Milk', quantity: '0', unit: 'packs', storageClass: 'chilled' }] })).some((e) => /quantity/i.test(e)));
  assert.deepEqual(addSupplierOrder(order(), signed), { errors: [], saved: true });
  assert.equal(openSupplierOrders().length, 1);
});

test('receiving prefill, short/damaged/missing issues, partial completion', () => {
  const items = receivingItemsFromOrder(order());
  assert.equal(items[0].expectedQuantity, '6');
  assert.equal(items[0].quantity, '6');
  items[0] = { ...items[0], quantity: '4', condition: 'short', tempC: 3, batch: 'M1' };
  items[1] = { ...items[1], condition: 'damaged', frozenFirm: true };
  assert.ok(receivingIssues(items).some((e) => /short/.test(e)));
  assert.ok(receivingIssues(items).some((e) => /damaged/.test(e)));
  assert.equal(orderOutcome(items).status, 'partial');
  const rec: ReceivingSendingRecord = {
    id: 'r1', date: '2026-12-28', recorder: 'Staff', signed: true, createdAt: '', direction: 'receiving',
    supplierId: 's1', supplierName: 'Bidfood', orderId: 'o1', orderReference: 'INV-1', items,
    problems: true, problemDetail: receivingIssues(items).join('; '), correctiveAction: 'Supplier notified', photoDataUrl: 'data:image/jpeg;base64,x',
  };
  assert.deepEqual(validateRecord('receivingSending', rec), []);
  assert.equal(completeSupplierOrder('o1', 'r1', items, signed), true);
  assert.equal(listSupplierOrders()[0].status, 'partial');
  assert.equal(openSupplierOrders().length, 0);
});

test('missing item needs no temperature; full order completes received', () => {
  localStorage.clear();
  addSupplierOrder(order({ id: 'o2' }), signed);
  const items = receivingItemsFromOrder(order({ id: 'o2' }));
  items[0] = { ...items[0], condition: 'missing', quantity: '0', tempC: null };
  items[1] = { ...items[1], frozenFirm: true };
  assert.ok(receivingIssues(items).some((e) => /missing/.test(e)));
  assert.equal(orderOutcome(items).status, 'partial');
  const full = receivingItemsFromOrder(order());
  full[0].tempC = 3; full[1].frozenFirm = true;
  assert.equal(orderOutcome(full).status, 'received');
});

import { ordersForSupplier, resolveOrderSupplierId } from '../src/lib/supplierOrders';
test('imported order with blank supplierId matches supplier by name', () => {
  const o = order({ supplierId: '', supplierName: 'Bidfood' });
  assert.equal(ordersForSupplier([o], 'sup-1', 'Bidfood').length, 1);
  assert.equal(resolveOrderSupplierId(o, [{ id: 'sup-1', name: 'Bidfood' }]), 'sup-1');
  assert.equal(receivingItemsFromOrder(o).length, o.items.length);
});
