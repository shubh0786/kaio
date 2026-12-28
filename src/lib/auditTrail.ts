import { load, save } from './storage';
import {
  clearPinSession, getPinSession, listStaffPins, pinsEnabled,
  pinSessionMinutes, pinSessionSignOff,
  type PinSession, type SignOff,
} from './pinAuth';
import { toast } from './toast';
import { sha256Hex } from './sha256';

/**
 * Append-only local audit trail. Creates, edits, completions and deletions
 * add an entry (who / when / what changed) instead of silently overwriting
 * or removing history.
 *
 * Tamper-evidence (Phase 0): every new entry carries a monotonic `seq`,
 * the previous entry's `hash` as `prevHash`, and its own SHA-256 `hash`
 * over all its fields (sync pure-TS SHA-256 — see sha256.ts — because the
 * append path is synchronous). Editing, deleting or reordering a chained
 * entry breaks verification (`verifyAuditTrail`). This is tamper-EVIDENT,
 * not tamper-proof: someone with the unlocked device could rewrite the
 * whole chain from genesis, which is why the head hash / checkpoint are
 * also printed in the verifier pack and carried in backups — an external
 * copy of the head is the anchor a rewrite cannot match.
 *
 * Legacy entries (written before chaining, no seq/hash) are kept as-is.
 * The first chained entry anchors them: its prevHash is
 * `legacy:<sha256 of the legacy entries>:<count>`, so later edits to the
 * legacy segment are detectable while it is fully retained. A checkpoint
 * record (kind:'checkpoint', stored at the tail of the same array, never
 * shown as an entry) is the genesis marker and, as the 2,000-entry cap
 * evicts oldest entries, records how far eviction has reached
 * (seq + hash of the newest evicted entry, legacy eviction counts) so
 * verification of the retained segment still works after eviction.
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
  /** Monotonic chain sequence (1-based). Absent on legacy entries. */
  seq?: number;
  /** Hash of the previous chained entry, or a genesis/legacy marker. */
  prevHash?: string;
  /** SHA-256 over this entry's fields including seq + prevHash. */
  hash?: string;
  /** 'checkpoint' records are chain metadata, not audit entries. */
  kind?: 'checkpoint';
  /** Checkpoint only: total entries evicted by the cap so far. */
  evictedCount?: number;
  /** Checkpoint only: legacy entries present when the chain started. */
  legacyCount?: number;
  /** Checkpoint only: digest of those legacy entries at chain start. */
  legacyHash?: string;
  /** Checkpoint only: legacy entries evicted by the cap so far. */
  legacyEvicted?: number;
  /** Checkpoint only: digest of the checkpoint's own fields. */
  checkpointHash?: string;
}

const AUDIT_KEY = 'kaio-audit-trail-v1';
/** Hard cap on stored entries; the oldest are evicted past this (M14). */
export const MAX_AUDIT_ENTRIES = 2000;
/** Warn (with an export prompt) once the trail reaches this many entries. */
export const AUDIT_WARN_AT_ENTRIES = 1800;
const MAX_ENTRIES = MAX_AUDIT_ENTRIES;

/** prevHash of the first chained entry when there is no legacy segment. */
export const AUDIT_GENESIS_PREV_HASH = `genesis:${'0'.repeat(64)}`;

const isChained = (e: AuditEntry): boolean =>
  typeof e.seq === 'number' && Number.isInteger(e.seq) && e.seq >= 1 &&
  typeof e.prevHash === 'string' && !!e.prevHash &&
  typeof e.hash === 'string' && /^[0-9a-f]{64}$/.test(e.hash);

const isCheckpoint = (e: AuditEntry): boolean => e.kind === 'checkpoint';

/** Canonical tuple hashed for an entry. Field order is part of the format. */
function entryHashInput(e: AuditEntry): string {
  return JSON.stringify([
    'kaio-audit-v1', e.seq, e.prevHash, e.id, e.at, e.who, e.signed,
    e.module, e.refId, e.action, e.detail,
  ]);
}

export function computeAuditEntryHash(e: AuditEntry): string {
  return sha256Hex(entryHashInput(e));
}

/** Digest of the legacy (pre-chain) segment, in stored (newest-first) order. */
export function legacyAuditDigest(legacy: AuditEntry[]): string {
  return sha256Hex(JSON.stringify([
    'kaio-audit-legacy-v1',
    legacy.map((e) => [e.id, e.at, e.who, e.signed, e.module, e.refId, e.action, e.detail]),
  ]));
}

function checkpointDigest(cp: AuditEntry): string {
  return sha256Hex(JSON.stringify([
    'kaio-audit-checkpoint-v1', cp.seq ?? 0, cp.hash ?? '', cp.evictedCount ?? 0,
    cp.legacyCount ?? 0, cp.legacyHash ?? '', cp.legacyEvicted ?? 0,
  ]));
}

