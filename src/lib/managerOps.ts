/**
 * Manager ops — rosters, prep lists, stock counts/reorder, date labels and
 * the waste log. Pure logic only (no React, no storage reads): the screen in
 * `src/components/manager-ops/` persists these shapes to localStorage under
 * the `kaio-ops-*-v1` keys below (kaio- prefixed, so backup/restore and demo
 * snapshots pick them up like every other Kaio record). No cloud, no sync.
 *
 * Dates are local calendar keys `YYYY-MM-DD`; weeks start Monday (NZ roster
 * convention). Money is NZD.
 */

import { STORAGE_KEYS } from './storageKeys';

export const OPS_KEYS = {
  roster: STORAGE_KEYS.opsRoster,
  prep: STORAGE_KEYS.opsPrep,
  prepTemplates: STORAGE_KEYS.opsPrepTemplates,
  stock: STORAGE_KEYS.opsStock,
  labels: STORAGE_KEYS.opsLabels,
  waste: STORAGE_KEYS.opsWaste,
} as const;

/* ---------------- ids, dates, money ---------------- */

export function newOpsId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function dateKeyOf(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function todayKey(now: Date = new Date()): string {
  return dateKeyOf(now);
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysKey(key: string, days: number): string {
  const dt = parseKey(key);
  dt.setDate(dt.getDate() + days);
  return dateKeyOf(dt);
}

/** Monday of the week containing `key`. */
export function weekStartKey(key: string): string {
  const dt = parseKey(key);
  const sinceMonday = (dt.getDay() + 6) % 7; // Sun=0 → 6, Mon=1 → 0
  dt.setDate(dt.getDate() - sinceMonday);
  return dateKeyOf(dt);
}

/** The 7 date keys Mon..Sun for the week starting at `weekStart`. */
export function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysKey(weekStart, i));
}

