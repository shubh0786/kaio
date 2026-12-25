import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Closed days (holidays, shutdowns). Closed days are excluded from
 * overdue/missed calculations, the compliance gauge, missing-day lists and
 * the verifier score, so a Christmas closure never reads as failure.
 * Stored as inclusive date ranges; older data without this key is unaffected.
 */

export interface ClosedRange {
  id: string;
  from: string; // yyyy-MM-dd inclusive
  to: string; // yyyy-MM-dd inclusive
  note?: string;
}

export function loadClosedRanges(): ClosedRange[] {
  const ranges = load<ClosedRange[]>(STORAGE_KEYS.closedDays, []);
  if (!Array.isArray(ranges)) return [];
  return ranges
    .filter((r) => r && r.from && r.to)
    .map((r) => normalizeRange(r))
    .sort((a, b) => a.from.localeCompare(b.from));
}

export function saveClosedRanges(ranges: ClosedRange[]): void {
  save(STORAGE_KEYS.closedDays, ranges);
}

/** Ensure from <= to (tolerates reversed input). */
export function normalizeRange(r: ClosedRange): ClosedRange {
  return r.from <= r.to ? r : { ...r, from: r.to, to: r.from };
}

export function isClosedDay(date: string, ranges: ClosedRange[]): boolean {
  return ranges.some((r) => date >= r.from && date <= r.to);
}

/** Add a range (merging overlaps/adjacency), persist, return the new list. */
export function addClosedRange(from: string, to: string, note?: string): ClosedRange[] {
  const next = mergeRanges([
    ...loadClosedRanges(),
    { id: `closed-${Date.now()}`, from, to, note: note?.trim() || undefined },
  ]);
  saveClosedRanges(next);
  return next;
}

export function removeClosedRange(id: string): ClosedRange[] {
  const next = loadClosedRanges().filter((r) => r.id !== id);
  saveClosedRanges(next);
  return next;
}

/**
 * Reopen a single date (undo "closed today") — splits a range around the
 * date rather than deleting the whole holiday.
 */
export function reopenDate(date: string): ClosedRange[] {
  const next: ClosedRange[] = [];
  for (const r of loadClosedRanges()) {
    if (date < r.from || date > r.to) {
      next.push(r);
      continue;
    }
    if (r.from < date) next.push({ ...r, to: shiftDate(date, -1) });
    if (r.to > date) next.push({ ...r, id: `${r.id}-b`, from: shiftDate(date, 1) });
  }
  saveClosedRanges(next);
  return next;
}

/** Merge overlapping or directly adjacent ranges, keeping the first note. */
export function mergeRanges(ranges: ClosedRange[]): ClosedRange[] {
  const sorted = ranges.map(normalizeRange).sort((a, b) => a.from.localeCompare(b.from));
  const merged: ClosedRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.from <= shiftDate(last.to, 1)) {
      if (r.to > last.to) last.to = r.to;
      if (!last.note && r.note) last.note = r.note;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Every date from `from` to `to` inclusive (yyyy-MM-dd). */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  let cur = from <= to ? from : to;
  const end = from <= to ? to : from;
  while (cur <= end) {
    dates.push(cur);
    cur = shiftDate(cur, 1);
    if (dates.length > 3660) break; // safety cap
  }
  return dates;
}

/** Dates in [from,to] that are NOT closed — the days checks were expected. */
export function openDatesBetween(from: string, to: string, ranges: ClosedRange[]): string[] {
  return datesBetween(from, to).filter((d) => !isClosedDay(d, ranges));
}

export function closedDatesBetween(from: string, to: string, ranges: ClosedRange[]): string[] {
  return datesBetween(from, to).filter((d) => isClosedDay(d, ranges));
}

