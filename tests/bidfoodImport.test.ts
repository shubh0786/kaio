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

test('real MyBidfood Previous Orders format: BOM, Bidfood Order Number, abbreviations', () => {
  const real = '\uFEFFOrder Date,Bidfood Order Number,Product Code,Product Description,Quantity Ordered,Unit of Measure\n'
    + '"21/12/2026",2705253-1,88783,CHSE MOZZARELLA GRATED,1.00,Bag\n'
    + '"21/12/2026",2705253-1,91648,MILK OAT BARISTA,6.00,Packet\n'
    + '"21/12/2026",2705316-1,88768,CHICK BRST SMK SLICED FSH,2.00,Packet\n'
    + '"21/12/2026",2705320-1,173026,BACON STREAKY MAN SMK PRECKD @,3.00,Packet\n'
    + '"23/12/2026",2707349-1,105799,CHIP 10MM S/C FZN,1.00,Carton\n'
    + '"23/12/2026",2707349-1,173352,BEEF AND PORK MINCE FZN      @,1.05,Kilo';
  const p = parseBidfoodCsv(real, { fallbackDate: '2026-12-27', createdBy: 'Manager' });
  assert.deepEqual(p.errors, []);
  assert.equal(p.orders.length, 4); // same-day orders stay separate by Bidfood Order Number
  assert.equal(p.orders[0].reference, '2705253-1');
  assert.equal(p.orders[0].expectedDate, '2026-12-21');
  assert.equal(p.orders[0].items[0].storageClass, 'chilled'); // CHSE
  assert.equal(p.orders[0].items[0].unit, 'bags');
  assert.equal(p.orders[0].items[1].storageClass, 'dry'); // UHT oat barista
  assert.equal(p.orders[0].items[1].quantity, '6');
  assert.equal(p.orders[1].items[0].storageClass, 'chilled'); // CHICK ... FSH
  assert.equal(p.orders[2].items[0].name, 'BACON STREAKY MAN SMK PRECKD (173026)'); // @ stripped
  assert.equal(p.orders[3].items[0].storageClass, 'frozen');
  assert.equal(p.orders[3].items[0].unit, 'cases'); // Carton
  assert.equal(p.orders[3].items[1].unit, 'kg'); // Kilo
  assert.equal(p.orders[3].items[1].quantity, '1.05');
});

/* ---- Phase 0 import caps ---- */
import {
  bidfoodImportSizeError,
  ordersFromRows,
  MAX_BIDFOOD_IMPORT_BYTES,
  MAX_BIDFOOD_IMPORT_ROWS,
} from '../src/lib/bidfoodImport';

test('import size cap: 10 MiB, clear error, checked before parsing', () => {
  assert.equal(MAX_BIDFOOD_IMPORT_BYTES, 10 * 1024 * 1024);
  assert.equal(bidfoodImportSizeError(MAX_BIDFOOD_IMPORT_BYTES), null);
  assert.match(bidfoodImportSizeError(MAX_BIDFOOD_IMPORT_BYTES + 1) ?? '', /too large.*10 MB/);
  const huge = 'x'.repeat(MAX_BIDFOOD_IMPORT_BYTES + 1);
  const p = parseBidfoodCsv(huge, { fallbackDate: '2026-12-27', createdBy: 'M' });
  assert.deepEqual(p.orders, []);
  assert.match(p.errors[0], /too large/);
});

test('import row cap: 20,000 rows, clear error for CSV and XLSX rows', () => {
  assert.equal(MAX_BIDFOOD_IMPORT_ROWS, 20_000);
  const header = 'Product Description,Qty Ordered';
  const rows = Array.from({ length: MAX_BIDFOOD_IMPORT_ROWS }, (_, i) => `Item ${i},1`);
  const atCap = parseBidfoodCsv([header, ...rows.slice(0, MAX_BIDFOOD_IMPORT_ROWS - 1)].join('\n'),
    { fallbackDate: '2026-12-27', createdBy: 'M' });
  assert.deepEqual(atCap.errors, []); // header + 19,999 = 20,000 rows
  const overCap = parseBidfoodCsv([header, ...rows].join('\n'),
    { fallbackDate: '2026-12-27', createdBy: 'M' });
  assert.deepEqual(overCap.orders, []);
  assert.match(overCap.errors[0], /too many rows.*20,000/);
  const xlsxRows = ordersFromRows(
    [['Product Description', 'Qty Ordered'], ...rows.map((r) => r.split(','))],
    { fallbackDate: '2026-12-27', createdBy: 'M' },
  );
  assert.deepEqual(xlsxRows.orders, []);
  assert.match(xlsxRows.errors[0], /too many rows/);
});
