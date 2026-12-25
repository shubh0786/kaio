import type { Unit, TemperatureRecord } from '../temp-log/types';

/**
 * Guided one-by-one checks queue (pure, unit-testable).
 *
 * Staff should not navigate manually: the queue is every due item in a
 * sensible order — temperature units first (fridge by fridge), then daily
 * diary checks one at a time, then cleaning, then an overdue 4-week review
 * prompt. Tapping a temperature saves immediately and auto-advances.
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

export type GuidedItem =
  | { kind: 'temp'; id: string; unit: Unit; alreadyLogged: string | null }
  | { kind: 'diary'; id: string; phase: 'opening' | 'closing'; index: number; label: string }
  | { kind: 'cleaning'; id: string }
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
  hour: number; // local hour, decides opening vs closing diary checks
  closed: boolean;
  recheck: boolean; // include units already logged today
  /** From the setup-generated task configuration; default true (legacy). */
  includeDiary?: boolean;
  includeCleaning?: boolean;
}

export interface GuidedQueue {
  items: GuidedItem[];
  /** Units already logged today (excluded unless recheck). */
  doneUnits: { unit: Unit; temperature: string }[];
}

export function buildGuidedQueue(input: GuidedQueueInput): GuidedQueue {
  const doneUnits: GuidedQueue['doneUnits'] = [];
  if (input.closed) return { items: [], doneUnits };

  const items: GuidedItem[] = [];

  // 1. Temperatures, fridge by fridge, in setup order.
  for (const unit of input.units) {
    const rec = input.records.find((r) => r.unitId === unit.id && r.date === input.date && r.temperature);
    if (rec && !input.recheck) {
      doneUnits.push({ unit, temperature: rec.temperature });
    } else {
      items.push({ kind: 'temp', id: `temp-${unit.id}`, unit, alreadyLogged: rec ? rec.temperature : null });
    }
  }

  // 2. Diary checks one by one — opening in the day, closing from 3pm
  //    once opening is done (or if opening was never started, still opening).
  const opening = OPENING_LABELS.map((_, i) => input.diary?.openingChecks?.[i] ?? false);
  const closing = CLOSING_LABELS.map((_, i) => input.diary?.closingChecks?.[i] ?? false);
  const openingDone = opening.every(Boolean);
  if (input.includeDiary === false) {
    // Diary not in the generated configuration: skip it entirely.
  } else if (!openingDone) {
    opening.forEach((done, i) => {
      if (!done) items.push({ kind: 'diary', id: `diary-opening-${i}`, phase: 'opening', index: i, label: OPENING_LABELS[i] });
    });
  } else if (input.hour >= 15) {
    closing.forEach((done, i) => {
      if (!done) items.push({ kind: 'diary', id: `diary-closing-${i}`, phase: 'closing', index: i, label: CLOSING_LABELS[i] });
    });
  }

  // 3. Cleaning.
  if (input.includeCleaning !== false && input.cleaningToday === 0) items.push({ kind: 'cleaning', id: 'cleaning' });

  // 4. Overdue 4-week review prompt (open or skip — never auto-complete).
  if (input.reviewDaysOverdue !== undefined && input.reviewDaysOverdue > 28) {
    items.push({ kind: 'review', id: 'review', daysOverdue: input.reviewDaysOverdue });
  }

  return { items, doneUnits };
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
