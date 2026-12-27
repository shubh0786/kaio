import { listChompRecords, type ReceivingSendingRecord } from './chompRecords';
export function listReceivingDeliveries(): ReceivingSendingRecord[] {
  return listChompRecords<ReceivingSendingRecord>('receivingSending')
    .filter((r) => r.direction === 'receiving')
    .sort((a, b) => `${b.date} ${b.createdAt}`.localeCompare(`${a.date} ${a.createdAt}`));
}
export function receivingSummary(r: ReceivingSendingRecord): string {
  return r.items.map((i) => `${i.name} ${i.quantity}${i.unit ? ` ${i.unit}` : ''}${i.tempC != null ? ` · ${i.tempC}°C` : ''}${i.condition && i.condition !== 'ok' ? ` · ${i.condition}` : ''}`).join(', ');
}
