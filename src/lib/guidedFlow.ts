import type { Unit, TemperatureRecord } from '../temp-log/types';
import { latestTempRecord } from '../temp-log/tempSecurity';

/**
 * Guided one-by-one checks queue (pure, unit-testable).
 *
 * Staff should not navigate manually: the queue is everything due, one item
 * per screen, ordered for the time of day —
 *   opening (<11am):  temps (walk order) → opening diary → cleaning →
 *                     cooking/cooling/calibration/expiry → 4-week review
 *   midday (11–3pm):  temps → cooking/cooling (prep-time validation) →
 *                     diary → cleaning → calibration/expiry → review
 *   closing (3pm+):   temps → diary (any opening left, then closing) →
 *                     cleaning → cooking/cooling/calibration/expiry → review
 * Tapping a temperature saves immediately and auto-advances. Complex due
 * items (cooking, cooling, calibration, expiry, review) are only ever
 * "open the full form" or "skip" — guided checks never auto-complete them.
 */

export const OPENING_LABELS = [
  'Staff are fit for work, clean and presentable',
  'Food preparation areas are clean',
  'Hand washing and cleaning materials available',
];

export const CLOSING_LABELS = [
  'Food is protected from contamination',
  'Perishable food stored at correct temperature',
  'Food past use-by date thrown away',
  'Cleaning completed',
  'Waste removed and fresh bags in place',
];

export type GuidedPeriod = 'opening' | 'midday' | 'closing';

export function guidedPeriod(hour: number): GuidedPeriod {
  if (hour >= 15) return 'closing';
  if (hour >= 11) return 'midday';
  return 'opening';
}

export const GUIDED_PERIOD_LABELS: Record<GuidedPeriod, string> = {
  opening: 'Opening checks',
  midday: 'Midday checks',
  closing: 'Closing checks',
};

/**
 * How long the "saved" flash blocks input before auto-advancing.
 * Was 650 ms/item (20 items = 13 s of dead time, audit 2026-12-28);
 * 400 ms still lets the tick draw finish, staff can tap the flash to
 * continue immediately, and the brief block guards against a double
 * tap landing on the next fridge. Reduced-motion skips it entirely.
 * The summary screen never auto-exits: staff tap Done when ready.
 */
export const GUIDED_FLASH_MS = 400;

/** Complex due items surfaced in the queue as open/skip (never auto-done). */
export type DueKind = 'cooking' | 'cooling' | 'calibration' | 'expiry' | 'cleaning-deep' | 'chomp-group';

export interface DueExtraInput {
  id: string;
  dueKind: DueKind;
  label: string;
  detail: string;
  /** Module/view to open for the full form (a nav Tab id). */
  tab: string;
  due: boolean;
}

export interface LastTempValue {
  temperature: string;
  date: string; // yyyy-MM-dd, before today
}

export type GuidedItem =
  | { kind: 'temp'; id: string; unit: Unit; alreadyLogged: string | null; lastValue: LastTempValue | null }
  | { kind: 'diary'; id: string; phase: 'opening' | 'closing'; index: number; label: string }
  | { kind: 'cleaning'; id: string }
  | { kind: 'due'; id: string; dueKind: DueKind; label: string; detail: string; tab: string }
  | { kind: 'review'; id: string; daysOverdue: number };

export interface DiaryState {
  openingChecks?: boolean[];
  closingChecks?: boolean[];
}

