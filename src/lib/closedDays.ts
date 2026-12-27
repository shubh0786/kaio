import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { appendAudit } from './auditTrail';
import { pinSessionSignOff, unsignedSignOff } from './pinAuth';

/**
 * Closed days (holidays, shutdowns). Closed days are excluded from
 * overdue/missed calculations, the compliance gauge, missing-day lists and
 * the verifier score, so a Christmas closure never reads as failure.
 * Stored as inclusive date ranges; older data without this key is unaffected.
 *
 * Evidence rules (security re-audit 2026-12-27, M13): every add, reopen
 * and delete is written to the audit trail unconditionally — PIN-signed
 * when a PIN session is live, unsigned (named recorder) otherwise — so a
 * retroactive closure can never silently erase missed checks. Each range
 * carries `declaredAt` (when the closure was declared, additive/optional:
 * ranges recorded before this field existed simply have none), and
 * declaring a range that starts in the past requires a reason.
 */

export interface ClosedRange {
  id: string;
  from: string; // yyyy-MM-dd inclusive
  to: string; // yyyy-MM-dd inclusive
  note?: string;
  /** ISO timestamp of when this closure was declared (M13). Optional:
   *  ranges stored before 2026-12-27 have no declared-at. */
  declaredAt?: string;
}

export interface ClosedDayOptions {
  /** Recorder name for the unsigned audit stamp when no PIN session is live. */
  who?: string;
  /** Override "today" (yyyy-MM-dd) — tests. */
  today?: string;
  /** Override the declared-at stamp (ISO) — tests. */
  declaredAt?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date in yyyy-MM-dd form. */
export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Crash-subset sanitizer (M15): keep only ranges with real yyyy-MM-dd
 * from/to, string id/note/declaredAt. Unknown extra fields are preserved
 * (additive data survives), invalid note/declaredAt are dropped, and a
 * missing/non-string id gets a deterministic legacy id so the range stays
 * removable. Non-array input yields [].
 */
export function sanitizeClosedRanges(value: unknown): ClosedRange[] {
  if (!Array.isArray(value)) return [];
  const out: ClosedRange[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    if (!isValidDateStr(r.from) || !isValidDateStr(r.to)) continue;
    const range: ClosedRange = {
      ...(r as unknown as ClosedRange),
      id: typeof r.id === 'string' && r.id ? r.id : `closed-legacy-${r.from}-${r.to}`,
      from: r.from,
      to: r.to,
    };
    if (typeof r.note === 'string' && r.note.trim()) range.note = r.note;
    else delete range.note;
    if (typeof r.declaredAt === 'string' && !Number.isNaN(Date.parse(r.declaredAt))) {
      range.declaredAt = r.declaredAt;
    } else {
      delete range.declaredAt;
    }
    out.push(normalizeRange(range));
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

export function loadClosedRanges(): ClosedRange[] {
  return sanitizeClosedRanges(load<unknown>(STORAGE_KEYS.closedDays, []));
}

export function saveClosedRanges(ranges: ClosedRange[]): void {
  save(STORAGE_KEYS.closedDays, sanitizeClosedRanges(ranges));
}

/** Ensure from <= to (tolerates reversed input). */
export function normalizeRange(r: ClosedRange): ClosedRange {
  return r.from <= r.to ? r : { ...r, from: r.to, to: r.from };
}

export function isClosedDay(date: string, ranges: ClosedRange[]): boolean {
  return ranges.some((r) => date >= r.from && date <= r.to);
}

/** Unconditional audit stamp: PIN session if live, else unsigned recorder. */
function auditClosedDay(
  opts: ClosedDayOptions,
  refId: string,
  action: 'create' | 'edit' | 'delete',
  detail: string,
): void {
  const signOff = pinSessionSignOff() ?? unsignedSignOff(opts.who?.trim() || 'Recorder');
  appendAudit(signOff, 'closed-days', refId, action, detail);
}

const rangeLabel = (r: { from: string; to: string }) =>
  r.from === r.to ? r.from : `${r.from} – ${r.to}`;

/**
 * Add a range (merging overlaps/adjacency), persist, audit, return the new
 * list. A range starting before today is a retroactive declaration and
 * requires a non-empty reason (note); without one this throws and nothing
 * is saved. The declaration time is stamped as `declaredAt`.
 */
export function addClosedRange(
  from: string,
  to: string,
  note?: string,
  opts: ClosedDayOptions = {},
): ClosedRange[] {
  if (!isValidDateStr(from) || !isValidDateStr(to)) {
    throw new Error('Closed days need valid from/to dates.');
  }
  const today = opts.today ?? localToday();
  const start = from <= to ? from : to;
  const reason = note?.trim() || undefined;
  if (start < today && !reason) {
    throw new Error('A reason is required when marking past days as closed.');
  }
  const declaredAt = opts.declaredAt ?? new Date().toISOString();
  const added: ClosedRange = {
    id: `closed-${Date.now()}`,
    from,
    to,
    note: reason,
    declaredAt,
  };
  const next = mergeRanges([...loadClosedRanges(), added]);
  saveClosedRanges(next);
  auditClosedDay(
    opts,
    added.id,
    'create',
    `Closed period declared: ${rangeLabel(normalizeRange(added))}` +
      `${reason ? ` (${reason})` : ''}` +
      `${start < today ? ' — past dates, declared retrospectively' : ''}` +
      ` · declared ${declaredAt.slice(0, 10)}`,
  );
  return next;
}

export function removeClosedRange(id: string, opts: ClosedDayOptions = {}): ClosedRange[] {
  const current = loadClosedRanges();
  const removed = current.find((r) => r.id === id);
  const next = current.filter((r) => r.id !== id);
  saveClosedRanges(next);
  if (removed) {
    auditClosedDay(
      opts,
      removed.id,
      'delete',
      `Closed period deleted: ${rangeLabel(removed)}${removed.note ? ` (${removed.note})` : ''}` +
        `${removed.declaredAt ? ` · originally declared ${removed.declaredAt.slice(0, 10)}` : ''}`,
    );
  }
  return next;
}

/**
 * Reopen a single date (undo "closed today") — splits a range around the
 * date rather than deleting the whole holiday. Audited when the date was
 * actually closed.
 */
export function reopenDate(date: string, opts: ClosedDayOptions = {}): ClosedRange[] {
  const current = loadClosedRanges();
  const wasClosed = isClosedDay(date, current);
  const next: ClosedRange[] = [];
  for (const r of current) {
    if (date < r.from || date > r.to) {
      next.push(r);
      continue;
    }
    if (r.from < date) next.push({ ...r, to: shiftDate(date, -1) });
    if (r.to > date) next.push({ ...r, id: `${r.id}-b`, from: shiftDate(date, 1) });
  }
  saveClosedRanges(next);
  if (wasClosed) {
    auditClosedDay(opts, `closed-${date}`, 'edit', `Closed day reopened: ${date} (venue open)`);
  }
  return next;
}

/**
 * Merge overlapping or directly adjacent ranges, keeping the first note.
 * The merged range keeps the LATEST declaredAt of its parts: if a closure
 * was extended retrospectively, the verifier sees the most recent
 * declaration that produced the range, not the earliest.
 */
export function mergeRanges(ranges: ClosedRange[]): ClosedRange[] {
  const sorted = ranges.map(normalizeRange).sort((a, b) => a.from.localeCompare(b.from));
  const merged: ClosedRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.from <= shiftDate(last.to, 1)) {
      if (r.to > last.to) last.to = r.to;
      if (!last.note && r.note) last.note = r.note;
      if (r.declaredAt && (!last.declaredAt || r.declaredAt > last.declaredAt)) {
        last.declaredAt = r.declaredAt;
      }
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
