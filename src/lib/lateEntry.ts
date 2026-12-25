/**
 * Late-entry reasons.
 *
 * A record entered well after it was due — or backdated to an earlier day —
 * must carry a reason, so a verifier can see why the timestamp on the record
 * and the time it was actually entered differ. The entered-at timestamp is
 * immutable: it is stamped when the entry is made and never edited, only
 * explained.
 *
 * Everything here is pure (no storage, no clock reads) so callers pass the
 * timestamps in and tests can pin them exactly.
 */

export const DEFAULT_LATE_GRACE_MINUTES = 120;

export interface LateReasonPreset {
  value: string;
  label: string;
}

export const LATE_REASONS: readonly LateReasonPreset[] = [
  { value: 'busy-service', label: 'Busy service' },
  { value: 'forgot', label: 'Forgot' },
  { value: 'equipment-issue', label: 'Equipment issue' },
  { value: 'closed', label: 'Closed' },
  { value: 'other', label: 'Other' },
] as const;

export type LateReasonValue = (typeof LATE_REASONS)[number]['value'];

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface ParsedMoment {
  /** Epoch ms, or null for a date-only value (no time of day was given). */
  time: number | null;
  /** Local calendar day as yyyy-MM-dd, for earlier-day comparison. */
  day: string;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Parse an ISO date (`yyyy-MM-dd`) or datetime. Date-only values are read as
 * that calendar day in local time — never via `new Date(str)`, which would
 * treat them as UTC midnight and could shift the day.
 */
function parseMoment(iso: string | null | undefined): ParsedMoment | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;

  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const asLocal = new Date(Number(y), Number(m) - 1, Number(d));
    // Reject rollovers such as 2026-02-31.
    if (localDay(asLocal) !== trimmed) return null;
    return { time: null, day: trimmed };
  }

  const time = Date.parse(trimmed);
  if (Number.isNaN(time)) return null;
  return { time, day: localDay(new Date(time)) };
}

function normaliseGrace(graceMinutes: number): number {
  if (!Number.isFinite(graceMinutes)) return DEFAULT_LATE_GRACE_MINUTES;
  return Math.max(0, graceMinutes);
}

/**
 * Is this entry late?
 *
 * Late means either:
 *  - it is for an earlier local calendar day than the day it was entered
 *    (backdated), however small the gap, or
 *  - it was entered more than `graceMinutes` after it was due.
 *
 * `recordedForISO` is when the record was due / the day it belongs to and
 * may be a full ISO datetime or a date-only `yyyy-MM-dd`. A date-only value
 * has no due time, so only the earlier-day rule applies to it — a same-day
 * entry is never late just for being after midnight. `enteredAtISO` is the
 * immutable moment the entry was actually made.
 *
 * Unparseable input is not late: bad data must not block saving or demand a
 * reason. Entries made before they are due are not late either.
 */
export function isLateEntry(
  recordedForISO: string,
  enteredAtISO: string,
  graceMinutes: number = DEFAULT_LATE_GRACE_MINUTES,
): boolean {
  const recordedFor = parseMoment(recordedForISO);
  const enteredAt = parseMoment(enteredAtISO);
  if (!recordedFor || !enteredAt) return false;

  if (recordedFor.day < enteredAt.day) return true;

  if (recordedFor.time === null || enteredAt.time === null) return false;
  const lateByMs = enteredAt.time - recordedFor.time;
  return lateByMs > normaliseGrace(graceMinutes) * 60_000;
}

/** A late entry must carry a reason; an on-time entry must not be asked. */
export function lateReasonRequired(
  recordedForISO: string,
  enteredAtISO: string,
  graceMinutes: number = DEFAULT_LATE_GRACE_MINUTES,
): boolean {
  return isLateEntry(recordedForISO, enteredAtISO, graceMinutes);
}

/**
 * Compose the single stored reason string from a preset and optional free
 * text, e.g. `Busy service` or `Equipment issue — probe battery flat`.
 * Free text on its own (no preset picked) is kept as-is.
 */
export function composeLateReason(presetValue: string, detail: string): string {
  const preset = LATE_REASONS.find((r) => r.value === presetValue);
  // Detail is kept verbatim (not trimmed) so a controlled text input does
  // not eat the space while staff are still typing; validation and the
  // audit detail trim the finished string.
  if (!preset) return detail;
  return detail.trim() ? `${preset.label} — ${detail}` : preset.label;
}

/** Split a stored reason string back into its preset and free-text parts. */
export function parseLateReason(reason: string | null | undefined): {
  preset: string;
  detail: string;
} {
  const value = reason ?? '';
  if (!value.trim()) return { preset: '', detail: '' };
  for (const preset of LATE_REASONS) {
    if (value.trim() === preset.label) return { preset: preset.value, detail: '' };
    const prefix = `${preset.label} — `;
    if (value.startsWith(prefix)) {
      return { preset: preset.value, detail: value.slice(prefix.length) };
    }
  }
  return { preset: '', detail: value };
}

/**
 * Validate a late-entry reason. Returns an error message to show the user,
 * or null when the reason is acceptable. Only call this when
 * `lateReasonRequired(...)` is true.
 */
export function validateLateEntry(reason: string | null | undefined): string | null {
  const value = (reason ?? '').trim();
  if (!value) return 'Please give a reason for this late entry.';
  const { preset, detail } = parseLateReason(value);
  if (preset === 'other' && !detail.trim()) {
    return 'Please describe the reason for this late entry.';
  }
  if (!preset && value.length < 3) {
    return 'Please give a fuller reason for this late entry.';
  }
  return null;
}

/**
 * Human-readable display for an immutable entered-at timestamp, e.g.
 * `25 Dec 2026, 9:05 am`. Date-only values show the date alone rather than
 * inventing a midnight time. Unparseable input is returned as-is so nothing
 * is silently hidden.
 */
export function formatImmutableTimestamp(iso: string): string {
  const trimmed = (iso ?? '').trim();
  const parsed = parseMoment(trimmed);
  if (!parsed) return trimmed;
  if (parsed.time === null) {
    const [y, m, d] = parsed.day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-NZ', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  return new Date(parsed.time).toLocaleString('en-NZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Append the late-entry reason to an audit-trail detail string, e.g.
 * `Fridge 3.5°C — Late entry: Busy service`. With no reason the detail is
 * returned unchanged, so on-time entries audit exactly as before. Pass the
 * result as the `detail` argument of `appendAudit(...)`.
 */
export function withLateAuditDetail(
  detail: string,
  reason: string | null | undefined,
): string {
  const text = (reason ?? '').trim();
  const base = (detail ?? '').trim();
  if (!text) return base;
  const suffix = `Late entry: ${text}`;
  return base ? `${base} — ${suffix}` : suffix;
}