export function isInWeek(key: string, weekStart: string): boolean {
  return key >= weekStart && key <= addDaysKey(weekStart, 6);
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function dayName(key: string): string {
  return DAY_NAMES[(parseKey(key).getDay() + 6) % 7];
}

/** `Mon 29 Dec` — compact, locale-independent. */
export function formatDayLabel(key: string): string {
  const dt = parseKey(key);
  return `${dayName(key)} ${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]}`;
}

/** `29 Dec 2026` — for labels, where the year matters. */
export function formatDateLabel(key: string): string {
  const dt = parseKey(key);
  return `${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function formatNZD(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toFixed(2)}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------------- shared sanitising helpers ---------------- */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function listOf<T>(raw: unknown, map: (v: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const mapped = map(entry);
    if (mapped) out.push(mapped);
  }
  return out;
}

/* ---------------- roster ---------------- */

export interface RosterShift {
  id: string;
  staffName: string;
  /** YYYY-MM-DD the shift starts. */
  date: string;
  /** HH:MM 24h. */
  start: string;
  /** HH:MM 24h; earlier than start means it finishes after midnight. */
  end: string;
  role: string;
  notes: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTimeValue = (v: unknown): v is string => typeof v === 'string' && TIME_RE.test(v);

export function validateShift(s: Pick<RosterShift, 'staffName' | 'date' | 'start' | 'end'>): string | null {
  if (!s.staffName.trim()) return 'Add a staff name.';
  if (!isDateKey(s.date)) return 'Pick a valid day.';
  if (!isTimeValue(s.start) || !isTimeValue(s.end)) return 'Add start and end times.';
  if (s.start === s.end) return 'Start and end can’t be the same time.';
  return null;
}

/** Shift length in hours; an end at/before start crosses midnight. */
export function shiftHours(s: Pick<RosterShift, 'start' | 'end'>): number {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let mins = toMin(s.end) - toMin(s.start);
  if (mins <= 0) mins += 24 * 60;
  return round2(mins / 60);
}

export function shiftsForWeek(shifts: RosterShift[], weekStart: string): RosterShift[] {
  return shifts
    .filter((s) => isInWeek(s.date, weekStart))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.staffName.localeCompare(b.staffName));
}

/** Mon..Sun buckets for the week view (empty days included). */
export function groupShiftsByDay(shifts: RosterShift[], weekStart: string): { date: string; shifts: RosterShift[] }[] {
  const week = shiftsForWeek(shifts, weekStart);
  return weekDays(weekStart).map((date) => ({ date, shifts: week.filter((s) => s.date === date) }));
}

export interface StaffWeekHours { staffName: string; hours: number; shifts: number }

export function rosterHoursByStaff(shifts: RosterShift[], weekStart: string): StaffWeekHours[] {
  const byName = new Map<string, StaffWeekHours>();
  for (const s of shiftsForWeek(shifts, weekStart)) {
    const row = byName.get(s.staffName) ?? { staffName: s.staffName, hours: 0, shifts: 0 };
    row.hours = round2(row.hours + shiftHours(s));
    row.shifts += 1;
    byName.set(s.staffName, row);
  }
  return [...byName.values()].sort((a, b) => b.hours - a.hours || a.staffName.localeCompare(b.staffName));
}

/** Same person double-booked on overlapping shifts that day (overnight aware). */
export function findShiftConflicts(shifts: RosterShift[], candidate: RosterShift): RosterShift[] {
  const span = (s: RosterShift) => {
    const start = Number(s.start.slice(0, 2)) * 60 + Number(s.start.slice(3, 5));
    return { start, end: start + shiftHours(s) * 60 };
  };
  const c = span(candidate);
  return shifts.filter((s) => {
    if (s.id === candidate.id || s.date !== candidate.date) return false;
    if (s.staffName.trim().toLowerCase() !== candidate.staffName.trim().toLowerCase()) return false;
    const o = span(s);
    return c.start < o.end && o.start < c.end;
  });
}

export function sanitizeShifts(raw: unknown): RosterShift[] {
  return listOf(raw, (v) => {
    const shift: RosterShift = {
      id: str(v.id) || newOpsId('shift'),
      staffName: str(v.staffName).trim(),
      date: str(v.date),
      start: str(v.start),
      end: str(v.end),
      role: str(v.role),
      notes: str(v.notes),
    };
    return validateShift(shift) === null ? shift : null;
  });
}

/* ---------------- prep lists ---------------- */

export interface PrepItem {
  id: string;
  date: string;
  name: string;
  /** Free-form quantity as the kitchen writes it, e.g. "2 trays", "3 kg". */
  qty: string;
  notes: string;
  done: boolean;
  doneBy: string;
  doneAt: string; // ISO, '' when not done
}

export interface PrepTemplateItem { name: string; qty: string; notes: string }
export interface PrepTemplate { id: string; name: string; items: PrepTemplateItem[] }

export function validatePrepItem(p: Pick<PrepItem, 'name' | 'date'>): string | null {
  if (!p.name.trim()) return 'Add what needs prepping.';
  if (!isDateKey(p.date)) return 'Pick a valid day.';
  return null;
}

export function prepForDate(items: PrepItem[], date: string): PrepItem[] {
  return items
    .filter((i) => i.date === date)
    .sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name));
}

export function prepProgress(items: PrepItem[], date: string): { done: number; total: number } {
  const day = prepForDate(items, date);
  return { done: day.filter((i) => i.done).length, total: day.length };
}

/** Tick/untick one item, stamping who did it (PIN session name when signed). */
export function togglePrepDone(items: PrepItem[], id: string, who: string, atIso: string): PrepItem[] {
  return items.map((i) => {
    if (i.id !== id) return i;
    return i.done
      ? { ...i, done: false, doneBy: '', doneAt: '' }
      : { ...i, done: true, doneBy: who, doneAt: atIso };
  });
}

/**
 * Add a template's items to a day. Items already on that day (same name,
 * case-insensitive) are skipped so re-applying never duplicates the list.
 * Returns the new list plus how many were added/skipped.
 */
export function applyPrepTemplate(
  items: PrepItem[],
  template: PrepTemplate,
  date: string,
): { items: PrepItem[]; added: number; skipped: number } {
  const existing = new Set(prepForDate(items, date).map((i) => i.name.trim().toLowerCase()));
  const fresh: PrepItem[] = [];
  let skipped = 0;
  for (const t of template.items) {
    const key = t.name.trim().toLowerCase();
    if (!key || existing.has(key)) { skipped += 1; continue; }
    existing.add(key);
    fresh.push({
      id: newOpsId('prep'), date, name: t.name.trim(), qty: t.qty, notes: t.notes,
      done: false, doneBy: '', doneAt: '',
    });
  }
  return { items: [...items, ...fresh], added: fresh.length, skipped };
}

/** Snapshot a day's prep list as a reusable template (ticks dropped). */
export function templateFromPrep(name: string, items: PrepItem[], date: string): PrepTemplate {
  return {
    id: newOpsId('prep-tpl'),
    name: name.trim(),
    items: prepForDate(items, date).map((i) => ({ name: i.name, qty: i.qty, notes: i.notes })),
  };
}

export function sanitizePrepItems(raw: unknown): PrepItem[] {
  return listOf(raw, (v) => {
    const item: PrepItem = {
      id: str(v.id) || newOpsId('prep'),
      date: str(v.date),
      name: str(v.name).trim(),
      qty: str(v.qty),
      notes: str(v.notes),
      done: v.done === true,
      doneBy: str(v.doneBy),
      doneAt: str(v.doneAt),
    };
    return validatePrepItem(item) === null ? item : null;
  });
}

export function sanitizePrepTemplates(raw: unknown): PrepTemplate[] {
  return listOf(raw, (v) => {
    const name = str(v.name).trim();
    if (!name) return null;
    const items = listOf(v.items, (t) => {
      const itemName = str(t.name).trim();
      return itemName ? { name: itemName, qty: str(t.qty), notes: str(t.notes) } : null;
    });
    return { id: str(v.id) || newOpsId('prep-tpl'), name, items };
  });
}

/* ---------------- stock count + reorder ---------------- */

export interface StockItem {
  id: string;
  name: string;
  /** e.g. kg, L, box, each. */
  unit: string;
  /** Par level — reorder when the count drops below this. */
  parLevel: number;
  /** Latest count; null = never counted. */
  count: number | null;
  /** Optional cost per unit (NZD) for reorder value estimates. */
  unitCost: number | null;
  supplier: string;
  lastCountedAt: string; // ISO, '' when never counted
  lastCountedBy: string;
}

export function validateStockItem(s: Pick<StockItem, 'name' | 'parLevel'>): string | null {
  if (!s.name.trim()) return 'Add an item name.';
  if (!Number.isFinite(s.parLevel) || s.parLevel < 0) return 'Par level must be 0 or more.';
  return null;
}

export interface ReorderLine {
  item: StockItem;
  /** Units to order to get back to par. */
  orderQty: number;
  /** orderQty × unitCost when a unit cost is known, else null. */
  estCost: number | null;
}

/**
 * Auto reorder list: counted items below par, worst shortfall first.
 * Never-counted items are excluded (they need a count, not an order) —
 * see `uncountedStock`.
 */
export function reorderList(items: StockItem[]): ReorderLine[] {
  return items
    .filter((i) => i.count !== null && i.count < i.parLevel)
    .map((item) => {
      const orderQty = round2(item.parLevel - (item.count as number));
      return { item, orderQty, estCost: item.unitCost !== null ? round2(orderQty * item.unitCost) : null };
    })
    .sort((a, b) => b.orderQty - a.orderQty || a.item.name.localeCompare(b.item.name));
}

export function uncountedStock(items: StockItem[]): StockItem[] {
  return items.filter((i) => i.count === null);
}

export function reorderEstTotal(lines: ReorderLine[]): number {
  return round2(lines.reduce((sum, l) => sum + (l.estCost ?? 0), 0));
}

/** Plain-text reorder list for pasting into a supplier email/message. */
export function reorderListText(lines: ReorderLine[], date: string): string {
  const rows = lines.map((l) => {
    const unit = l.item.unit ? ` ${l.item.unit}` : '';
    const supplier = l.item.supplier ? ` (${l.item.supplier})` : '';
    return `- ${l.item.name}: order ${l.orderQty}${unit} (have ${l.item.count}, par ${l.item.parLevel})${supplier}`;
  });
  return [`Reorder list — ${formatDateLabel(date)}`, ...rows].join('\n');
}

export function sanitizeStockItems(raw: unknown): StockItem[] {
  return listOf(raw, (v) => {
    const parLevel = num(v.parLevel);
    const item: StockItem = {
      id: str(v.id) || newOpsId('stock'),
      name: str(v.name).trim(),
      unit: str(v.unit),
      parLevel: parLevel ?? 0,
      count: num(v.count),
      unitCost: num(v.unitCost),
      supplier: str(v.supplier),
      lastCountedAt: str(v.lastCountedAt),
      lastCountedBy: str(v.lastCountedBy),
    };
    return validateStockItem(item) === null ? item : null;
  });
}

/* ---------------- date labels ---------------- */

export type LabelKind = 'prep' | 'expiry';

export interface DateLabel {
  id: string;
  kind: LabelKind;
  item: string;
  /** Prep/opened date. */
  prepDate: string;
  /** Use-by date printed big on the label. */
  useByDate: string;
  staffName: string;
  createdAt: string; // ISO
}

export interface LabelInput {
  kind: LabelKind;
  item: string;
  prepDate: string;
  /** Days from prep date to use-by (ignored when useByDate is given). */
  shelfLifeDays: number;
  useByDate?: string;
  staffName: string;
  copies: number;
}

export const MAX_LABEL_COPIES = 60;

export function validateLabelInput(input: LabelInput): string | null {
  if (!input.item.trim()) return 'Add the item name for the label.';
  if (!isDateKey(input.prepDate)) return 'Pick a valid prep date.';
  if (input.useByDate !== undefined && input.useByDate !== '' && !isDateKey(input.useByDate)) {
    return 'Use-by date isn’t valid.';
  }
  if (!input.useByDate && (!Number.isFinite(input.shelfLifeDays) || input.shelfLifeDays < 0)) {
    return 'Shelf life must be 0 days or more.';
  }
  if (!Number.isFinite(input.copies) || input.copies < 1) return 'Print at least 1 label.';
  return null;
}

export function labelUseBy(input: Pick<LabelInput, 'prepDate' | 'shelfLifeDays' | 'useByDate'>): string {
  if (input.useByDate && isDateKey(input.useByDate)) return input.useByDate;
  return addDaysKey(input.prepDate, Math.max(0, Math.floor(input.shelfLifeDays)));
}

/** Expand one form entry into `copies` labels for the print sheet. */
export function buildLabels(input: LabelInput, atIso: string): DateLabel[] {
  const copies = Math.min(MAX_LABEL_COPIES, Math.max(1, Math.floor(input.copies)));
  const useByDate = labelUseBy(input);
  return Array.from({ length: copies }, () => ({
    id: newOpsId('label'),
    kind: input.kind,
    item: input.item.trim(),
    prepDate: input.prepDate,
    useByDate,
    staffName: input.staffName.trim(),
    createdAt: atIso,
  }));
}

export type LabelStatus = 'expired' | 'use-today' | 'ok';

export function labelStatus(label: Pick<DateLabel, 'useByDate'>, today: string): LabelStatus {
  if (label.useByDate < today) return 'expired';
  if (label.useByDate === today) return 'use-today';
  return 'ok';
}

export function sanitizeLabels(raw: unknown): DateLabel[] {
  return listOf(raw, (v) => {
    const label: DateLabel = {
      id: str(v.id) || newOpsId('label'),
      kind: v.kind === 'expiry' ? 'expiry' : 'prep',
      item: str(v.item).trim(),
      prepDate: str(v.prepDate),
      useByDate: str(v.useByDate),
      staffName: str(v.staffName),
      createdAt: str(v.createdAt),
    };
    return label.item && isDateKey(label.prepDate) && isDateKey(label.useByDate) ? label : null;
  });
}

/* ---------------- waste log ---------------- */

export const WASTE_REASONS = [
  'Expired / use-by passed',
  'Spoiled',
  'Over-prepped',
  'Dropped / damaged',
  'Cooking error',
  'Customer return',
  'Other',
] as const;
export type WasteReason = (typeof WASTE_REASONS)[number];

export interface WasteEntry {
  id: string;
  date: string;
  item: string;
  qty: number;
  unit: string;
  reason: string;
  /** Total NZD value wasted (qty × unit cost when known). */
  cost: number;
  recordedBy: string;
  notes: string;
}

export function validateWasteEntry(w: Pick<WasteEntry, 'item' | 'date' | 'qty' | 'cost'>): string | null {
  if (!w.item.trim()) return 'Add what was wasted.';
  if (!isDateKey(w.date)) return 'Pick a valid day.';
  if (!Number.isFinite(w.qty) || w.qty <= 0) return 'Quantity must be more than 0.';
  if (!Number.isFinite(w.cost) || w.cost < 0) return 'Cost can’t be negative.';
  return null;
}

/** Cost from qty × unit cost when a unit cost is given, else the manual total. */
export function wasteCost(qty: number, unitCost: number | null, manualCost: number): number {
  if (unitCost !== null && Number.isFinite(unitCost) && unitCost >= 0 && Number.isFinite(qty)) {
    return round2(qty * unitCost);
  }
  return Number.isFinite(manualCost) ? round2(manualCost) : 0;
}

export interface WasteReasonTotal { reason: string; cost: number; entries: number }
export interface WasteWeekTotal { weekStart: string; cost: number; entries: number }

export interface WasteTotals {
  totalCost: number;
  entries: number;
  byReason: WasteReasonTotal[];
  byWeek: WasteWeekTotal[];
}

/**
 * Totals over `entries` (pass a week-filtered list for a week view, or all
 * entries for the by-week history). byReason is dearest first; byWeek is
 * most recent week first.
 */
export function wasteTotals(entries: WasteEntry[]): WasteTotals {
  const reasons = new Map<string, WasteReasonTotal>();
  const weeks = new Map<string, WasteWeekTotal>();
  let totalCost = 0;
  for (const e of entries) {
    totalCost += e.cost;
    const reason = e.reason || 'Other';
    const r = reasons.get(reason) ?? { reason, cost: 0, entries: 0 };
    r.cost = round2(r.cost + e.cost);
    r.entries += 1;
    reasons.set(reason, r);
    if (isDateKey(e.date)) {
      const ws = weekStartKey(e.date);
      const w = weeks.get(ws) ?? { weekStart: ws, cost: 0, entries: 0 };
      w.cost = round2(w.cost + e.cost);
      w.entries += 1;
      weeks.set(ws, w);
    }
  }
  return {
    totalCost: round2(totalCost),
    entries: entries.length,
    byReason: [...reasons.values()].sort((a, b) => b.cost - a.cost || a.reason.localeCompare(b.reason)),
    byWeek: [...weeks.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart)),
  };
}

export function wasteForWeek(entries: WasteEntry[], weekStart: string): WasteEntry[] {
  return entries
    .filter((e) => isInWeek(e.date, weekStart))
    .sort((a, b) => b.date.localeCompare(a.date) || b.cost - a.cost);
}

export function sanitizeWasteEntries(raw: unknown): WasteEntry[] {
  return listOf(raw, (v) => {
    const entry: WasteEntry = {
      id: str(v.id) || newOpsId('waste'),
      date: str(v.date),
      item: str(v.item).trim(),
      qty: num(v.qty) ?? 0,
      unit: str(v.unit),
      reason: str(v.reason) || 'Other',
      cost: num(v.cost) ?? 0,
      recordedBy: str(v.recordedBy),
      notes: str(v.notes),
    };
    return validateWasteEntry(entry) === null ? entry : null;
  });
}
