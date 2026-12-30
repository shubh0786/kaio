import { load, save, loadStr, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Optional local PIN sign-off.
 *
 * PINs are stored only as a salted PBKDF2-HMAC-SHA256 hash (~600k
 * iterations, versioned format — see createPinHash) — never in plaintext.
 * Legacy single-round SHA-256 hashes still verify once and are rehashed
 * to PBKDF2 on successful entry. This is a local deterrent / attribution aid on a shared kitchen
 * device, NOT server authentication: anyone with device access could clear
 * localStorage. Records stamped `signed: true` mean the named staff member
 * entered their PIN on this device at `signedAt`, or — within the PIN
 * session window below — that they entered it earlier in this browser
 * session and the session had not timed out or been locked since.
 *
 * PIN session: entering a PIN once signs that staff member in for a short
 * inactivity window (default 30 minutes, configurable in Settings, 0 = ask
 * every time), so guided checks, the chiller grid and quick temp checks
 * don't each re-prompt. The session lives in `sessionStorage` only — never
 * localStorage, so it is not backed up/restored and ends with the tab/app
 * session — and holds no PIN or hash, just who signed in and when they were
 * last active. It is cleared on lock, on timeout, when PIN sign-off is
 * turned off, and when that staff member's PIN is changed or removed. Each
 * reuse still produces a fresh SignOff stamp (new `signedAt`), so record
 * and audit-trail shapes are unchanged.
 */

export interface StaffPin {
  staffId: string;
  staffName: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

export interface SignOff {
  staffName: string;
  signed: boolean;
  signedAt: string; // ISO
}

const PINS_KEY = 'kaio-staff-pins-v1';
const ENABLED_KEY = 'kaio-pin-enabled';

/** sessionStorage key for the PIN session. Deliberately NOT in STORAGE_KEYS:
 *  that registry is localStorage (and backups gather localStorage), and the
 *  session must never be persisted or restored. */
export const PIN_SESSION_KEY = 'kaio-pin-session-v1';

/** Allowed PIN-session inactivity windows, in minutes. 0 = ask every time. */
export const PIN_SESSION_MINUTE_OPTIONS = [0, 15, 30, 60, 240] as const;
export const DEFAULT_PIN_SESSION_MINUTES = 30;

export interface PinSession {
  staffId: string;
  staffName: string;
  /** ms epoch when the PIN was entered. */
  startedAt: number;
  /** ms epoch of the last record signed with this session (sliding expiry). */
  lastActivityAt: number;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/**
 * L13: easy-to-guess PINs are refused when a PIN is set/changed (existing
 * weak PINs keep verifying until changed — locking staff out mid-shift
 * would be worse; the denylist bites on the next change). Covers repeats,
 * straight runs, alternating/pair patterns and the most common choices
 * from published PIN-frequency lists. Denylist only — attempt throttling
 * is unchanged.
 */
const COMMON_WEAK_PINS = new Set([
  '1234', '4321', '1111', '0000', '1212', '7777', '1004', '2000', '4444',
  '2222', '6969', '9999', '3333', '5555', '6666', '1122', '1313', '8888',
  '2001', '1010', '1230', '2580', '0852', '1357', '2468', '0123', '3210',
  '9876', '6543', '5432', '8765', '7654', '2345', '3456', '4567', '5678',
  '6789', '1123', '1231', '1112', '1000', '1110', '0001', '0011', '1100',
  '1211', '2121', '2020', '2021', '2022', '2023', '2024', '2025', '2026',
  '1900', '1990', '1995', '1999', '8008', '8080', '4320', '0124', '1243',
]);

export const WEAK_PIN_MESSAGE =
  'That PIN is too easy to guess (like 1234 or 1111). Choose a less obvious 4-digit PIN.';

export function isWeakPin(pin: string): boolean {
  if (!isValidPin(pin)) return false;
  if (COMMON_WEAK_PINS.has(pin)) return true;
  const d = [...pin].map(Number);
  if (d.every((n) => n === d[0])) return true; // 0000, 1111, ...
  if (d[0] === d[2] && d[1] === d[3]) return true; // 1212, 1010, ...
  if (d[0] === d[1] && d[2] === d[3]) return true; // 1122, 9900, ...
  const ascending = d.every((n, i) => i === 0 || n === d[i - 1] + 1);
  const descending = d.every((n, i) => i === 0 || n === d[i - 1] - 1);
  return ascending || descending; // 2345, 9876, ...
}

/** Cryptographically random 128-bit salt, hex. */
export function randomPinSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Legacy single-round salted SHA-256. Kept ONLY to verify PINs stored
 * before PBKDF2 (and to seed legacy records in tests); new PINs must use
 * createPinHash. A 4-digit PIN space is trivially brute-forced against a
 * single SHA-256 round if the hash is extracted — PBKDF2 at ~600k
 * iterations makes each guess ~600k times more expensive.
 */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

/** PBKDF2-HMAC-SHA256 work factor for new PIN hashes (OWASP guidance). */
export const PIN_PBKDF2_ITERATIONS = 600_000;
/** Stored-hash format version prefix: `v2:pbkdf2-sha256:<iterations>:<hex>`. */
export const PIN_HASH_VERSION_PREFIX = 'v2:pbkdf2-sha256:';
const MAX_ACCEPTED_PBKDF2_ITERATIONS = 2_000_000;

async function pbkdf2PinHex(pin: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: new TextEncoder().encode(salt),
      iterations,
    },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

/** Create a fresh versioned PBKDF2 PIN hash with a new random salt. */
export async function createPinHash(
  pin: string,
): Promise<{ salt: string; hash: string }> {
  const salt = randomPinSalt();
  const derived = await pbkdf2PinHex(pin, salt, PIN_PBKDF2_ITERATIONS);
  return { salt, hash: `${PIN_HASH_VERSION_PREFIX}${PIN_PBKDF2_ITERATIONS}:${derived}` };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface PinHashVerification {
  ok: boolean;
  /** True when the stored hash is legacy/weak and should be rehashed. */
  needsRehash: boolean;
}

/**
 * Verify a PIN against a stored hash of either format. Versioned PBKDF2
 * hashes carry their iteration count; anything else is treated as the
 * legacy single-round SHA-256. Malformed/absurd stored values never
 * verify (and an absurd iteration count is refused rather than run).
 */
export async function verifyPinHash(
  pin: string,
  salt: string,
  storedHash: string,
): Promise<PinHashVerification> {
  if (storedHash.startsWith(PIN_HASH_VERSION_PREFIX)) {
    const rest = storedHash.slice(PIN_HASH_VERSION_PREFIX.length);
    const sep = rest.indexOf(':');
    const iterations = sep > 0 ? Number(rest.slice(0, sep)) : NaN;
    const expected = sep > 0 ? rest.slice(sep + 1) : '';
    if (
      !Number.isInteger(iterations) || iterations < 1 ||
      iterations > MAX_ACCEPTED_PBKDF2_ITERATIONS ||
      !/^[0-9a-f]{64}$/.test(expected)
    ) {
      return { ok: false, needsRehash: false };
    }
    const derived = await pbkdf2PinHex(pin, salt, iterations);
    const ok = timingSafeEqualHex(derived, expected);
    return { ok, needsRehash: ok && iterations < PIN_PBKDF2_ITERATIONS };
  }
  const legacy = await hashPin(pin, salt);
  const ok = timingSafeEqualHex(legacy, storedHash);
  return { ok, needsRehash: ok };
}

function isStaffPinRecord(p: unknown): p is StaffPin {
  if (!p || typeof p !== 'object') return false;
  const r = p as Partial<StaffPin>;
  return typeof r.staffId === 'string' && !!r.staffId &&
    typeof r.staffName === 'string' &&
    typeof r.salt === 'string' && !!r.salt &&
    typeof r.hash === 'string' && !!r.hash;
}

export function listStaffPins(): StaffPin[] {
  const raw = load<unknown>(PINS_KEY, []);
  if (!Array.isArray(raw)) return [];
  // Drop malformed entries so corrupt storage can never crash sign-off
  // or resurrect a half-written PIN record.
  return raw.filter(isStaffPinRecord);
}

/**
 * Fail closed (like managerPinState 'unreadable'): staff-PIN storage
 * that exists but cannot be read — corrupt JSON, wrong shape, a
 * malformed entry, or storage throwing — is NOT "no PINs". Callers
 * gating the app on PIN login must keep the gate up; otherwise
 * corrupting one key would silently open the manager experience.
 * Absent/empty/'[]' is genuinely no staff PINs.
 */
export function staffPinsUnreadable(): boolean {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PINS_KEY);
  } catch {
    return true;
  }
  if (raw === null || raw.trim() === '' || raw.trim() === 'null') return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return true;
    return parsed.some((entry) => !isStaffPinRecord(entry));
  } catch {
    return true;
  }
}

/** Ids on the current staff list (empty when no staff have been added). */
function currentStaffIds(): string[] {
  const staff = load<unknown>(STORAGE_KEYS.staffList, []);
  if (!Array.isArray(staff)) return [];
  return staff
    .filter((s): s is { id: string } =>
      !!s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string')
    .map((s) => s.id);
}

/**
 * M3: a PIN whose staff member is no longer on the staff list is an
 * orphan — it must not sign records or hold a session. Only judged when
 * a staff list exists: with no staff added yet, the recorder-fallback
 * PIN (see staffOptions) is the legitimate signer, and pre-staff-list
 * devices keep working. The 'recorder' fallback id is an orphan once
 * real staff exist.
 */
export function isOrphanPinId(staffId: string): boolean {
  const ids = currentStaffIds();
  if (ids.length === 0) return false;
  return !ids.includes(staffId);
}

/**
 * PIN records with no matching current staff member (M3), for the
 * PinSettings revoke list. Uses the same options the settings screen
 * offers (staff list, or the recorder fallback when it is empty), so a
 * PIN shown as manageable there is never also listed as an orphan.
 */
export function listOrphanStaffPins(recorder = ''): StaffPin[] {
  const known = new Set(staffOptions(recorder).map((s) => s.id));
  return listStaffPins().filter((p) => !known.has(p.staffId));
}

export function hasPinFor(staffId: string): boolean {
  return listStaffPins().some((p) => p.staffId === staffId);
}

/** PIN sign-off is only enforced when enabled AND at least one PIN exists. */
export function pinsEnabled(): boolean {
  return loadStr(ENABLED_KEY) === '1' && listStaffPins().length > 0;
}

export function pinToggleOn(): boolean {
  return loadStr(ENABLED_KEY) === '1';
}

/** Returns false when the toggle could not be saved (M5) — callers must
 *  surface that instead of claiming PIN sign-off changed state. */
export function setPinsEnabled(on: boolean): boolean {
  const saved = saveStr(ENABLED_KEY, on ? '1' : '0');
  // Turning sign-off off ends any signed-in session with it, even if the
  // toggle write failed (fail closed for the live session).
  if (!on) clearPinSession();
  return saved;
}

export const DUPLICATE_PIN_MESSAGE =
  'That PIN is already used by someone else. Each person needs their own PIN so checks sign with the right name.';

/** Name of another person already using this PIN, or null. PIN login
 *  identifies a person by PIN alone, so duplicates must never be set. */
export async function pinUsedByOther(pin: string, exceptStaffId?: string): Promise<string | null> {
  for (const rec of listStaffPins()) {
    if (rec.staffId === exceptStaffId || isOrphanPinId(rec.staffId)) continue;
    const { ok } = await verifyPinHash(pin, rec.salt, rec.hash);
    if (ok) return rec.staffName || 'someone else';
  }
  return null;
}

export async function setStaffPin(staffId: string, staffName: string, pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('PIN must be exactly 4 digits.');
  if (isWeakPin(pin)) throw new Error(WEAK_PIN_MESSAGE);
  if (await pinUsedByOther(pin, staffId)) throw new Error(DUPLICATE_PIN_MESSAGE);
  // M3: never create a PIN for someone no longer on the staff list.
  if (isOrphanPinId(staffId)) {
    throw new Error('That person is no longer in the staff list, so no PIN was set.');
  }
  const { salt, hash } = await createPinHash(pin);
  const rest = listStaffPins().filter((p) => p.staffId !== staffId);
  // M5 fail closed: a PIN that could not be written must not be reported
  // as saved, and the old PIN/session/throttle stay exactly as they were.
  if (!save(PINS_KEY, [...rest, { staffId, staffName, salt, hash, updatedAt: new Date().toISOString() }])) {
    throw new Error('PIN could not be saved on this device (storage may be full). It has not been changed — free up space and try again.');
  }
  // A changed PIN must not keep riding on a session opened with the old one,
  // and setting a fresh PIN clears any lockout from guessing the old one.
  resetPinThrottle(staffPinScope(staffId));
  if (readPinSession()?.staffId === staffId) clearPinSession();
}

/**
 * Remove a staff PIN. Returns false when the removal could not be saved
 * (M5) — the PIN may still exist, so callers must not claim it is gone.
 * The live session for that person is ended either way (revoke intent
 * fails closed); the throttle is only reset once removal is persisted.
 */
export function removeStaffPin(staffId: string): boolean {
  const saved = save(PINS_KEY, listStaffPins().filter((p) => p.staffId !== staffId));
  if (readPinSession()?.staffId === staffId) clearPinSession();
  if (saved) resetPinThrottle(staffPinScope(staffId));
  return saved;
}

// ---- PIN attempt throttling ----

/**
 * Repeated wrong PINs lock that PIN for a short, escalating period:
 * 5 failures → 30s, then doubling (1m, 2m, 4m) capped at 5 minutes.
 * A correct PIN after the lockout expires works and resets the count.
 * State is per PIN scope (`staff:<id>` / `manager`) and persisted in
 * localStorage under a non-`kaio-` key so backups never carry it and a
 * page reload does not reset it. Still a local deterrent, not server auth.
 */
export interface PinThrottleState {
  failures: number;
  lockedUntil: number; // ms epoch, 0 = not locked
}

export const PIN_FAILURES_BEFORE_LOCKOUT = 5;
const PIN_LOCKOUT_BASE_MS = 30_000;
const PIN_LOCKOUT_MAX_MS = 5 * 60_000;
const PIN_THROTTLE_KEY_PREFIX = 'pin-throttle-v1:';

/** Lockout length after `failures` consecutive wrong PINs (0 = no lockout). */
export function pinLockoutMs(failures: number): number {
  if (!Number.isFinite(failures) || failures < PIN_FAILURES_BEFORE_LOCKOUT) return 0;
  const doublings = Math.floor(failures) - PIN_FAILURES_BEFORE_LOCKOUT;
  return Math.min(PIN_LOCKOUT_BASE_MS * 2 ** doublings, PIN_LOCKOUT_MAX_MS);
}

/** Pure transition: one more wrong PIN at `now`. */
export function applyPinFailure(state: PinThrottleState, now: number): PinThrottleState {
  const failures = state.failures + 1;
  const lockout = pinLockoutMs(failures);
  return { failures, lockedUntil: lockout > 0 ? now + lockout : 0 };
}

/** Milliseconds of lockout left at `now` (0 = PIN may be tried). */
export function pinLockoutRemainingMs(state: PinThrottleState, now: number): number {
  return Math.max(0, state.lockedUntil - now);
}

/** User-ready lockout message, e.g. "Too many wrong PINs. Try again in 30 seconds." */
export function pinLockoutMessage(remainingMs: number): string {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const wait = seconds >= 60
    ? `${Math.ceil(seconds / 60)} minute${seconds > 60 ? 's' : ''}`
    : `${seconds} second${seconds === 1 ? '' : 's'}`;
  return `Too many wrong PINs. Try again in ${wait}.`;
}

// In-memory mirror so throttling still applies within the page load even
// where localStorage throws (blocked storage).
const memoryThrottle = new Map<string, PinThrottleState>();

function readPinThrottle(scope: string): PinThrottleState {
  try {
    const raw = localStorage.getItem(PIN_THROTTLE_KEY_PREFIX + scope);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const s = parsed as Partial<PinThrottleState>;
        if (
          typeof s.failures === 'number' && Number.isFinite(s.failures) && s.failures >= 0 &&
          typeof s.lockedUntil === 'number' && Number.isFinite(s.lockedUntil)
        ) {
          const state = { failures: Math.floor(s.failures), lockedUntil: s.lockedUntil };
          memoryThrottle.set(scope, state);
          return state;
        }
      }
    }
  } catch {
    /* fall through to the memory mirror */
  }
  return memoryThrottle.get(scope) ?? { failures: 0, lockedUntil: 0 };
}