export interface GuidedQueueInput {
  units: Unit[];
  records: TemperatureRecord[];
  diary?: DiaryState;
  cleaningToday: number;
  reviewDaysOverdue?: number; // >28 means overdue prompt
  date: string;
  hour: number; // local hour, decides period + opening vs closing diary
  closed: boolean;
  /** @deprecated Already-logged units are never re-queued (duplicate re-record). Kept for call-site compatibility; ignored. */
  recheck: boolean;
  /** From the setup-generated task configuration; default true (legacy). */
  includeDiary?: boolean;
  includeCleaning?: boolean;
  /** Cooking/cooling/calibration/expiry due state, computed by the caller. */
  dueExtras?: DueExtraInput[];
  /**
   * Physical walk order (unit ids in the order staff pass them).
   * Default/empty = configuration order. Unknown ids are ignored and
   * units missing from the list keep config order after the listed ones.
   */
  walkOrder?: string[];
  /**
   * Due/review item ids skipped earlier today ("Skip for today"). They
   * stay out of the queue until tomorrow so auto-start does not re-hijack
   * every app open for a certificate expiring in 3 weeks. Temps, diary
   * and cleaning are never snoozed — they are today's records.
   */
  snoozedIds?: string[];
}

export interface GuidedQueue {
  items: GuidedItem[];
  /** Units already logged today (always excluded from the queue), in walk order. */
  doneUnits: { unit: Unit; temperature: string }[];
  period: GuidedPeriod;
  /** e.g. "Closing diary checks from 3pm" when nothing is due right now. */
  nextDueLabel: string | null;
}

