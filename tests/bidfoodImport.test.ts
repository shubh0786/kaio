import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import { parseCsv, parseBidfoodCsv, inferCategory, normaliseDate, importSupplierOrders } from '../src/lib/bidfoodImport';
import { listSupplierOrders } from '../src/lib/supplierOrders';

const signed = { staffName: 'Manager', signed: true, signedAt: '2026-12-27T00:00:00Z' };
const csv = `OrderLines Report
Order Number,Delivery Date,Product Code,Product Description,Qty Ordered,Unit of Measure
BF-1001,28/12/2026,123,"Milk, Full Cream 2L",6,EA
BF-1001,28/12/2026,456,Frozen Fries 2.5kg,2,CTN
BF-1002,29/12/2026,789,Coffee Beans 1kg,3,KG
BF-1002,29/12/2026,790,Live Mussels 1kg,0,KG`;

test('csv parse quoted commas + header offset', () => {
  assert.equal(parseCsv('a,"b,c"\n1,2')[0][1], 'b,c');
  const p = parseBidfoodCsv(csv, { fallbackDate: '2026-12-27', createdBy: 'Manager' });
  assert.deepEqual(p.errors, []);
  assert.equal(p.orders.length, 2);
  assert.equal(p.orders[0].reference, 'BF-1001');
  assert.equal(p.orders[0].expectedDate, '2026-12-28');
  assert.equal(p.orders[0].items[0].name, 'Milk, Full Cream 2L (123)');
  assert.equal(p.orders[0].items[0].storageClass, 'chilled');
  assert.equal(p.orders[0].items[0].unit, 'each');
  assert.equal(p.orders[0].items[1].storageClass, 'frozen');
  assert.equal(p.orders[0].items[1].unit, 'cases');
  assert.equal(p.orders[1].items[0].storageClass, 'dry');
  assert.equal(p.skippedRows, 1);
});
test('category/date helpers + bad file', () => {
  assert.equal(inferCategory('Fresh Chicken Breast'), 'chilled');
  assert.equal(inferCategory('Live Oysters'), 'live-shellfish');
  assert.equal(normaliseDate('5/1/27'), '2027-01-05');
  assert.ok(parseBidfoodCsv('hello,world\n1,2', { fallbackDate: '2026-12-27', createdBy: 'M' }).errors.length);
});
test('import creates expected orders and dedupes re-import', () => {
  localStorage.clear();
  const p = parseBidfoodCsv(csv, { fallbackDate: '2026-12-27', createdBy: 'Manager' });
  assert.deepEqual(importSupplierOrders(p.orders, signed), { imported: 2, duplicates: 0, errors: [] });
  assert.equal(listSupplierOrders().filter((o) => o.status === 'expected').length, 2);
  const again = parseBidfoodCsv(csv, { fallbackDate: '2026-12-27', createdBy: 'Manager' });
  assert.deepEqual(importSupplierOrders(again.orders, signed), { imported: 0, duplicates: 2, errors: [] });
});