function writePinThrottle(scope: string, state: PinThrottleState) {
  memoryThrottle.set(scope, state);
  try {
    localStorage.setItem(PIN_THROTTLE_KEY_PREFIX + scope, JSON.stringify(state));
  } catch {
    /* memory mirror covers this page load */
  }
}

/** Lockout time left for a PIN scope (`staff:<id>` / `manager`), 0 if free. */
export function getPinLockoutRemainingMs(scope: string, now: number = Date.now()): number {
  return pinLockoutRemainingMs(readPinThrottle(scope), now);
}

/** Consecutive wrong PINs recorded for a scope (for "attempts left"). */
export function getPinFailureCount(scope: string): number {
  return readPinThrottle(scope).failures;
}

export function recordPinFailure(scope: string, now: number = Date.now()): PinThrottleState {
  const next = applyPinFailure(readPinThrottle(scope), now);
  writePinThrottle(scope, next);
  return next;
}

/** Success (or a PIN change/removal) clears the failure count and lockout. */
export function resetPinThrottle(scope: string) {
  memoryThrottle.delete(scope);
  try {
    localStorage.removeItem(PIN_THROTTLE_KEY_PREFIX + scope);
  } catch {
    /* memory copy already cleared above */
  }
}

export function staffPinScope(staffId: string): string {
  return `staff:${staffId}`;
}

