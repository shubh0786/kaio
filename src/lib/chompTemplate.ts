import type { Unit } from '../temp-log/types';

/**
 * Chomp-parity Majestic template (workstream 1/3: data only).
 *
 * Kaio already had generic equipment (`buildEquipmentUnits`: "Fridge 1…",
 * "Freezer 1…"), a 3-item opening / 5-item closing diary, a free-text
 * cleaning log and a 4-unit demo venue. What it did not have is the
 * Majestic venue as configured in Chomp: named fridges/freezers and
 * grouped, tickable checklists (Opening, Closing, Temp Checks, Facility,
 * Staffing, Daily/Weekly Cleaning) with frequencies, due times and
 * am/pm segments. This module is that template as pure, typed data plus
 * small helpers the guided queue can consume; it touches no storage and
 * renders nothing, so later workstreams own persistence and UI.
 *
 * "Complete All" semantics (Daily/Weekly Cleaning): the group carries
 * `completeAll: true`, meaning one action ticks every item in the group
 * (`completeAllItemIds`) and the group only counts as complete when
 * every item is ticked (`isGroupComplete`) — unticking any single item
 * afterwards makes the group incomplete again. There is no separate
 * group-level done flag to drift out of sync with the items.
 */

export type ChompSegment = 'am' | 'pm';
export type ChompFrequency = 'daily' | 'weekly';
export type ChompUnitKind = 'fridge' | 'freezer';
export type ChompItemKind = 'tick' | 'temp';
export type ChompGroupId =
  | 'opening'
  | 'closing'
  | 'temp-checks'
  | 'facility'
  | 'staffing'
  | 'daily-cleaning'
  | 'weekly-cleaning';

/** Nav tab a guided-queue item for this group should open (see lib/nav). */
export type ChompTab = 'temps' | 'diary' | 'cleaning' | 'staff';

export interface ChompTemplateUnit extends Unit {
  kind: ChompUnitKind;
  /** Position in the physical walk staff take when checking temps. */
  walkOrder: number;
}

export interface ChompItem {
  id: string;
  label: string;
  kind: ChompItemKind;
  frequency: ChompFrequency;
  segment: ChompSegment;
  /** Local 24h "HH:MM" the item is due by. */
  dueTime: string;
  /** Set on Temp Checks items: the unit whose temperature is recorded. */
  unitId?: string;
}

export interface ChompGroup {
  id: ChompGroupId;
  label: string;
  frequency: ChompFrequency;
  segment: ChompSegment;
  /** Local 24h "HH:MM" the group is due by. */
  dueTime: string;
  tab: ChompTab;
  /** True when one "Complete All" action ticks every item (cleaning). */
  completeAll: boolean;
  items: ChompItem[];
}

/**
 * Majestic equipment in walk order. Chilled food is held at 0–5°C
 * (milk a degree tighter, 0–4°C, as it turns fastest); freezers run
 * −25 to −18°C so a reading above −18°C is out of range.
 */
export const MAJESTIC_UNITS: ChompTemplateUnit[] = [
  { id: 'majestic-prep', name: 'Prep', kind: 'fridge', minTemp: 0, maxTemp: 5, walkOrder: 1 },
  { id: 'majestic-fridge', name: 'Fridge', kind: 'fridge', minTemp: 0, maxTemp: 5, walkOrder: 2 },
  { id: 'majestic-storage', name: 'Storage', kind: 'fridge', minTemp: 0, maxTemp: 5, walkOrder: 3 },
  { id: 'majestic-milk', name: 'Milk', kind: 'fridge', minTemp: 0, maxTemp: 4, walkOrder: 4 },
  { id: 'majestic-drink', name: 'Drink', kind: 'fridge', minTemp: 0, maxTemp: 5, walkOrder: 5 },
  { id: 'majestic-freezer-1', name: 'Freezer 1', kind: 'freezer', minTemp: -25, maxTemp: -18, walkOrder: 6 },
  { id: 'majestic-freezer-2', name: 'Freezer 2', kind: 'freezer', minTemp: -25, maxTemp: -18, walkOrder: 7 },
  { id: 'majestic-chest-freezer', name: 'Chest Freezer', kind: 'freezer', minTemp: -25, maxTemp: -18, walkOrder: 8 },
];

/** Plain `Unit[]` copies for storage / setupConfig / guidedFlow. */
export function majesticUnits(): Unit[] {
  return [...MAJESTIC_UNITS]
    .sort((a, b) => a.walkOrder - b.walkOrder)
    .map(({ id, name, minTemp, maxTemp }) => ({ id, name, minTemp, maxTemp }));
}

const tick = (
  id: string,
  label: string,
  segment: ChompSegment,
  dueTime: string,
  frequency: ChompFrequency = 'daily',
): ChompItem => ({ id, label, kind: 'tick', frequency, segment, dueTime });

const group = (
  id: ChompGroupId,
  label: string,
  frequency: ChompFrequency,
  segment: ChompSegment,
  dueTime: string,
  tab: ChompTab,
  completeAll: boolean,
  items: ChompItem[],
): ChompGroup => ({ id, label, frequency, segment, dueTime, tab, completeAll, items });

