import { load, save } from './storage';

/**
 * Unanswered Ask Kaio question log (this device only, no cloud).
 *
 * Questions the menu assistant could not match are logged locally so the
 * owner can see what customers keep asking for, fix the menu data, and mark
 * entries resolved. Repeat questions (same normalised text) bump a count
 * instead of creating duplicates; a resolved question that gets asked again
 * reopens. The log is capped so it can never grow without bound.
 */

export const UNANSWERED_KEY = 'kaio-ask-unanswered';
export const MAX_UNANSWERED_ENTRIES = 200;
const MAX_QUESTION_CHARS = 300;

export interface UnansweredQuestion {
  id: string;
  question: string;
  /** How many times this (normalised) question has been asked. */
  count: number;
  firstAskedAt: string;
  lastAskedAt: string;
  resolved: boolean;
  resolvedAt?: string;
}

export interface UnansweredCounts {
  total: number;
  open: number;
  resolved: number;
  /** Total asks across all entries (sum of counts). */
  totalAsks: number;
}

function normalise(question: string): string {
  return question.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?!.]+$/, '');
}

function sanitiseEntry(value: unknown, index: number): UnansweredQuestion | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const question =
    typeof raw.question === 'string' ? raw.question.trim().slice(0, MAX_QUESTION_CHARS) : '';
  if (!question) return null;
  const count =
    typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count >= 1
      ? Math.floor(raw.count)
      : 1;
  const now = new Date().toISOString();
  const entry: UnansweredQuestion = {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `unanswered-${index + 1}`,
    question,
    count,
    firstAskedAt:
      typeof raw.firstAskedAt === 'string' && raw.firstAskedAt ? raw.firstAskedAt : now,
    lastAskedAt:
      typeof raw.lastAskedAt === 'string' && raw.lastAskedAt ? raw.lastAskedAt : now,
    resolved: raw.resolved === true,
  };
  if (entry.resolved && typeof raw.resolvedAt === 'string' && raw.resolvedAt) {
    entry.resolvedAt = raw.resolvedAt;
  }
  return entry;
}

function sanitiseEntries(value: unknown): UnansweredQuestion[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: UnansweredQuestion[] = [];
  value.forEach((entry, i) => {
    const clean = sanitiseEntry(entry, i);
    if (!clean) return;
    const key = normalise(clean.question);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });
  return out;
}

/** Open first (most-asked, then most recent), then resolved. */
function sortEntries(entries: UnansweredQuestion[]): UnansweredQuestion[] {
  return [...entries].sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    if (b.count !== a.count) return b.count - a.count;
    return b.lastAskedAt.localeCompare(a.lastAskedAt);
  });
}

function persist(entries: UnansweredQuestion[]): UnansweredQuestion[] {
  let next = sortEntries(sanitiseEntries(entries));
  if (next.length > MAX_UNANSWERED_ENTRIES) {
    // Drop resolved entries first, then the least-asked/oldest open ones.
    const open = next.filter((e) => !e.resolved);
    const resolved = next.filter((e) => e.resolved);
    next = [...open, ...resolved].slice(0, MAX_UNANSWERED_ENTRIES);
    next = sortEntries(next);
  }
  save(UNANSWERED_KEY, next);
  return next;
}

export function loadUnanswered(): UnansweredQuestion[] {
  return sortEntries(sanitiseEntries(load<unknown>(UNANSWERED_KEY, [])));
}

/**
 * Log a question with no match. Returns the updated log. Blank/too-short
 * questions are ignored (returns the current log unchanged).
 */
export function logUnanswered(
  question: string,
  now: string = new Date().toISOString(),
): UnansweredQuestion[] {
  const clean = question.trim().slice(0, MAX_QUESTION_CHARS);
  if (clean.length < 3) return loadUnanswered();
  const entries = loadUnanswered();
  const key = normalise(clean);
  const existing = entries.find((e) => normalise(e.question) === key);
  if (existing) {
    existing.count += 1;
    existing.lastAskedAt = now;
    if (existing.resolved) {
      // Asked again after being resolved — it clearly is not sorted yet.
      existing.resolved = false;
      delete existing.resolvedAt;
    }
    return persist(entries);
  }
  const id =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `unanswered-${Date.now()}-${entries.length + 1}`;
  return persist([
    ...entries,
    {
      id,
      question: clean,
      count: 1,
      firstAskedAt: now,
      lastAskedAt: now,
      resolved: false,
    },
  ]);
}

export function markUnansweredResolved(
  id: string,
  resolved = true,
  now: string = new Date().toISOString(),
): UnansweredQuestion[] {
  const entries = loadUnanswered().map((entry) => {
    if (entry.id !== id) return entry;
    const next: UnansweredQuestion = { ...entry, resolved };
    if (resolved) next.resolvedAt = now;
    else delete next.resolvedAt;
    return next;
  });
  return persist(entries);
}

/** Remove resolved entries, keep open ones. */
export function clearResolvedUnanswered(): UnansweredQuestion[] {
  return persist(loadUnanswered().filter((e) => !e.resolved));
}

export function unansweredCounts(
  entries: UnansweredQuestion[] = loadUnanswered(),
): UnansweredCounts {
  return {
    total: entries.length,
    open: entries.filter((e) => !e.resolved).length,
    resolved: entries.filter((e) => e.resolved).length,
    totalAsks: entries.reduce((sum, e) => sum + e.count, 0),
  };
}
