/**
 * Opening days + food processes (B2) — pure helpers, no storage access.
 *
 * Two different "closed" concepts must compose, not compete:
 *  - weekly opening days (setup wizard / Settings): the venue never
 *    trades on e.g. Sundays;
 *  - closed-day ranges (closedDays.ts): one-off holidays/shutdowns.
 * A date is a trading day only when BOTH say open. todayTasks/overview
 * wiring is owned elsewhere; this module is the shared predicate they
 * (and Settings) should call so the surfaces cannot drift.
 *
 * Legacy semantics are preserved exactly: no opening-days config (empty
 * list) means "open every day", matching setupConfig.isOpeningDay, so
 * venues that never ran setup do not suddenly gain closed Sundays.
 *
 * Structurally typed on purpose: OpeningDay/FoodProcesses here are
 * identical in shape to setupConfig's OpeningDay/SetupProcesses, so
 * values pass between them without this module importing storage code.
 */

export type OpeningDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

/** Canonical Monday-first order for editors and stored lists. */
export const OPENING_DAYS: readonly OpeningDay[] = [
  'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
];

export interface FoodProcesses {
  cooks: boolean;
  cools: boolean;
  reheats: boolean;
  displays: boolean;
}

export const FOOD_PROCESS_OPTIONS: readonly {
  key: keyof FoodProcesses;
  label: string;
  detail: string;
}[] = [
  { key: 'cooks', label: 'Cooks food', detail: 'Cooking validation records are expected' },
  { key: 'cools', label: 'Cools cooked food', detail: 'Cooling records are expected' },
  { key: 'reheats', label: 'Reheats food', detail: 'Reheating validation records are expected' },
  { key: 'displays', label: 'Displays food for sale', detail: 'Allergen matrix is kept up to date' },
];

/** Wizard defaults, used only when nothing has ever been saved. */
export const DEFAULT_FOOD_PROCESSES: FoodProcesses = {
  cooks: true,
  cools: false,
  reheats: false,
  displays: true,
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in yyyy-MM-dd form (2026-02-30 is not). */
export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

/**
 * Parse a stored date/datetime for display, or null when it is not a
 * real date. Never substitutes today and never lets JS roll an
 * impossible date forward (new Date('2026-02-30') silently becomes
 * 2 March) — an invalid record date must surface as invalid (B5),
 * not as a plausible-looking wrong day in verifier evidence.
 * yyyy-MM-dd parses at local noon so formatting cannot shift the day
 * across timezones; ISO datetimes keep their instant.
 */
export function parseValidDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const v = value.trim();
  if (DATE_RE.test(v)) {
    if (!isValidDateStr(v)) return null;
    return new Date(`${v}T12:00:00`);
  }
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(v);
  if (!iso || !isValidDateStr(iso[1])) return null;
  if (Number(iso[2]) > 23 || Number(iso[3]) > 59 || Number(iso[4] ?? 0) > 59) return null;
  const d = new Date(v.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Display label for a possibly-invalid stored date; never throws. */
export function invalidDateLabel(value: unknown): string {
  return typeof value === 'string' && value.trim()
    ? `Invalid date (${value.trim()})`
    : 'Date not recorded';
}

/** Keep only real weekdays, de-duplicated, in Monday-first order. */
export function sanitizeOpeningDays(value: unknown): OpeningDay[] {
  if (!Array.isArray(value)) return [];
  const set = new Set(value);
  return OPENING_DAYS.filter((d) => set.has(d));
}

/**
 * Coerce stored/imported process answers. Only an explicit boolean
 * counts; a missing key falls back to `fallback` (wizard defaults by
 * default) rather than silently switching a process off.
 */
export function sanitizeFoodProcesses(
  value: unknown,
  fallback: FoodProcesses = DEFAULT_FOOD_PROCESSES,
): FoodProcesses {
  const raw = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  const pick = (key: keyof FoodProcesses): boolean =>
    typeof raw[key] === 'boolean' ? (raw[key] as boolean) : fallback[key];
  return {
    cooks: pick('cooks'),
    cools: pick('cools'),
    reheats: pick('reheats'),
    displays: pick('displays'),
  };
}

const WEEKDAY_BY_UTC_DAY: readonly OpeningDay[] = [
  'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',
];

/** Weekday of a yyyy-MM-dd date, or null when the date is not real. */
export function weekdayForDate(date: string): OpeningDay | null {
  if (!isValidDateStr(date)) return null;
  return WEEKDAY_BY_UTC_DAY[new Date(`${date}T12:00:00Z`).getUTCDay()];
}

/**
 * True when the venue trades on this weekday. Empty/invalid config =
 * legacy "always open"; an invalid date is never a trading day.
 */
export function isOpeningWeekday(
  date: string,
  openingDays: readonly OpeningDay[] | null | undefined,
): boolean {
  const weekday = weekdayForDate(date);
  if (!weekday) return false;
  const days = sanitizeOpeningDays(openingDays);
  return days.length === 0 || days.includes(weekday);
}

export interface ClosedRangeLike {
  from: string; // yyyy-MM-dd inclusive
  to: string; // yyyy-MM-dd inclusive
}

export interface TradingDayOptions {
  openingDays?: readonly OpeningDay[] | null;
  closedRanges?: readonly ClosedRangeLike[] | null;
}

/** True when `date` falls in any valid closed range (reversed tolerated). */
export function isInClosedRange(
  date: string,
  closedRanges: readonly ClosedRangeLike[] | null | undefined,
): boolean {
  if (!isValidDateStr(date) || !Array.isArray(closedRanges)) return false;
  return closedRanges.some((r) => {
    if (!r || !isValidDateStr(r.from) || !isValidDateStr(r.to)) return false;
    const [from, to] = r.from <= r.to ? [r.from, r.to] : [r.to, r.from];
    return date >= from && date <= to;
  });
}

/**
 * The one predicate: a trading day is an opening weekday that is not
 * inside a declared closed range. Invalid dates are not trading days.
 */
export function isTradingDay(date: string, options: TradingDayOptions = {}): boolean {
  return isOpeningWeekday(date, options.openingDays)
    && !isInClosedRange(date, options.closedRanges);
}

function shiftDateStr(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * First trading day on or after `date`, or null when `date` is invalid
 * or no trading day exists within `maxLookaheadDays` (e.g. every
 * weekday closed is impossible here — empty means always open — but a
 * year-long closed range can exhaust the window).
 */
export function nextTradingDayOnOrAfter(
  date: string,
  options: TradingDayOptions = {},
  maxLookaheadDays = 366,
): string | null {
  if (!isValidDateStr(date)) return null;
  for (let i = 0; i <= maxLookaheadDays; i += 1) {
    const candidate = shiftDateStr(date, i);
    if (isTradingDay(candidate, options)) return candidate;
  }
  return null;
}

/** Trading dates in [from, to] inclusive; [] for invalid/reversed input. */
export function tradingDatesBetween(
  from: string,
  to: string,
  options: TradingDayOptions = {},
): string[] {
  if (!isValidDateStr(from) || !isValidDateStr(to) || from > to) return [];
  const out: string[] = [];
  for (let cur = from; cur <= to; cur = shiftDateStr(cur, 1)) {
    if (isTradingDay(cur, options)) out.push(cur);
    if (out.length > 3660) break; // safety cap, mirrors closedDays
  }
  return out;
}
