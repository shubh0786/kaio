import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import { listReceivingDeliveries, receivingSummary } from '../src/lib/deliveryRecords';

test('receiving records appear as deliveries', () => {
  localStorage.clear();
  localStorage.setItem('kaio-chomp-receiving-sending-v1', JSON.stringify([
    { id: '1', date: '2026-12-27', createdAt: '2026-12-27T01:00:00Z', direction: 'receiving', supplierName: 'Bidfood', orderReference: '2707349-1', items: [{ id: 'i', name: 'Milk', quantity: '2', unit: 'packs', storageClass: 'chilled', tempC: 3.5, condition: 'ok' }], problems: false, problemDetail: '', correctiveAction: '', photoDataUrl: '', supplierId: '', recorder: 'Shubh', signed: true },
    { id: '2', date: '2026-12-27', createdAt: '2026-12-27T02:00:00Z', direction: 'sending', supplierName: 'X', items: [], problems: false, problemDetail: '', correctiveAction: '', photoDataUrl: '', supplierId: '', recorder: 'Shubh', signed: true },
  ]));
  const rows = listReceivingDeliveries();
  assert.equal(rows.length, 1);
  assert.match(receivingSummary(rows[0]), /Milk 2 packs · 3\.5°C/);
});
