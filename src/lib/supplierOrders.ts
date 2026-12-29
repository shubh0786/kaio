import { load, save } from './storage';
import { appendAudit } from './auditTrail';
import type { SignOff } from './pinAuth';
import type { ReceivingItem, StorageClass } from './chompRecords';

export const SUPPLIER_ORDERS_KEY = 'kaio-supplier-orders-v1';

export type SupplierOrderStatus = 'expected' | 'received' | 'partial' | 'cancelled';
export interface SupplierOrderItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
  storageClass: Exclude<StorageClass, 'ambient'>;
}
export interface SupplierOrder {
  id: string;
  supplierId: string;
  supplierName: string;
  expectedDate: string;
  reference: string;
  notes: string;
  items: SupplierOrderItem[];
  status: SupplierOrderStatus;
  createdAt: string;
  createdBy: string;
  receivedAt?: string;
  receivingRecordId?: string;
  receivedBy?: string;
  outcomeSummary?: string;
}

export function listSupplierOrders(): SupplierOrder[] {
  const all = load<SupplierOrder[]>(SUPPLIER_ORDERS_KEY, []);
  return Array.isArray(all) ? all.filter((o) => o && typeof o.id === 'string' && Array.isArray(o.items)) : [];
}
export function openSupplierOrders(): SupplierOrder[] {
  return listSupplierOrders().filter((o) => o.status === 'expected')
    .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.createdAt.localeCompare(b.createdAt));
}
export function validateSupplierOrder(order: SupplierOrder): string[] {
  const errors: string[] = [];
  if (!order.supplierName.trim()) errors.push('Supplier is required');
  if (!order.expectedDate) errors.push('Expected date is required');
  const items = order.items.filter((i) => i.name.trim());
  if (!items.length) errors.push('Add at least one expected item');
  for (const item of items) {
    if (!item.quantity.trim() || !(Number(item.quantity) > 0)) errors.push(`Expected quantity required for "${item.name.trim()}"`);
  }
  return errors;
}
export function summariseSupplierOrder(order: SupplierOrder): string {
  const items = order.items.filter((i) => i.name.trim())
    .map((i) => `${i.name.trim()} ${i.quantity} ${i.unit} (${i.storageClass})`).join(', ');
  return `${order.supplierName}${order.reference ? ` ref ${order.reference}` : ''} expected ${order.expectedDate}: ${items} — ${order.status}${order.outcomeSummary ? `; ${order.outcomeSummary}` : ''}`;
}
export function addSupplierOrder(order: SupplierOrder, signOff: SignOff): { errors: string[]; saved: boolean } {
  const errors = validateSupplierOrder(order);
  if (errors.length) return { errors, saved: false };
  const stamped = { ...order, status: 'expected' as const, createdBy: signOff.staffName || order.createdBy };
  const saved = save(SUPPLIER_ORDERS_KEY, [stamped, ...listSupplierOrders()]);
  if (saved) appendAudit(signOff, 'suppliers', stamped.id, 'create', `Expected supplier order created: ${summariseSupplierOrder(stamped)}`);
  return { errors: [], saved };
}
export function cancelSupplierOrder(id: string, signOff: SignOff): boolean {
  const orders = listSupplierOrders();
  const order = orders.find((o) => o.id === id);
  if (!order || order.status !== 'expected') return false;
  const next = orders.map((o) => o.id === id ? { ...o, status: 'cancelled' as const } : o);
  const saved = save(SUPPLIER_ORDERS_KEY, next);
  if (saved) appendAudit(signOff, 'suppliers', id, 'edit', `Expected supplier order cancelled: ${summariseSupplierOrder(order)}`);
  return saved;
}
/** Prefill receiving items from an expected order; received qty defaults to expected. */
export function receivingItemsFromOrder(order: SupplierOrder): ReceivingItem[] {
  return order.items.filter((i) => i.name.trim()).map((i) => ({
    id: i.id, name: i.name, storageClass: i.storageClass, tempC: null,
    quantity: i.quantity, expectedQuantity: i.quantity, unit: i.unit,
    batch: '', frozenFirm: null, condition: 'ok',
  }));
}
export function orderOutcome(items: ReceivingItem[]): { status: 'received' | 'partial'; summary: string } {
  const issues = items.filter((i) => i.name.trim() && (
    (i.condition && i.condition !== 'ok') ||
    (i.expectedQuantity && Number(i.quantity || 0) < Number(i.expectedQuantity))
  )).map((i) => `${i.name.trim()}: received ${i.quantity || 0}/${i.expectedQuantity ?? i.quantity} ${i.unit ?? ''}${i.condition && i.condition !== 'ok' ? ` (${i.condition})` : ' (short)'}`);
  return issues.length
    ? { status: 'partial', summary: `Partial/short/damaged — ${issues.join('; ')}` }
    : { status: 'received', summary: 'All expected items received in full' };
}
export function completeSupplierOrder(id: string, receivingRecordId: string, items: ReceivingItem[], signOff: SignOff): boolean {
  const orders = listSupplierOrders();
  const order = orders.find((o) => o.id === id);
  if (!order || order.status !== 'expected') return false;
  const outcome = orderOutcome(items);
  const completed: SupplierOrder = {
    ...order, status: outcome.status, receivedAt: new Date().toISOString(),
    receivingRecordId, receivedBy: signOff.staffName, outcomeSummary: outcome.summary,
  };
  const saved = save(SUPPLIER_ORDERS_KEY, orders.map((o) => o.id === id ? completed : o));
  if (saved) appendAudit(signOff, 'suppliers', id, 'edit', `Supplier order ${outcome.status}: ${summariseSupplierOrder(completed)}`);
  return saved;
}

/** Orders for a supplier, matching imported orders whose supplierId was blank. */
export function ordersForSupplier(orders: SupplierOrder[], supplierId: string, supplierName = ''): SupplierOrder[] {
  const name = supplierName.trim().toLowerCase();
  return orders.filter((o) => (supplierId && o.supplierId === supplierId) || (name && o.supplierName.trim().toLowerCase() === name));
}
export function resolveOrderSupplierId(order: SupplierOrder, suppliers: {id:string;name:string}[]): string {
  if (order.supplierId && suppliers.some((s)=>s.id===order.supplierId)) return order.supplierId;
  return suppliers.find((s)=>s.name.trim().toLowerCase()===order.supplierName.trim().toLowerCase())?.id ?? order.supplierId ?? '';
}