/** Units in walk order; config order is the default and the tie-break. */
export function orderUnitsByWalk(units: Unit[], walkOrder?: string[]): Unit[] {
  if (!walkOrder?.length) return [...units];
  const rank = new Map(walkOrder.map((id, i) => [id, i]));
  return units
    .map((unit, i) => ({ unit, i }))
    .sort((a, b) => {
      const ra = rank.get(a.unit.id);
      const rb = rank.get(b.unit.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.i - b.i;
    })
    .map(({ unit }) => unit);
}

/** Move one unit id up/down a walk-order list (for the order editor). */
export function moveWalkOrder(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Most recent temperature recorded for a unit before `date`. */
export function lastTempValue(
  records: TemperatureRecord[],
  unitId: string,
  date: string,
): LastTempValue | null {
  const days = [...new Set(
    records.filter((r) => r.unitId === unitId && r.date < date).map((r) => r.date),
  )].sort().reverse();
  for (const day of days) {
    // Latest entry for the day wins — a day cleared by tombstone has no
    // value, so fall through to the previous day that still has one.
    const latest = latestTempRecord(records, unitId, day);
    if (latest?.temperature) return { temperature: latest.temperature, date: day };
  }
  return null;
}

const ORDER: Record<GuidedPeriod, Record<string, number>> = {
  opening: { temp: 0, diary: 1, cleaning: 2, cooking: 3, cooling: 4, calibration: 5, expiry: 6, 'cleaning-deep': 7, review: 8 },
  midday: { temp: 0, cooking: 1, cooling: 2, diary: 3, cleaning: 4, calibration: 5, expiry: 6, 'cleaning-deep': 7, review: 8 },
  closing: { temp: 0, diary: 1, cleaning: 2, cooking: 3, cooling: 4, calibration: 5, expiry: 6, 'cleaning-deep': 7, review: 8 },
};

function orderKey(item: GuidedItem): string {
  return item.kind === 'due' ? item.dueKind : item.kind;
}

export function buildGuidedQueue(input: GuidedQueueInput): GuidedQueue {
  const period = guidedPeriod(input.hour);
  const doneUnits: GuidedQueue['doneUnits'] = [];
  if (input.closed) return { items: [], doneUnits, period, nextDueLabel: null };

  const items: GuidedItem[] = [];

  // 1. Temperatures, fridge by fridge, in walk order (default config order),
  //    each carrying its last recorded value as a shown default.
  for (const unit of orderUnitsByWalk(input.units, input.walkOrder)) {
    const latest = latestTempRecord(input.records, unit.id, input.date);
    const rec = latest?.temperature ? latest : undefined;
    if (rec) {
      // Already logged today: reported as done, never re-queued — a second
      // guided reading would overwrite/fabricate today's record.
      doneUnits.push({ unit, temperature: rec.temperature });
    } else {
      items.push({
        kind: 'temp',
        id: `temp-${unit.id}`,
        unit,
        alreadyLogged: null,
        lastValue: lastTempValue(input.records, unit.id, input.date),
      });
    }
  }

  // 2. Diary checks one by one. Opening checks are due all day until done;
  //    from 3pm the closing checks join the same queue (after any opening
  //    checks still outstanding) so one run can finish the day.
  const opening = OPENING_LABELS.map((_, i) => input.diary?.openingChecks?.[i] ?? false);
  const closing = CLOSING_LABELS.map((_, i) => input.diary?.closingChecks?.[i] ?? false);
  const openingDone = opening.every(Boolean);
  const closingDone = closing.every(Boolean);
  if (input.includeDiary !== false) {
    opening.forEach((done, i) => {
      if (!done) items.push({ kind: 'diary', id: `diary-opening-${i}`, phase: 'opening', index: i, label: OPENING_LABELS[i] });
    });
    if (input.hour >= 15) {
      closing.forEach((done, i) => {
        if (!done) items.push({ kind: 'diary', id: `diary-closing-${i}`, phase: 'closing', index: i, label: CLOSING_LABELS[i] });
      });
    }
  }

  // 3. Cleaning.
  if (input.includeCleaning !== false && input.cleaningToday === 0) items.push({ kind: 'cleaning', id: 'cleaning' });

  // 4. Full due-queue extras: cooking / cooling / calibration / expiry /
  //    weekly deep clean. Open-or-skip only — never auto-completed here.
  const snoozed = new Set(input.snoozedIds ?? []);
  for (const extra of input.dueExtras ?? []) {
    if (!extra.due || snoozed.has(extra.id)) continue;
    items.push({
      kind: 'due', id: extra.id, dueKind: extra.dueKind,
      label: extra.label, detail: extra.detail, tab: extra.tab,
    });
  }

  // 5. Overdue 4-week (monthly) review prompt (open or skip).
  if (input.reviewDaysOverdue !== undefined && input.reviewDaysOverdue > 28 && !snoozed.has('review')) {
    items.push({ kind: 'review', id: 'review', daysOverdue: input.reviewDaysOverdue });
  }

  // Time-of-day ordering (stable: walk order and diary sequence survive).
  const weights = ORDER[period];
  const ordered = items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => (weights[orderKey(a.item)] - weights[orderKey(b.item)]) || (a.i - b.i))
    .map(({ item }) => item);

  const nextDueLabel =
    input.includeDiary !== false && openingDone && !closingDone && input.hour < 15
      ? 'Closing diary checks from 3pm'
      : null;

  return { items: ordered, doneUnits, period, nextDueLabel };
}

export interface GuidedResult {
  itemId: string;
  kind: GuidedItem['kind'];
  label: string;
  outcome: 'pass' | 'fail' | 'done' | 'skipped';
  detail?: string;
}

export interface GuidedSummary {
  tempsLogged: number;
  tempsPass: number;
  tempsFail: number;
  correctiveActions: number;
  otherDone: number;
  skipped: number;
  total: number;
}

export function summariseGuided(results: GuidedResult[]): GuidedSummary {
  const temps = results.filter((r) => r.kind === 'temp' && r.outcome !== 'skipped');
  return {
    tempsLogged: temps.length,
    tempsPass: temps.filter((r) => r.outcome === 'pass').length,
    tempsFail: temps.filter((r) => r.outcome === 'fail').length,
    correctiveActions: temps.filter((r) => r.outcome === 'fail').length,
    otherDone: results.filter((r) => r.kind !== 'temp' && r.outcome === 'done').length,
    skipped: results.filter((r) => r.outcome === 'skipped').length,
    total: results.length,
  };
}

/** Next queue index after completing/skipping current; -1 when finished. */
export function nextGuidedIndex(index: number, total: number): number {
  return index + 1 < total ? index + 1 : -1;
}

export function guidedProgress(index: number, total: number): { label: string; pct: number } {
  if (total === 0) return { label: '0 of 0', pct: 100 };
  const current = Math.min(index + 1, total);
  return { label: `${current} of ${total}`, pct: Math.round((index / total) * 100) };
}
