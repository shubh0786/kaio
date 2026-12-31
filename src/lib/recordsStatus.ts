import { format } from 'date-fns';
import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { isTradingDay, sanitizeOpeningDays, type OpeningDay } from './openingDays';
import { loadClosedRanges } from './closedDays';
import { loadSetupConfig } from './setupConfig';
import { latestTempRecord } from '../temp-log/tempSecurity';
import {
  allergenState, complianceStatusFromBadge, cookingAttemptHoldSeconds,
  cookingAttemptQualifies as cookingAttemptQualifiesRule, cookingProvenStreak,
  cookingTierMet, coolingAttemptQualifies as coolingAttemptQualifiesRule,
  coolingCheckpointsComplete as coolingCheckpointsCompleteRule, coolingProvenStreak,
  isCookingProvenRule, isCoolingProvenRule,
  weeklyCookingStatus, weeklyCoolingStatus,
  type AllergenState, type ComplianceStatus,
} from './mpiRules';

export type { AllergenState, ComplianceStatus };

/**
 * Stored opening weekdays: the standalone key (Settings writes it even
 * for legacy venues with no setup config; saveSetupConfig mirrors it),
 * falling back to the setup config for older data. Empty = legacy
 * always-open (openingDays semantics).
 */
export function storedOpeningDays(): OpeningDay[] {
  const standalone = sanitizeOpeningDays(load<unknown>(STORAGE_KEYS.openingDays, []));
  if (standalone.length) return standalone;
  return sanitizeOpeningDays(loadSetupConfig()?.openingDays);
}

/**
 * The one stored-state trading-day predicate (B2): opening weekday AND
 * not in a declared closed range. todayTasks, TodayHome overview,
 * dashboard stats and record statuses all call this so a Sunday-closed
 * or shutdown day pauses everywhere, not just in one surface.
 */
export function isTradingToday(date: string): boolean {
  return isTradingDay(date, {
    openingDays: storedOpeningDays(),
    closedRanges: loadClosedRanges(),
  });
}

/** Mirrors nav's Tab union (kept local: nav pulls lucide/route, which
 *  would break jsx-free node:test compilation via verificationPack). */
export type RecordTab =
  | 'today' | 'records' | 'verify' | 'settings'
  | 'temps' | 'diary' | 'cleaning' | 'staff' | 'suppliers' | 'allergens'
  | 'complaints' | 'incidents' | 'review' | 'cooking' | 'cooling'
  | 'calibration' | 'kitchen' | 'proven' | 'daily-records' | 'admin' | 'ask' | 'menu' | 'ops';

/** Mirrors StatusBadge's BadgeStatus (kept local: no .tsx import here,
 *  so node:test compilation of verificationPack stays jsx-free). */
export type BadgeStatus =
  | 'completed' | 'due' | 'overdue' | 'failed'
  | 'needs_action' | 'missing' | 'draft' | 'exported';

/** Diary shape needed here (local mirror: no .tsx import, stays testable). */
export interface DiaryEntryLike { openingChecks?: boolean[]; closingChecks?: boolean[] }

export interface RecordStatus {
  lastUpdated?: string;
  status?: BadgeStatus;
  /** 0.5 one-status view of `status` (mpiRules): Not started /
   *  In progress / Needs action / Complete. */
  overall: ComplianceStatus;
}

/** Date within the last `days` days up to and including `today`. */
function withinDays(date: string | undefined, today: string, days: number): boolean {
  if (!date) return false;
  const t = new Date(`${date.slice(0, 10)}T12:00:00`).getTime();
  const end = new Date(`${today}T12:00:00`).getTime();
  return Number.isFinite(t) && t <= end && t >= end - (days - 1) * 86400000;
}

function latestDate(dates: (string | undefined)[]): string | undefined {
  const valid = dates.filter(Boolean) as string[];
  if (!valid.length) return undefined;
  return valid.sort().reverse()[0];
}


/* ------------------------------------------------------------------ */
/* K01/B3, K02, K05/B6/B1 qualification + status helpers.             */
/* Single source of truth: components, Today, dashboard and the       */
/* verification pack must never each invent their own "done/proven".  */
/* ------------------------------------------------------------------ */