export const MANAGER_PIN_SCOPE = 'manager';

export async function verifyStaffPin(
  staffId: string,
  pin: string,
  now: number = Date.now(),
): Promise<boolean> {
  const rec = listStaffPins().find((p) => p.staffId === staffId);
  // M3: an orphan PIN (staff member deleted before PIN cleanup existed)
  // never verifies, even with the correct PIN, until revoked/re-added.
  if (!rec || !isValidPin(pin) || isOrphanPinId(staffId)) return false;
  const scope = staffPinScope(staffId);
  if (getPinLockoutRemainingMs(scope, now) > 0) return false;
  const { ok, needsRehash } = await verifyPinHash(pin, rec.salt, rec.hash);
  if (ok) {
    resetPinThrottle(scope);
    if (needsRehash) {
      // Upgrade legacy/weak hash in place. Best-effort: a failed write
      // must not lock the staff member out — the next entry retries.
      // Re-read first so a concurrent PIN change is never overwritten.
      try {
        const fresh = await createPinHash(pin);
        const current = listStaffPins();
        const stillSame = current.some(
          (p) => p.staffId === staffId && p.salt === rec.salt && p.hash === rec.hash,
        );
        if (stillSame) {
          save(PINS_KEY, current.map((p) =>
            p.staffId === staffId ? { ...p, salt: fresh.salt, hash: fresh.hash } : p));
        }
      } catch { /* keep the legacy hash; verification already succeeded */ }
    }
  } else recordPinFailure(scope, now);
  return ok;
}

