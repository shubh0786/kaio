import { load, save } from './storage';
import {
  clearPinSession, getPinSession, listStaffPins, pinsEnabled,
  pinSessionMinutes, pinSessionSignOff,
  type PinSession, type SignOff,
} from './pinAuth';
import { toast } from './toast';

/**
 * Append-only local audit trail. Creates, edits, completions and deletions
 * add an entry (who / when / what changed) instead of silently overwriting
 * or removing history.
 */

export interface AuditEntry {
  id: string;
  at: string; // ISO
  who: string;
  signed: boolean;
  module: string; // 'temps' | 'corrective' | 'diary' | 'cleaning' | ...
  refId: string;
  action: 'create' | 'edit' | 'complete' | 'delete';
  detail: string;
}

const AUDIT_KEY = 'kaio-audit-trail-v1';
/** Hard cap on stored entries; the oldest are evicted past this (M14). */
export const MAX_AUDIT_ENTRIES = 2000;
/** Warn (with an export prompt) once the trail reaches this many entries. */
export const AUDIT_WARN_AT_ENTRIES = 1800;
const MAX_ENTRIES = MAX_AUDIT_ENTRIES;

export function listAuditTrail(refId?: string): AuditEntry[] {
  const all = load<AuditEntry[]>(AUDIT_KEY, []);
  // typeof check matters: a stray string entry has a truthy `.at`
  // (String.prototype.at) and would otherwise slip through.
  const entries = Array.isArray(all)
    ? all.filter((e) => e && typeof e === 'object' && typeof e.at === 'string')
    : [];
  return refId ? entries.filter((e) => e.refId === refId) : entries;
}

export interface AuditFilter {
  module?: string; // 'all' or a module id
  action?: 'all' | AuditEntry['action'];
  signedOnly?: boolean;
  query?: string; // matches detail, who, module, refId
}