/** Canonical DailyDiary shape: 3 opening + 5 closing checks. */
export const DIARY_OPENING_COUNT = 3;
export const DIARY_CLOSING_COUNT = 5;

/**
 * Diary is complete ONLY when every opening AND every closing check is
 * done. One tick, opening-only, or a truncated/crafted array is partial.
 */
export function diaryComplete(
  entry: { openingChecks?: unknown; closingChecks?: unknown } | null | undefined,
): boolean {
  if (!entry) return false;
  const opening = entry.openingChecks;
  const closing = entry.closingChecks;
  return (
    Array.isArray(opening) && opening.length >= DIARY_OPENING_COUNT && opening.every(Boolean) &&
    Array.isArray(closing) && closing.length >= DIARY_CLOSING_COUNT && closing.every(Boolean)
  );
}

/** Newest review date (periodEnd, else date), regardless of stored order. */
export function newestReviewDate(
  reviews: readonly { periodEnd?: unknown; date?: unknown }[] | null | undefined,
): string | undefined {
  let newest: string | undefined;
  for (const r of reviews ?? []) {
    const raw = typeof r?.periodEnd === 'string' && r.periodEnd ? r.periodEnd
      : typeof r?.date === 'string' && r.date ? r.date : '';
    const day = raw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    if (!newest || day > newest) newest = day;
  }
  return newest;
}

/** Whole days from the newest review to `today`; null when no review. */
export function daysSinceNewestReview(
  reviews: readonly { periodEnd?: unknown; date?: unknown }[] | null | undefined,
  today: string,
): number | null {
  const newest = newestReviewDate(reviews);
  if (!newest) return null;
  const ms = new Date(`${today.slice(0, 10)}T12:00:00`).getTime()
    - new Date(`${newest}T12:00:00`).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 86400000) : null;
}

/** 4-week review overdue is a property of the newest review only: 0 or 1. */
export function reviewsOverdueCount(
  reviews: readonly { periodEnd?: unknown; date?: unknown }[] | null | undefined,
  today: string,
): number {
  const days = daysSinceNewestReview(reviews, today);
  return days !== null && days > 28 ? 1 : 0;
}

/* --- MPI rules (S39-00006): all thresholds live in mpiRules.ts. --- */
/* The wrappers below keep the historical recordsStatus export names   */
/* for existing imports; they contain no thresholds of their own.     */

export interface CookingAttemptLike {
  finalTemp?: unknown;
  temperature?: unknown;
  holdKey?: unknown;
  timeMinutes?: unknown;
  isProvingRecord?: unknown;
}

export function cookingHoldSeconds(attempt: CookingAttemptLike): number | null {
  return cookingAttemptHoldSeconds(attempt);
}

/** Temp+hold meets an MPI tier (65°C/15min, 70°C/3min, 75°C/30s). */
export function cookingTempHoldQualifies(tempC: unknown, holdSeconds: number | null): boolean {
  return cookingTierMet(tempC, holdSeconds);
}

/**
 * A proving attempt counts only when it is a proving record (trials /
 * isProvingRecord === false are excluded) AND meets an MPI tier.
 */
export function cookingAttemptQualifies(attempt: CookingAttemptLike | null | undefined): boolean {
  return cookingAttemptQualifiesRule(attempt);
}

/**
 * Current CONSECUTIVE qualifying streak (capped at 3), not a lifetime
 * total: a failed, trial or incomplete attempt resets it to 0.
 */
export function cookingQualifyingCount(attempts: readonly CookingAttemptLike[] | null | undefined): number {
  return cookingProvenStreak(attempts);
}

export function isCookingProven(attempts: readonly CookingAttemptLike[] | null | undefined): boolean {
  return isCookingProvenRule(attempts);
}

export type WeeklyCheckStatus = 'pass' | 'fail' | 'incomplete';

/** Weekly cooking: incomplete (no temp or no hold) is never a Pass. */
export function weeklyCookingCheckStatus(
  check: CookingAttemptLike | null | undefined,
): WeeklyCheckStatus {
  return weeklyCookingStatus(check);
}

