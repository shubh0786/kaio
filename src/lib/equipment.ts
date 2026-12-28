import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { daysUntil } from './expiry';

/**
 * Equipment & service register (lite): fridges, freezers, ovens,
 * thermometers and other gear with a service / calibration due date.
 * Local-only, like every Kaio record — alerts are computed on-device.
 */

export const EQUIPMENT_KEY = STORAGE_KEYS.equipment;

export const EQUIPMENT_KINDS = ['Fridge', 'Freezer', 'Oven', 'Thermometer', 'Other'] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

export const EQUIPMENT_STATUSES = ['In use', 'Needs service', 'Out of service'] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

export interface EquipmentServiceEntry {
  id: string;
  date: string; // yyyy-MM-dd
  by: string;
  notes: string;
  nextDueDate: string; // yyyy-MM-dd or ''
}

export interface EquipmentItem {
  id: string;
  name: string;
  kind: EquipmentKind;
  location: string;
  status: EquipmentStatus;
  /** Next service / calibration due date, yyyy-MM-dd or ''. */
  serviceDueDate: string;
  notes: string;
  serviceLog: EquipmentServiceEntry[];
}

/** Due-soon window for equipment service (days, inclusive). */
export const EQUIPMENT_DUE_SOON_DAYS = 30;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function sanitizeServiceLog(raw: unknown): EquipmentServiceEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && isDateString(r.date))
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `service-${i}`,
      date: r.date as string,
      by: str(r.by), notes: str(r.notes),
      nextDueDate: isDateString(r.nextDueDate) ? r.nextDueDate : '',
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function sanitizeEquipment(raw: unknown): EquipmentItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object'
      && typeof r.name === 'string' && r.name.trim() !== '')
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `equipment-${i}`,
      name: (r.name as string).trim(),
      kind: (EQUIPMENT_KINDS as readonly string[]).includes(str(r.kind))
        ? (r.kind as EquipmentKind) : 'Other',
      location: str(r.location),
      status: (EQUIPMENT_STATUSES as readonly string[]).includes(str(r.status))
        ? (r.status as EquipmentStatus) : 'In use',
      serviceDueDate: isDateString(r.serviceDueDate) ? r.serviceDueDate : '',
      notes: str(r.notes),
      serviceLog: sanitizeServiceLog(r.serviceLog),
    }));
}

export function loadEquipment(): EquipmentItem[] {
  return sanitizeEquipment(load(EQUIPMENT_KEY, []));
}

export function saveEquipment(list: EquipmentItem[]): boolean {
  return save(EQUIPMENT_KEY, sanitizeEquipment(list));
}

export type EquipmentDueState = 'overdue' | 'due-soon' | 'ok' | 'no-date';

export function equipmentDueState(item: EquipmentItem, today: string): EquipmentDueState {
  if (!item.serviceDueDate) return 'no-date';
  const days = daysUntil(item.serviceDueDate, today);
  if (days < 0) return 'overdue';
  if (days <= EQUIPMENT_DUE_SOON_DAYS) return 'due-soon';
  return 'ok';
}

export interface EquipmentCounts { total: number; overdue: number; dueSoon: number; outOfService: number }

export function equipmentCounts(list: EquipmentItem[], today: string): EquipmentCounts {
  const counts: EquipmentCounts = { total: list.length, overdue: 0, dueSoon: 0, outOfService: 0 };
  for (const item of list) {
    const state = equipmentDueState(item, today);
    if (state === 'overdue') counts.overdue++;
    if (state === 'due-soon') counts.dueSoon++;
    if (item.status === 'Out of service') counts.outOfService++;
  }
  return counts;
}

/** Most urgent first: overdue, due-soon, then by due date; no-date last. */
export function sortedEquipment(list: EquipmentItem[], today: string): EquipmentItem[] {
  const rank = (item: EquipmentItem) => {
    const state = equipmentDueState(item, today);
    return state === 'overdue' ? 0 : state === 'due-soon' ? 1 : state === 'ok' ? 2 : 3;
  };
  return [...list].sort((a, b) => rank(a) - rank(b)
    || (a.serviceDueDate || '9999-12-31').localeCompare(b.serviceDueDate || '9999-12-31')
    || a.name.localeCompare(b.name));
}

/** Build a new register item. Pure; throws a user-ready message on bad input. */
export function createEquipmentItem(input: {
  id: string; name: string; kind: EquipmentKind; location?: string;
  status?: EquipmentStatus; serviceDueDate?: string; notes?: string;
}): EquipmentItem {
  if (!input.name.trim()) throw new Error('Give the equipment a name first.');
  if (input.serviceDueDate && !isDateString(input.serviceDueDate)) {
    throw new Error('Service due date must be a real date in dd/mm/yyyy format.');
  }
  return {
    id: input.id, name: input.name.trim(), kind: input.kind,
    location: (input.location ?? '').trim(),
    status: input.status ?? 'In use',
    serviceDueDate: input.serviceDueDate ?? '',
    notes: (input.notes ?? '').trim(),
    serviceLog: [],
  };
}

/**
 * Log a completed service/calibration: appends to the item's log, moves the
 * due date to the next due date (when given) and returns the item to
 * "In use" unless it was deliberately out of service. Pure.
 */
export function logEquipmentService(
  list: EquipmentItem[], id: string,
  entry: { entryId: string; date: string; by: string; notes?: string; nextDueDate?: string },
): EquipmentItem[] {
  if (!isDateString(entry.date)) throw new Error('Service date must be a real date in dd/mm/yyyy format.');
  if (entry.nextDueDate && !isDateString(entry.nextDueDate)) {
    throw new Error('Next due date must be a real date in dd/mm/yyyy format.');
  }
  return list.map((item) => {
    if (item.id !== id) return item;
    const service: EquipmentServiceEntry = {
      id: entry.entryId, date: entry.date, by: entry.by.trim(),
      notes: (entry.notes ?? '').trim(), nextDueDate: entry.nextDueDate ?? '',
    };
    return {
      ...item,
      serviceDueDate: entry.nextDueDate || item.serviceDueDate,
      status: item.status === 'Needs service' ? 'In use' as const : item.status,
      serviceLog: [service, ...item.serviceLog],
    };
  });
}
