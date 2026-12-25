import { load, save, loadStr, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Optional local PIN sign-off.
 *
 * PINs are stored only as a salted SHA-256 hash (Web Crypto) — never in
 * plaintext. This is a local deterrent / attribution aid on a shared kitchen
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

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function listStaffPins(): StaffPin[] {
  return load<StaffPin[]>(PINS_KEY, []);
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

export function setPinsEnabled(on: boolean) {
  saveStr(ENABLED_KEY, on ? '1' : '0');
  // Turning sign-off off ends any signed-in session with it.
  if (!on) clearPinSession();
}

export async function setStaffPin(staffId: string, staffName: string, pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('PIN must be exactly 4 digits.');
  const salt = randomSalt();
  const hash = await hashPin(pin, salt);
  const rest = listStaffPins().filter((p) => p.staffId !== staffId);
  save(PINS_KEY, [...rest, { staffId, staffName, salt, hash, updatedAt: new Date().toISOString() }]);
  // A changed PIN must not keep riding on a session opened with the old one,
  // and setting a fresh PIN clears any lockout from guessing the old one.
  resetPinThrottle(staffPinScope(staffId));
  if (readPinSession()?.staffId === staffId) clearPinSession();
}

export function removeStaffPin(staffId: string) {
  save(PINS_KEY, listStaffPins().filter((p) => p.staffId !== staffId));
  resetPinThrottle(staffPinScope(staffId));
  if (readPinSession()?.staffId === staffId) clearPinSession();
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
  if (!rec || !isValidPin(pin)) return false;
  const scope = staffPinScope(staffId);
  if (getPinLockoutRemainingMs(scope, now) > 0) return false;
  const ok = (await hashPin(pin, rec.salt)) === rec.hash;
  if (ok) resetPinThrottle(scope);
  else recordPinFailure(scope, now);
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

export function setPinSessionMinutes(minutes: number) {
  const valid = (PIN_SESSION_MINUTE_OPTIONS as readonly number[]).includes(minutes)
    ? minutes
    : DEFAULT_PIN_SESSION_MINUTES;
  saveStr(STORAGE_KEYS.pinSessionMinutes, String(valid));
  // "Ask every time" takes effect immediately; a shorter window is applied
  // on the next getPinSession() check against lastActivityAt.
  if (valid === 0) clearPinSession();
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
    session.lastActivityAt > now || // clock moved backwards: don't trust it
    now - session.lastActivityAt > minutes * 60_000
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