// ---- PIN session (once per session, not once per record) ----

/** Configured inactivity window in minutes; 0 means ask for the PIN every time. */
export function pinSessionMinutes(): number {
  const raw = loadStr(STORAGE_KEYS.pinSessionMinutes);
  if (!raw) return DEFAULT_PIN_SESSION_MINUTES;
  const parsed = Number(raw);
  return (PIN_SESSION_MINUTE_OPTIONS as readonly number[]).includes(parsed)
    ? parsed
    : DEFAULT_PIN_SESSION_MINUTES;
}

/** Returns false when the window could not be saved (M5). */
export function setPinSessionMinutes(minutes: number): boolean {
  const valid = (PIN_SESSION_MINUTE_OPTIONS as readonly number[]).includes(minutes)
    ? minutes
    : DEFAULT_PIN_SESSION_MINUTES;
  const saved = saveStr(STORAGE_KEYS.pinSessionMinutes, String(valid));
  // "Ask every time" takes effect immediately; a shorter window is applied
  // on the next getPinSession() check against lastActivityAt.
  if (valid === 0) clearPinSession();
  return saved;
}

// In-memory fallback for the rare browser where sessionStorage throws
// (e.g. blocked storage): the session then lasts only this page load,
// which is stricter than sessionStorage, never looser.
let memorySession: PinSession | null = null;
let sessionStorageUsable = true;