export const MAJESTIC_GROUPS: ChompGroup[] = [
  group('opening', 'Opening', 'daily', 'am', '07:30', 'diary', false, [
    tick('opening-unlock', 'Unlock, alarm off, lights and extraction on', 'am', '07:30'),
    tick('opening-staff-fit', 'Staff are fit for work, clean and presentable', 'am', '07:30'),
    tick('opening-handwash', 'Hand washing and cleaning materials available', 'am', '07:30'),
    tick('opening-benches', 'Food preparation areas clean and sanitised', 'am', '07:30'),
    tick('opening-coffee-machine', 'Coffee machine on, flushed and dialled in', 'am', '07:30'),
    tick('opening-display', 'Display cabinet stocked, labelled and in date', 'am', '07:30'),
    tick('opening-pos', 'POS and float ready', 'am', '07:30'),
    tick('opening-outdoor', 'Outdoor seating and signage out', 'am', '07:30'),
  ]),
  group('closing', 'Closing', 'daily', 'pm', '16:30', 'diary', false, [
    tick('closing-food-protected', 'Food is protected from contamination', 'pm', '16:30'),
    tick('closing-perishable-temp', 'Perishable food stored at correct temperature', 'pm', '16:30'),
    tick('closing-use-by', 'Food past use-by date thrown away', 'pm', '16:30'),
    tick('closing-label-date', 'All stored food labelled and dated', 'pm', '16:30'),
    tick('closing-display-emptied', 'Display cabinet emptied and wiped out', 'pm', '16:30'),
    tick('closing-coffee-machine', 'Coffee machine back-flushed and milk lines cleaned', 'pm', '16:30'),
    tick('closing-grill-hobs', 'Grill and hobs cleaned and switched off', 'pm', '16:30'),
    tick('closing-benches', 'Benches and prep areas cleaned and sanitised', 'pm', '16:30'),
    tick('closing-sinks', 'Sinks emptied, cleaned and left clear', 'pm', '16:30'),
    tick('closing-floors', 'Floors swept and mopped', 'pm', '16:30'),
    tick('closing-waste', 'Waste removed and fresh bags in place', 'pm', '16:30'),
    tick('closing-outdoor', 'Outdoor seating and signage brought in', 'pm', '16:30'),
    tick('closing-pos', 'POS cashed up and float secured', 'pm', '16:30'),
    tick('closing-appliances', 'Appliances and extraction switched off', 'pm', '16:30'),
    tick('closing-lock-up', 'Doors and windows locked, alarm set', 'pm', '16:30'),
  ]),
  group(
    'temp-checks', 'Temp Checks', 'daily', 'am', '08:00', 'temps', false,
    majesticUnits().map((u) => ({
      id: `temp-${u.id}`,
      label: `${u.name} temperature`,
      kind: 'temp' as const,
      frequency: 'daily' as const,
      segment: 'am' as const,
      dueTime: '08:00',
      unitId: u.id,
    })),
  ),
  group('facility', 'Facility', 'daily', 'am', '08:00', 'cleaning', false, [
    tick('facility-rubbish-bins', 'Rubbish Bins', 'pm', '16:00'),
    tick('facility-grill-hobs', 'Grill & Hobs', 'am', '08:00'),
    tick('facility-fridges', 'Fridges', 'am', '08:00'),
  ]),
  group('staffing', 'Staffing', 'daily', 'am', '07:30', 'staff', false, [
    tick('staffing-fit-for-work', 'All staff fit for work; sick staff stood down', 'am', '07:30'),
    tick('staffing-roster', 'Roster, breaks and cover confirmed for today', 'am', '07:30'),
    tick('staffing-training', 'Staff training records up to date', 'am', '09:00', 'weekly'),
  ]),
  group('daily-cleaning', 'Daily Cleaning', 'daily', 'pm', '16:30', 'cleaning', true, [
    tick('daily-cleaning-benches', 'Benches and food-contact surfaces', 'pm', '16:30'),
    tick('daily-cleaning-chopping-boards', 'Chopping boards and utensils', 'pm', '16:30'),
    tick('daily-cleaning-coffee-machine', 'Coffee machine, group heads and steam wands', 'pm', '16:30'),
    tick('daily-cleaning-display', 'Display cabinet glass and shelves', 'pm', '16:30'),
    tick('daily-cleaning-fridge-handles', 'Fridge and freezer handles and seals', 'pm', '16:30'),
    tick('daily-cleaning-sinks', 'Sinks and dish area', 'pm', '16:30'),
    tick('daily-cleaning-floors', 'Kitchen and café floors', 'pm', '16:30'),
    tick('daily-cleaning-tables', 'Tables, chairs and counter', 'pm', '16:30'),
    tick('daily-cleaning-toilets', 'Toilets checked and cleaned', 'pm', '16:30'),
    tick('daily-cleaning-bins', 'Bins emptied, relined and lids wiped', 'pm', '16:30'),
  ]),
  group('weekly-cleaning', 'Weekly Cleaning', 'weekly', 'pm', '16:30', 'cleaning', true, [
    tick('weekly-cleaning-fridges', 'Fridges emptied, cleaned inside and out', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-freezers', 'Freezers checked, defrosted if needed, seals cleaned', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-oven-grill', 'Oven, grill and hobs deep cleaned', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-extraction', 'Extraction filters degreased', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-dry-store', 'Dry store shelves wiped and stock rotated', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-walls', 'Walls, splashbacks and skirting wiped', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-floor-drains', 'Floor drains cleaned and flushed', 'pm', '16:30', 'weekly'),
    tick('weekly-cleaning-bins-area', 'Bin area washed down', 'pm', '16:30', 'weekly'),
  ]),
];

