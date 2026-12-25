import type { GuidedItem } from './guidedFlow';

/**
 * Staff home task groups — Chomp Kitchen App style.
 *
 * Staff see colour task-group cards with due counts, nothing else:
 * no dashboards, no analytics, no manager tabs. One tap on a card
 * starts the guided flow filtered to that group only. Counts come
 * from the same guided queue managers use, so they can never drift.
 * Manager-only items (certificate expiry, 4-week review) map to no
 * staff group and never appear on the staff home.
 */
export type StaffGroupId =
  | 'opening' | 'temp-checks' | 'facility' | 'staffing'
  | 'daily-cleaning' | 'weekly-cleaning' | 'cooking' | 'cooling'
  | 'calibration' | 'closing';

export interface StaffGroupMeta {
  id: StaffGroupId;
  label: string;
  sub: string;
  /** Card gradient (Chomp-style colour cards). */
  gradient: string;
}

export const STAFF_GROUPS: StaffGroupMeta[] = [
  { id: 'opening', label: 'Opening', sub: 'Start-of-day checks', gradient: 'linear-gradient(135deg,#f59e0b,#f97316)' },
  { id: 'temp-checks', label: 'Temp Checks', sub: 'Fridges & freezers', gradient: 'linear-gradient(135deg,#0ea5e9,#2563eb)' },
  { id: 'facility', label: 'Facility', sub: 'Bins, grill, fridges', gradient: 'linear-gradient(135deg,#14b8a6,#0f766e)' },
  { id: 'staffing', label: 'Staffing', sub: 'Fit for work & roster', gradient: 'linear-gradient(135deg,#a855f7,#7c3aed)' },
  { id: 'daily-cleaning', label: 'Daily Cleaning', sub: 'Benches, floors, bins', gradient: 'linear-gradient(135deg,#22c55e,#15803d)' },
  { id: 'weekly-cleaning', label: 'Weekly Cleaning', sub: 'Deep clean jobs', gradient: 'linear-gradient(135deg,#10b981,#065f46)' },
  { id: 'cooking', label: 'Meat & Poultry', sub: 'Weekly batch temps', gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)' },
  { id: 'cooling', label: 'Cooling', sub: 'Cooling hot food', gradient: 'linear-gradient(135deg,#06b6d4,#0369a1)' },
  { id: 'calibration', label: 'Calibration', sub: 'Thermometer check', gradient: 'linear-gradient(135deg,#64748b,#334155)' },
  { id: 'closing', label: 'Closing', sub: 'End-of-day checks', gradient: 'linear-gradient(135deg,#6366f1,#312e81)' },
];

export function staffGroupMeta(id: StaffGroupId): StaffGroupMeta {
  return STAFF_GROUPS.find((g) => g.id === id) ?? STAFF_GROUPS[0];
}

/** Which staff card a guided-queue item belongs to (null = manager-only). */
export function staffGroupForItem(item: GuidedItem): StaffGroupId | null {
  switch (item.kind) {
    case 'temp': return 'temp-checks';
    case 'diary': return item.phase === 'opening' ? 'opening' : 'closing';
    case 'cleaning': return 'daily-cleaning';
    case 'review': return null;
    case 'due':
      switch (item.dueKind) {
        case 'cooking': return 'cooking';
        case 'cooling': return 'cooling';
        case 'calibration': return 'calibration';
        case 'cleaning-deep': return 'weekly-cleaning';
        case 'expiry': return null;
        case 'chomp-group':
          if (item.id === 'due-chomp-facility') return 'facility';
          if (item.id === 'due-chomp-staffing') return 'staffing';
          if (item.id === 'due-chomp-daily-cleaning') return 'daily-cleaning';
          if (item.id === 'due-chomp-weekly-cleaning') return 'weekly-cleaning';
          return null;
      }
  }
}

export interface StaffCard extends StaffGroupMeta {
  due: number;
}

/** Due cards only, in group order. Empty = everything done. */
export function buildStaffCards(items: GuidedItem[]): StaffCard[] {
  const counts = new Map<StaffGroupId, number>();
  for (const item of items) {
    const g = staffGroupForItem(item);
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return STAFF_GROUPS
    .filter((g) => (counts.get(g.id) ?? 0) > 0)
    .map((g) => ({ ...g, due: counts.get(g.id)! }));
}

/** Queue items for one staff group run. */
export function filterStaffGroup(items: GuidedItem[], group: StaffGroupId): GuidedItem[] {
  return items.filter((item) => staffGroupForItem(item) === group);
}

/** Whole staff shift: every staff item, manager-only items excluded. */
export function filterStaffShift(items: GuidedItem[]): GuidedItem[] {
  return items.filter((item) => staffGroupForItem(item) !== null);
}