function writePinSession(session: PinSession) {
  memorySession = session;
  try {
    sessionStorage.setItem(PIN_SESSION_KEY, JSON.stringify(session));
  } catch {
    sessionStorageUsable = false; // memorySession covers this page load
  }
}

/** Raw stored session, shape-checked but not expiry/enabled-checked. */
function readPinSession(): PinSession | null {
  if (!sessionStorageUsable) return memorySession;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(PIN_SESSION_KEY);
  } catch {
    sessionStorageUsable = false;
    return memorySession;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const s = parsed as Partial<PinSession>;
    if (
      typeof s.staffId !== 'string' || !s.staffId ||
      typeof s.staffName !== 'string' ||
      typeof s.startedAt !== 'number' || !Number.isFinite(s.startedAt) ||
      typeof s.lastActivityAt !== 'number' || !Number.isFinite(s.lastActivityAt)
    ) return null;
    return s as PinSession;
  } catch {
    return null;
  }
}

/** Lock: end the PIN session now (handover, logout, timeout). */
export function clearPinSession() {
  memorySession = null;
  try {
    sessionStorage.removeItem(PIN_SESSION_KEY);
  } catch {
    sessionStorageUsable = false; // memory copy already cleared above
  }
}

/** Alias for lock/logout call sites. */
export const lockPinSession = clearPinSession;