/** Newest first, filtered. Pure — used by the viewer and tests. */
export function filterAuditTrail(entries: AuditEntry[], filter: AuditFilter = {}): AuditEntry[] {
  const q = filter.query?.trim().toLowerCase();
  return [...entries]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((e) => {
      if (filter.module && filter.module !== 'all' && e.module !== filter.module) return false;
      if (filter.action && filter.action !== 'all' && e.action !== filter.action) return false;
      if (filter.signedOnly && !e.signed) return false;
      if (q) {
        const hay = `${e.detail} ${e.who} ${e.module} ${e.refId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export const AUDIT_MODULE_LABELS: Record<string, string> = {
  temps: 'Temperatures',
  corrective: 'Corrective actions',
  diary: 'Daily diary',
  cleaning: 'Cleaning & maintenance',
  'chomp-records': 'Chomp records',
  allergens: 'Allergens & menu',
  menu: 'Menu setup',
  calibration: 'Calibration',
  cooking: 'Cooking validation',
  cooling: 'Cooling records',
  suppliers: 'Suppliers & deliveries',
  complaints: 'Customer complaints',
  incidents: 'Incidents',
  reviews: 'Four-week reviews',
  training: 'Staff training',
  sickness: 'Sickness log',
  'chomp-admin': 'Chomp admin',
  certificates: 'Certificates',
  'closed-days': 'Closed days',
  backup: 'Backup & restore',
  'demo-reset': 'Demo & reset',
};

/** Known audit modules, in viewer-filter order (even before any entry exists). */
export const AUDIT_MODULES: string[] = Object.keys(AUDIT_MODULE_LABELS);

export function auditModuleLabel(module: string): string {
  return AUDIT_MODULE_LABELS[module] || module;
}

export interface AuditTrailStatus {
  count: number;
  max: number;
  /** At/over the warn threshold: oldest entries will soon be evicted. */
  nearLimit: boolean;
  full: boolean;
}

export function auditTrailStatus(): AuditTrailStatus {
  const count = listAuditTrail().length;
  return {
    count,
    max: MAX_ENTRIES,
    nearLimit: count >= AUDIT_WARN_AT_ENTRIES,
    full: count >= MAX_ENTRIES,
  };
}

export interface AppendAuditResult {
  entry: AuditEntry;
  /** False when the trail could not be written (e.g. storage full). */
  saved: boolean;
  /** Oldest entries evicted by this append to stay within the cap. */
  evicted: number;
  /** Entries stored after this append (unchanged count when not saved). */
  count: number;
  nearLimit: boolean;
}

// Warning throttle (M14): warn at each near-limit milestone once per app
// load, on the first eviction, then every 50 evictions after that — the
// warning must be seen, not spammed on every diary/grid toggle. A failed
// save warns at most once a minute for the same reason.
const warnedMilestones = new Set<number>();
let evictionsSinceWarn = 0;
let lastSaveFailureWarnAt = 0;

/** Reset the warning throttle (tests; a fresh app load starts clean). */
export function clearAuditWarningThrottle() {
  warnedMilestones.clear();
  evictionsSinceWarn = 0;
  lastSaveFailureWarnAt = 0;
}

function surfaceAuditWarnings(result: AppendAuditResult) {
  if (!result.saved) {
    const now = Date.now();
    if (now - lastSaveFailureWarnAt >= 60_000) {
      lastSaveFailureWarnAt = now;
      toast.error(
        'Audit history could not be saved on this device, so this change has no audit entry. ' +
        'Ask a manager to download a backup export and free up space, then check the record again.',
        { duration: 8000 },
      );
    }
    return;
  }
  if (result.evicted > 0) {
    evictionsSinceWarn += result.evicted;
    if (evictionsSinceWarn >= 50 || !warnedMilestones.has(MAX_ENTRIES)) {
      warnedMilestones.add(MAX_ENTRIES);
      evictionsSinceWarn = 0;
      toast.error(
        `Audit history is full (${MAX_ENTRIES} entries): the oldest ` +
        `${result.evicted === 1 ? 'entry was' : `${result.evicted} entries were`} removed to make room. ` +
        'Ask a manager to download a backup export to keep the full history.',
        { duration: 8000 },
      );
    }
    return;
  }
  // Near-limit milestones, each warned once per app load, before eviction
  // starts — so there is time to export rather than lose the oldest entries.
  for (const milestone of [AUDIT_WARN_AT_ENTRIES, 1900, 1980]) {
    if (result.count >= milestone && !warnedMilestones.has(milestone)) {
      warnedMilestones.add(milestone);
      toast.info(
        `Audit history is nearly full (${result.count} of ${MAX_ENTRIES} entries). ` +
        'Oldest entries will soon be removed — ask a manager to download a backup export to keep them.',
        { duration: 8000 },
      );
      break;
    }
  }
}

/**
 * Append an entry and report whether it actually persisted (M14). Save
 * failures, near-limit and eviction are surfaced to the user here, so
 * every caller — including the many fire-and-forget `appendAudit` call
 * sites — gets the warning without each screen re-implementing it.
 * Callers that must react (e.g. chiller grid) use the returned result.
 */
export function appendAuditChecked(
  signOff: SignOff,
  module: string,
  refId: string,
  action: AuditEntry['action'],
  detail: string,
): AppendAuditResult {
  const entry: AuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    who: signOff.staffName || 'Recorder',
    signed: signOff.signed,
    module,
    refId,
    action,
    detail,
  };
  const existing = listAuditTrail();
  const next = [entry, ...existing].slice(0, MAX_ENTRIES);
  const saved = save(AUDIT_KEY, next);
  const result: AppendAuditResult = {
    entry,
    saved,
    evicted: saved ? existing.length + 1 - next.length : 0,
    count: saved ? next.length : existing.length,
    nearLimit: (saved ? next.length : existing.length) >= AUDIT_WARN_AT_ENTRIES,
  };
  surfaceAuditWarnings(result);
  return result;
}

export function appendAudit(
  signOff: SignOff,
  module: string,
  refId: string,
  action: AuditEntry['action'],
  detail: string,
): AuditEntry {
  return appendAuditChecked(signOff, module, refId, action, detail).entry;
}

// ---- Sign-off revalidation for long-lived screens (M4) ----
//
// Lives here rather than pinAuth.ts for now: this module is the evidence
// trail whose stamps must not go stale, and both Guided checks and the
// staff lock bar share it. Ideally it moves into pinAuth.ts alongside
// getPinSession when that file is next touched.
//
// pinAuth's session expiry is sliding inactivity only (up to 240 min), so
// an actively-used session could sign as the morning person all day.
// The absolute cap below bounds total session life from `startedAt`
// regardless of activity; past it the session is cleared and the next
// record asks for a PIN again.

/** Absolute PIN-session lifetime cap from entry, activity or not. */
export const PIN_SESSION_ABSOLUTE_CAP_MS = 4 * 60 * 60_000;
/**
 * "Ask every time" (no session stored): a just-entered PIN stamp may sign
 * the next save only, and only while this fresh. Callers track
 * consumption; this bounds sitting on a screen after entering the PIN.
 */
export const FRESH_PIN_STAMP_MAX_AGE_MS = 15 * 60_000;

/**
 * The live PIN session if it is also within the absolute cap, else null.
 * An over-cap (or future-dated) session is cleared so it cannot come back.
 * Peek only — does not slide the inactivity window.
 */
export function livePinSessionWithinCap(now: number = Date.now()): PinSession | null {
  const session = getPinSession(now);
  if (!session) return null;
  if (session.startedAt > now || now - session.startedAt > PIN_SESSION_ABSOLUTE_CAP_MS) {
    clearPinSession();
    return null;
  }
  return session;
}

export type SignOffRevalidation =
  | { ok: true; signOff: SignOff; via: 'session' | 'fresh-stamp' | 'unsigned' }
  | { ok: false; reason: 'pin-required' };

/**
 * Revalidate a captured sign-off before each save/restart (M4): expiry,
 * lock, PIN removal/change, staff deletion and the absolute cap all force
 * a fresh PIN instead of stamping the stale identity. A live session
 * always wins over the captured stamp (someone may have switched user),
 * and its stamp is fresh (`signedAt` = now), never the original entry.
 *
 * `allowFreshStamp` is for "ask every time" mode: pass false once the
 * just-entered stamp has signed a record, so the next one asks again.
 */
export function revalidateSignOff(
  current: SignOff | null,
  recorder: string,
  opts: { allowFreshStamp?: boolean; now?: number } = {},
): SignOffRevalidation {
  const now = opts.now ?? Date.now();
  if (!pinsEnabled()) {
    return {
      ok: true,
      via: 'unsigned',
      signOff: { staffName: recorder, signed: false, signedAt: new Date(now).toISOString() },
    };
  }
  const session = livePinSessionWithinCap(now);
  if (session) {
    const fresh = pinSessionSignOff(now);
    if (fresh) return { ok: true, via: 'session', signOff: fresh };
    return { ok: false, reason: 'pin-required' };
  }
  // No live session. With a session window configured that means expired,
  // locked or PIN-removed — never fall back to the captured stamp.
  if (pinSessionMinutes() > 0) return { ok: false, reason: 'pin-required' };
  // "Ask every time": only an unconsumed, still-fresh PIN stamp whose PIN
  // still exists may sign.
  if (current?.signed && opts.allowFreshStamp !== false) {
    const signedAt = Date.parse(current.signedAt);
    const freshEnough =
      Number.isFinite(signedAt) && signedAt <= now && now - signedAt <= FRESH_PIN_STAMP_MAX_AGE_MS;
    const pinStillExists = listStaffPins().some((p) => p.staffName === current.staffName);
    if (freshEnough && pinStillExists) {
      return { ok: true, via: 'fresh-stamp', signOff: current };
    }
  }
  return { ok: false, reason: 'pin-required' };
}