function sealCheckpoint(cp: AuditEntry): AuditEntry {
  return { ...cp, checkpointHash: checkpointDigest(cp) };
}

interface RawAuditTrail {
  /** Visible entries, newest first (checkpoint excluded). */
  entries: AuditEntry[];
  checkpoint: AuditEntry | null;
  /** More than one checkpoint record was stored (tamper/corruption). */
  duplicateCheckpoints: boolean;
}

function parseRawAuditTrail(all: unknown): RawAuditTrail {
  const records = Array.isArray(all)
    ? all.filter(
        (e): e is AuditEntry =>
          !!e && typeof e === 'object' && typeof (e as AuditEntry).at === 'string',
      )
    : [];
  const checkpoints = records.filter(isCheckpoint);
  return {
    entries: records.filter((e) => !isCheckpoint(e)),
    // The checkpoint lives at the tail; if duplicates appear the last one
    // is the anchor position, and verification flags the duplication.
    checkpoint: checkpoints.length ? checkpoints[checkpoints.length - 1] : null,
    duplicateCheckpoints: checkpoints.length > 1,
  };
}

function loadRawAuditTrail(): RawAuditTrail {
  return parseRawAuditTrail(load<unknown>(AUDIT_KEY, []));
}

export function listAuditTrail(refId?: string): AuditEntry[] {
  const { entries } = loadRawAuditTrail();
  return refId ? entries.filter((e) => e.refId === refId) : entries;
}