/* --- Cooling (60→21°C within 2h, then 21→5°C within 4 more hours) --- */

export interface CoolingAttemptLike {
  startTemp?: unknown; startTime?: unknown;
  midTemp?: unknown; midTime?: unknown;
  endTemp?: unknown; endTime?: unknown;
  isProvingRecord?: unknown;
}

export function coolingCheckpointsComplete(c: CoolingAttemptLike | null | undefined): boolean {
  return coolingCheckpointsCompleteRule(c);
}

/**
 * Qualifies only with all checkpoints recorded: starts at ≥60°C, reaches
 * ≤21°C within 2 hours, then ≤5°C within a further 4 hours. A start
 * below 60°C does not demonstrate the 60→21 leg; start-only is incomplete.
 */
export function coolingAttemptQualifies(attempt: CoolingAttemptLike | null | undefined): boolean {
  return coolingAttemptQualifiesRule(attempt);
}

/** Current CONSECUTIVE qualifying streak (capped at 3); any
 *  non-qualifying attempt — failure, trial, start-only — resets it. */
export function coolingQualifyingCount(attempts: readonly CoolingAttemptLike[] | null | undefined): number {
  return coolingProvenStreak(attempts);
}

export function isCoolingProven(attempts: readonly CoolingAttemptLike[] | null | undefined): boolean {
  return isCoolingProvenRule(attempts);
}

/**
 * Weekly cooling status is derived from checkpoints, never from a stored
 * manual `passed` flag: incomplete checkpoints are never a Pass.
 */
export function weeklyCoolingCheckStatus(
  check: CoolingAttemptLike | null | undefined,
): WeeklyCheckStatus {
  return weeklyCoolingStatus(check);
}

/* --- Allergens: not-assessed is not "none" (K02) --- */

/** Historical 3-value view; the 4-state source is mpiRules.allergenState. */
export type AllergenAssessment = 'has-allergens' | 'none-assessed' | 'not-assessed';

export interface AllergenLike {
  allergens?: unknown;
  mayContain?: unknown;
  allergensAssessed?: unknown;
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];

/**
 * Listed allergens/may-contain imply assessment. An empty list is "none"
 * ONLY with an explicit allergensAssessed === true; a name-only or legacy
 * record (flag absent) is not assessed and must never read "No allergens".
 * Use allergenState (mpiRules) where Contains vs May contain matters.
 */
export function allergenAssessment(item: AllergenLike | null | undefined): AllergenAssessment {
  switch (allergenState(item)) {
    case 'contains':
    case 'may-contain':
      return 'has-allergens';
    case 'reviewed-none':
      return 'none-assessed';
    case 'not-assessed':
      return 'not-assessed';
  }
}

export function allergenAssessmentLabel(item: AllergenLike | null | undefined): string {
  switch (allergenAssessment(item)) {
    case 'has-allergens': {
      const parts = [...stringList(item!.allergens),
        ...stringList(item!.mayContain).map((a) => `${a} (may contain)`)];
      return parts.join(', ');
    }
    case 'none-assessed': return 'None — assessed';
    case 'not-assessed': return 'Not assessed';
  }
}