/**
 * Start (or replace) the PIN session after a successful PIN entry.
 * Returns null — and stores nothing — when the window is "ask every time".
 */
export function startPinSession(
  staffId: string,
  staffName: string,
  now: number = Date.now(),
): PinSession | null {
  if (pinSessionMinutes() === 0) {
    clearPinSession();
    return null;
  }
  const session: PinSession = { staffId, staffName, startedAt: now, lastActivityAt: now };
  writePinSession(session);
  return session;
}

/**
 * The live PIN session, or null. Peek only — does not extend the window.
 * Expired, disabled, corrupt, clock-skewed or PIN-removed sessions are
 * cleared as a side effect so they can't come back.
 */
export function getPinSession(now: number = Date.now()): PinSession | null {
  const session = readPinSession();
  if (!session) return null;
  const minutes = pinSessionMinutes();
  // Staff member must still have a PIN; use its current name for stamps.
  const rec = listStaffPins().find((p) => p.staffId === session.staffId);
  if (
    minutes === 0 ||
    !pinsEnabled() ||
    !rec ||
    isOrphanPinId(session.staffId) || // M3: deleted staff keep no session
    session.lastActivityAt > now || // clock moved backwards: don't trust it
    now - session.lastActivityAt > minutes * 60_000 ||
    now - session.startedAt > 4 * 60 * 60_000 // M4 absolute cap, matches Guided revalidation
  ) {
    clearPinSession();
    return null;
  }
  return { ...session, staffName: rec.staffName };
}

/**
 * Sign-off stamp from the live session, or null if a PIN prompt is needed.
 * Callers use this to skip the prompt entirely; each call slides the
 * inactivity window and stamps a fresh `signedAt` for this record.
 */
export function pinSessionSignOff(now: number = Date.now()): SignOff | null {
  const session = getPinSession(now);
  if (!session) return null;
  writePinSession({ ...session, lastActivityAt: now });
  return { staffName: session.staffName, signed: true, signedAt: new Date(now).toISOString() };
}

/**
 * Verify a PIN entry and, on success, open the PIN session and return the
 * stamp for this record. Wrong PIN: null, and any existing session is left
 * untouched (a typo by the next person shouldn't lock out the current one —
 * use clearPinSession()/lock for handover).
 */
export async function signOffWithPin(
  staffId: string,
  pin: string,
  now: number = Date.now(),
): Promise<SignOff | null> {
  if (!(await verifyStaffPin(staffId, pin, now))) return null;
  const rec = listStaffPins().find((p) => p.staffId === staffId);
  const staffName = rec?.staffName ?? '';
  startPinSession(staffId, staffName, now);
  return { staffName, signed: true, signedAt: new Date(now).toISOString() };
}

/** Unsigned fallback stamp used when PINs are off (backwards compatible). */
export function unsignedSignOff(staffName: string): SignOff {
  return { staffName, signed: false, signedAt: new Date().toISOString() };
}

export interface StaffOption {
  id: string;
  name: string;
}

/** Staff from the staff list, falling back to the current recorder name. */
export function staffOptions(recorder: string): StaffOption[] {
  const staff = load<{ id: string; name: string }[]>(STORAGE_KEYS.staffList, []);
  const opts = staff.filter((s) => s?.name).map((s) => ({ id: s.id, name: s.name }));
  if (!opts.length && recorder.trim()) opts.push({ id: 'recorder', name: recorder.trim() });
  return opts;
}