/** The stored chain checkpoint/genesis marker, or null before chaining. */
export function auditChainCheckpoint(): AuditEntry | null {
  return loadRawAuditTrail().checkpoint;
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
    .filter((e) => !isCheckpoint(e))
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
  'chomp-records': 'Kaio records',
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
  'chomp-admin': 'Kaio admin',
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

/* ------------------------------------------------------------------ */
/* Chain verification                                                  */
/* ------------------------------------------------------------------ */

export type AuditChainStatus =
  | 'empty'
  | 'legacy-only'
  | 'valid'
  | 'valid-with-legacy'
  | 'broken';

export interface AuditChainVerification {
  status: AuditChainStatus;
  /** True only when every retained chained entry verifies in sequence. */
  ok: boolean;
  chainedEntries: number;
  legacyEntries: number;
  /** Newest chained seq/hash (null before chaining) — the external anchor. */
  headSeq: number | null;
  headHash: string | null;
  /** Checkpoint anchor: eviction has reached this seq/hash. */
  checkpointSeq: number | null;
  checkpointHash: string | null;
  evictedCount: number;
  issues: string[];
}

/**
 * Verify a trail (newest-first entries + optional checkpoint). Pure.
 * Detects edited fields, deleted/reordered chained entries, sequence
 * gaps beyond the checkpoint, and edits to a fully-retained legacy
 * segment. A legacy-only trail is reported as such, never as verified.
 */
export function verifyAuditEntries(
  entries: AuditEntry[],
  checkpoint: AuditEntry | null = null,
  duplicateCheckpoints = false,
): AuditChainVerification {
  const visible = entries.filter((e) => !isCheckpoint(e));
  const chained = visible.filter(isChained);
  const legacy = visible.filter((e) => !isChained(e));
  const issues: string[] = [];
  if (duplicateCheckpoints) issues.push('More than one chain checkpoint record is stored.');
  if (checkpoint && checkpoint.checkpointHash !== checkpointDigest(checkpoint)) {
    issues.push('The chain checkpoint record does not match its own digest.');
  }

  const head = chained.length
    ? chained.reduce((a, b) => ((b.seq ?? 0) > (a.seq ?? 0) ? b : a))
    : null;
  const base: AuditChainVerification = {
    status: 'empty',
    ok: false,
    chainedEntries: chained.length,
    legacyEntries: legacy.length,
    headSeq: head?.seq ?? null,
    headHash: head?.hash ?? null,
    checkpointSeq: checkpoint?.seq ?? null,
    checkpointHash: checkpoint?.hash ?? null,
    evictedCount: checkpoint?.evictedCount ?? 0,
    issues,
  };

  if (visible.length === 0) {
    return { ...base, status: issues.length ? 'broken' : 'empty', ok: issues.length === 0 };
  }
  if (chained.length === 0) {
    return { ...base, status: issues.length ? 'broken' : 'legacy-only' };
  }

  // Stored order must be newest-first: chained seqs strictly descending,
  // and no legacy entry newer than a chained one (legacy predates chaining).
  let seenLegacy = false;
  let lastSeq = Number.POSITIVE_INFINITY;
  for (const e of visible) {
    if (isChained(e)) {
      if (seenLegacy) issues.push('A chained entry is stored older than a legacy entry.');
      if ((e.seq ?? 0) >= lastSeq) issues.push(`Entry sequence ${e.seq} is duplicated or out of order.`);
      lastSeq = e.seq ?? 0;
    } else {
      seenLegacy = true;
    }
  }

  const bySeq = [...chained].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  for (const e of bySeq) {
    if (computeAuditEntryHash(e) !== e.hash) {
      issues.push(`Entry #${e.seq} (${e.detail.slice(0, 60)}) does not match its hash — it was changed after it was recorded.`);
    }
  }
  for (let i = 1; i < bySeq.length; i++) {
    const prev = bySeq[i - 1];
    const cur = bySeq[i];
    if ((cur.seq ?? 0) !== (prev.seq ?? 0) + 1) {
      issues.push(`Sequence gap between #${prev.seq} and #${cur.seq} — entries are missing.`);
    } else if (cur.prevHash !== prev.hash) {
      issues.push(`Entry #${cur.seq} does not link to entry #${prev.seq}.`);
    }
  }

  // Anchor: the oldest retained chained entry must link to the checkpoint
  // (post-eviction) or be seq 1 on a genesis/legacy marker.
  const first = bySeq[0];
  if (checkpoint) {
    const cpSeq = checkpoint.seq ?? 0;
    if ((first.seq ?? 0) !== cpSeq + 1) {
      issues.push(
        `Oldest retained entry is #${first.seq} but the checkpoint anchors #${cpSeq} — entries between them are missing.`,
      );
    } else if (first.prevHash !== checkpoint.hash) {
      issues.push('Oldest retained entry does not link to the chain checkpoint.');
    }
  } else if (first.seq !== 1) {
    issues.push(`Oldest retained entry is #${first.seq} with no checkpoint anchor — earlier entries are missing.`);
  } else if (
    first.prevHash !== AUDIT_GENESIS_PREV_HASH &&
    !/^legacy:[0-9a-f]{64}:\d+$/.test(first.prevHash ?? '')
  ) {
    issues.push('First chained entry has an unrecognised genesis marker.');
  }

  // Legacy segment integrity (fully retained segment only; once eviction
  // has eaten into it, the checkpoint counts are all that can be checked).
  const legacyAnchor = /^legacy:([0-9a-f]{64}):(\d+)$/.exec(first.prevHash ?? '');
  const expectedLegacyCount = checkpoint?.legacyCount ?? (legacyAnchor ? Number(legacyAnchor[2]) : 0);
  const expectedLegacyHash = checkpoint?.legacyHash ?? legacyAnchor?.[1] ?? '';
  const legacyEvicted = checkpoint?.legacyEvicted ?? 0;
  if (expectedLegacyCount === 0 && legacy.length > 0) {
    issues.push('Legacy entries exist but the chain started with none — they were added after chaining began.');
  } else if (expectedLegacyCount > 0) {
    if (legacy.length + legacyEvicted !== expectedLegacyCount) {
      issues.push(
        `Legacy segment has ${legacy.length} retained + ${legacyEvicted} evicted entries, but the chain anchored ${expectedLegacyCount}.`,
      );
    } else if (legacyEvicted === 0 && expectedLegacyHash && legacyAuditDigest(legacy) !== expectedLegacyHash) {
      issues.push('A legacy (pre-chain) entry was changed after the chain anchored it.');
    }
  }

  const ok = issues.length === 0;
  return {
    ...base,
    ok,
    status: ok ? (legacy.length ? 'valid-with-legacy' : 'valid') : 'broken',
  };
}

/** Verify the trail currently stored on this device. */
export function verifyAuditTrail(): AuditChainVerification {
  const { entries, checkpoint, duplicateCheckpoints } = loadRawAuditTrail();
  return verifyAuditEntries(entries, checkpoint, duplicateCheckpoints);
}

export interface AuditTrailStatus {
  count: number;
  max: number;
  /** At/over the warn threshold: oldest entries will soon be evicted. */
  nearLimit: boolean;
  full: boolean;
  /** Chain head (newest seq/hash) without a full verification pass. */
  headSeq: number | null;
  headHash: string | null;
  evictedCount: number;
}

export function auditTrailStatus(): AuditTrailStatus {
  const { entries, checkpoint } = loadRawAuditTrail();
  const chained = entries.filter(isChained);
  const head = chained.length
    ? chained.reduce((a, b) => ((b.seq ?? 0) > (a.seq ?? 0) ? b : a))
    : null;
  return {
    count: entries.length,
    max: MAX_ENTRIES,
    nearLimit: entries.length >= AUDIT_WARN_AT_ENTRIES,
    full: entries.length >= MAX_ENTRIES,
    headSeq: head?.seq ?? null,
    headHash: head?.hash ?? null,
    evictedCount: checkpoint?.evictedCount ?? 0,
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
 * Chain `draft` onto an existing trail (pure). Returns the records to
 * store — visible entries newest-first, capped, with the checkpoint
 * record at the tail — plus the chained entry and eviction count.
 * Shared by appendAuditChecked and the backup-restore / demo-clear
 * writers, which must not prepend unchained entries.
 */
export function chainAuditEntry(
  existing: AuditEntry[],
  checkpoint: AuditEntry | null,
  draft: AuditEntry,
): { entry: AuditEntry; records: AuditEntry[]; evicted: number; count: number } {
  const visible = existing.filter((e) => !isCheckpoint(e));
  const chained = visible.filter(isChained);
  const legacy = visible.filter((e) => !isChained(e));
  const head = chained.length
    ? chained.reduce((a, b) => ((b.seq ?? 0) > (a.seq ?? 0) ? b : a))
    : null;

  let seq: number;
  let prevHash: string;
  if (head) {
    seq = (head.seq ?? 0) + 1;
    prevHash = head.hash as string;
  } else if (checkpoint && (checkpoint.seq ?? 0) > 0) {
    // Every chained entry was evicted; continue from the checkpoint anchor.
    seq = (checkpoint.seq ?? 0) + 1;
    prevHash = checkpoint.hash ?? AUDIT_GENESIS_PREV_HASH;
  } else {
    seq = 1;
    prevHash = legacy.length
      ? `legacy:${legacyAuditDigest(legacy)}:${legacy.length}`
      : AUDIT_GENESIS_PREV_HASH;
  }
  const entry: AuditEntry = { ...draft, seq, prevHash };
  entry.hash = computeAuditEntryHash(entry);

  // Genesis/checkpoint record: created with the first chained entry (or
  // rebuilt if it was lost), then advanced as eviction proceeds.
  const firstChained = chained.length
    ? chained.reduce((a, b) => ((b.seq ?? 0) < (a.seq ?? 0) ? b : a))
    : entry;
  const legacyAnchor = /^legacy:([0-9a-f]{64}):(\d+)$/.exec(firstChained.prevHash ?? '');
  const cp: AuditEntry = checkpoint
    ? { ...checkpoint }
    : {
        id: 'audit-checkpoint',
        at: entry.at,
        who: 'Kaio',
        signed: false,
        module: 'backup',
        refId: 'audit-chain-checkpoint',
        action: 'create',
        detail: 'Audit chain checkpoint (genesis / eviction anchor).',
        kind: 'checkpoint',
        seq: 0,
        hash: firstChained.prevHash ?? AUDIT_GENESIS_PREV_HASH,
        evictedCount: 0,
        legacyCount: legacyAnchor ? Number(legacyAnchor[2]) : legacy.length,
        legacyHash: legacyAnchor?.[1] ?? (legacy.length ? legacyAuditDigest(legacy) : ''),
        legacyEvicted: 0,
      };

  const combined = [entry, ...visible];
  const kept = combined.slice(0, MAX_ENTRIES);
  const evictedEntries = combined.slice(MAX_ENTRIES);
  for (const evictedEntry of evictedEntries) {
    cp.evictedCount = (cp.evictedCount ?? 0) + 1;
    if (isChained(evictedEntry)) {
      if ((evictedEntry.seq ?? 0) >= (cp.seq ?? 0)) {
        cp.seq = evictedEntry.seq;
        cp.hash = evictedEntry.hash;
      }
    } else {
      cp.legacyEvicted = (cp.legacyEvicted ?? 0) + 1;
    }
  }
  if (evictedEntries.length) cp.at = entry.at;

  return {
    entry,
    records: [...kept, sealCheckpoint(cp)],
    evicted: evictedEntries.length,
    count: kept.length,
  };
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
  const draft: AuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    who: signOff.staffName || 'Recorder',
    signed: signOff.signed,
    module,
    refId,
    action,
    detail,
  };
  const { entries: existing, checkpoint } = loadRawAuditTrail();
  const chainedResult = chainAuditEntry(existing, checkpoint, draft);
  const saved = save(AUDIT_KEY, chainedResult.records);
  const result: AppendAuditResult = {
    entry: chainedResult.entry,
    saved,
    evicted: saved ? chainedResult.evicted : 0,
    count: saved ? chainedResult.count : existing.length,
    nearLimit: (saved ? chainedResult.count : existing.length) >= AUDIT_WARN_AT_ENTRIES,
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