function getRecordStatusInner(id: RecordTab, today: string): Omit<RecordStatus, 'overall'> {
  // Non-trading day (weekly opening days or declared closure): daily
  // checks are paused, not due. A check actually done still reads
  // completed; weekly/monthly cadences below are unaffected.
  const trading = isTradingToday(today);
  const dailyStatus = (done: boolean): BadgeStatus | undefined =>
    done ? 'completed' : trading ? 'due' : undefined;
  switch (id) {
    case 'temps': {
      const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
      const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
      const lastUpdated = latestDate(records.map((r) => r.date));
      if (!units.length) return { lastUpdated };
      const logged = units.filter((u) =>
        Boolean(latestTempRecord(records, u.id, today)?.temperature),
      ).length;
      return { lastUpdated, status: dailyStatus(logged === units.length) };
    }
    case 'diary': {
      const diary = load<Record<string, DiaryEntryLike>>(STORAGE_KEYS.diaryChecks, {});
      const dates = Object.keys(diary);
      const lastUpdated = latestDate(dates);
      return { lastUpdated, status: dailyStatus(diaryComplete(diary[today])) };
    }
    case 'cleaning': {
      const log = load<{ date: string }[]>(STORAGE_KEYS.cleaningLog, []);
      const lastUpdated = latestDate(log.map((c) => c.date));
      const todayCount = log.filter((c) => c.date === today).length;
      return { lastUpdated, status: dailyStatus(todayCount > 0) };
    }
    case 'cooking': {
      const checks = load<({ date: string } & CookingAttemptLike)[]>(STORAGE_KEYS.weeklyCookingChecks, []);
      const methods = load<{ attempts?: { date: string }[] }[]>(STORAGE_KEYS.cookingMethods, []);
      const lastUpdated = latestDate([
        ...checks.map((c) => c.date),
        ...methods.flatMap((m) => m.attempts?.map((a) => a.date) ?? []),
      ]);
      if (!methods.length) return { lastUpdated };
      // Weekly cadence: a PASSING check in the last 7 days; incomplete/
      // failing checks never complete it.
      const passed = checks.some((c) => weeklyCookingCheckStatus(c) === 'pass' && withinDays(c.date, today, 7));
      return { lastUpdated, status: passed ? 'completed' : 'due' };
    }
    case 'cooling': {
      const checks = load<({ date: string } & CoolingAttemptLike)[]>(STORAGE_KEYS.weeklyCoolingChecks, []);
      const methods = load<{ attempts?: { date: string }[] }[]>(STORAGE_KEYS.coolingMethods, []);
      const lastUpdated = latestDate([
        ...checks.map((c) => c.date),
        ...methods.flatMap((m) => m.attempts?.map((a) => a.date) ?? []),
      ]);
      if (!methods.length) return { lastUpdated };
      const passed = checks.some((c) => weeklyCoolingCheckStatus(c) === 'pass' && withinDays(c.date, today, 7));
      return { lastUpdated, status: passed ? 'completed' : 'due' };
    }
    case 'review': {
      const reviews = load<{ periodEnd?: string; date?: string }[]>(STORAGE_KEYS.reviews, []);
      const lastUpdated = newestReviewDate(reviews);
      if (!reviews.length || !lastUpdated) return { lastUpdated };
      const days = daysSinceNewestReview(reviews, today);
      return { lastUpdated, status: days !== null && days > 28 ? 'overdue' : 'completed' };
    }
    case 'suppliers': {
      const deliveries = load<{ date: string }[]>(STORAGE_KEYS.deliveries, []);
      const receiving = load<{ date: string }[]>('kaio-chomp-receiving-sending-v1', []);
      return { lastUpdated: latestDate([...deliveries, ...(Array.isArray(receiving) ? receiving : [])].map((d) => d.date)) };
    }
    case 'staff': {
      const training = load<{ date: string }[]>(STORAGE_KEYS.trainingRecords, []);
      return { lastUpdated: latestDate(training.map((t) => t.date)) };
    }
    case 'calibration': {
      const cal = load<{ date: string }[]>(STORAGE_KEYS.calibrations, []);
      return { lastUpdated: latestDate(cal.map((c) => c.date)) };
    }
    case 'complaints': {
      const list = load<{ createdAt?: string; date?: string }[]>(STORAGE_KEYS.complaints, []);
      return { lastUpdated: latestDate(list.map((c) => c.createdAt || c.date)) };
    }
    case 'incidents': {
      const list = load<{ date: string }[]>(STORAGE_KEYS.incidents, []);
      return { lastUpdated: latestDate(list.map((c) => c.date)) };
    }
    case 'allergens': {
      const items = load<{ lastUpdated?: string }[]>(STORAGE_KEYS.outsourcedProducts, []);
      return { lastUpdated: latestDate(items.map((i) => i.lastUpdated)) };
    }
    default:
      return {};
  }
}

/** Record status plus the 0.5 one-status view (`overall`). */
export function getRecordStatus(
  id: RecordTab,
  today = format(new Date(), 'yyyy-MM-dd'),
): RecordStatus {
  const inner = getRecordStatusInner(id, today);
  return { ...inner, overall: complianceStatusFromBadge(inner.status) };
}