export function chompGroup(id: ChompGroupId): ChompGroup {
  const found = MAJESTIC_GROUPS.find((g) => g.id === id);
  if (!found) throw new Error(`Unknown Chomp template group: ${id}`);
  return found;
}

export function chompGroupsForSegment(segment: ChompSegment): ChompGroup[] {
  return MAJESTIC_GROUPS.filter(
    (g) => g.segment === segment || g.items.some((i) => i.segment === segment),
  );
}

/** Item ids a "Complete All" action ticks (empty for non-Complete-All groups). */
export function completeAllItemIds(g: ChompGroup): string[] {
  return g.completeAll ? g.items.map((i) => i.id) : [];
}

/** A group is complete only when every item is ticked — no separate flag. */
export function isGroupComplete(g: ChompGroup, checkedIds: Iterable<string>): boolean {
  const checked = new Set(checkedIds);
  return g.items.length > 0 && g.items.every((i) => checked.has(i.id));
}

export function groupProgress(
  g: ChompGroup,
  checkedIds: Iterable<string>,
): { done: number; total: number; complete: boolean } {
  const checked = new Set(checkedIds);
  const done = g.items.filter((i) => checked.has(i.id)).length;
  return { done, total: g.items.length, complete: isGroupComplete(g, checked) };
}

/**
 * Whether an item belongs in the queue at `hour` (local). Mirrors
 * guidedFlow's periods: am items are due from opening and stay due
 * until done; pm items join from 3pm (closing), so a morning run is
 * never nagged for closing checks.
 */
export function isItemDueAt(item: ChompItem, hour: number): boolean {
  return item.segment === 'am' || hour >= 15;
}

/** One guided-queue-ready descriptor per due, not-yet-checked item. */
export interface ChompQueueDescriptor {
  /** Stable queue id, e.g. `chomp-closing-closing-lock-up`. */
  id: string;
  groupId: ChompGroupId;
  groupLabel: string;
  itemId: string;
  label: string;
  kind: ChompItemKind;
  frequency: ChompFrequency;
  segment: ChompSegment;
  dueTime: string;
  tab: ChompTab;
  /** Temp Checks only: unit to record against (queue id `temp-<unitId>`). */
  unitId?: string;
  /** True when this item's group offers a Complete All action. */
  completeAll: boolean;
}

/**
 * Due template items for the guided queue, in template (walk) order,
 * skipping anything already checked. Temp items keep guidedFlow's
 * `temp-<unitId>` id convention so they line up with the existing
 * temperature queue items instead of duplicating them.
 */
export function dueChompItems(
  hour: number,
  checkedIds: Iterable<string> = [],
  groups: ChompGroup[] = MAJESTIC_GROUPS,
): ChompQueueDescriptor[] {
  const checked = new Set(checkedIds);
  const out: ChompQueueDescriptor[] = [];
  for (const g of groups) {
    for (const item of g.items) {
      if (checked.has(item.id) || !isItemDueAt(item, hour)) continue;
      out.push({
        id: item.kind === 'temp' && item.unitId ? `temp-${item.unitId}` : `chomp-${g.id}-${item.id}`,
        groupId: g.id,
        groupLabel: g.label,
        itemId: item.id,
        label: item.label,
        kind: item.kind,
        frequency: item.frequency,
        segment: item.segment,
        dueTime: item.dueTime,
        tab: g.tab,
        ...(item.unitId ? { unitId: item.unitId } : {}),
        completeAll: g.completeAll,
      });
    }
  }
  return out;
}

export interface ChompTemplateSummary {
  units: number;
  fridges: number;
  freezers: number;
  groups: number;
  items: number;
  tickItems: number;
  tempItems: number;
}

export function chompTemplateSummary(): ChompTemplateSummary {
  const items = MAJESTIC_GROUPS.flatMap((g) => g.items);
  return {
    units: MAJESTIC_UNITS.length,
    fridges: MAJESTIC_UNITS.filter((u) => u.kind === 'fridge').length,
    freezers: MAJESTIC_UNITS.filter((u) => u.kind === 'freezer').length,
    groups: MAJESTIC_GROUPS.length,
    items: items.length,
    tickItems: items.filter((i) => i.kind === 'tick').length,
    tempItems: items.filter((i) => i.kind === 'temp').length,
  };
}
