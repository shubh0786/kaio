import { load, loadStr, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import {
  hashPin, isValidPin, isWeakPin, MANAGER_PIN_SCOPE,
  getPinLockoutRemainingMs, recordPinFailure, resetPinThrottle,
} from './pinAuth';

/**
 * Staff mode for a shared café tablet.
 *
 * Kaio has one real view — the manager app (Today / Records / Verify /
 * Settings). Staff mode is a simple task-card home for staff doing checks:
 * the manager turns it on (Today or Settings), staff tap colour cards, and
 * exiting back to the manager view asks for the manager PIN when one is set
 * (Settings → Staff mode). No accounts, no role switching.
 *
 * The manager PIN is stored only as a salted SHA-256 hash. It is a local
 * deterrent on a shared device, not server authentication.
 */

const LEGACY_TEST_ROLE_KEY = 'kaio-test-role';
const LEGACY_TEST_ROLE_PINS_KEY = 'kaio-test-role-pins-v1';

/** Views staff may open while staff mode is on. Everything else goes home. */
const STAFF_VIEWS = new Set([
  'staff-home', 'guided', 'quick-temp', 'chiller-grid', 'checks',
  'temps', 'diary', 'cleaning', 'cooking', 'cooling', 'chomp',
  'complaints', 'incidents', 'staff', 'ask',
]);

export function canAccessStaffView(view: string): boolean {
  return STAFF_VIEWS.has(view);
}

export function loadStaffMode(): boolean {
  // One-time migration from the old testing role switcher: a device left
  // previewing as Staff stays in staff mode; every other preview (HQ,
  // owner, verifier…) simply becomes the normal manager app.
  try {
    const legacy = localStorage.getItem(LEGACY_TEST_ROLE_KEY);
    if (legacy !== null) {
      if (legacy === 'staff' && loadStr(STORAGE_KEYS.staffMode) === '') {
        saveStr(STORAGE_KEYS.staffMode, '1');
      }
      localStorage.removeItem(LEGACY_TEST_ROLE_KEY);
      localStorage.removeItem(LEGACY_TEST_ROLE_PINS_KEY);
    }
  } catch {
    /* storage unavailable — fall through to the flag below */
  }
  return loadStr(STORAGE_KEYS.staffMode) === '1';
}

export function saveStaffMode(on: boolean): boolean {
  return saveStr(STORAGE_KEYS.staffMode, on ? '1' : '0');
}

/* ---- optional manager PIN to exit staff mode ---- */
interface ManagerPin { salt: string; hash: string }

/**
 * M5: "no manager PIN" and "manager PIN present but unreadable" are
 * different states. Unset = exit unrestricted (the PIN is optional).
 * Unreadable (corrupt/wrong-shaped value, storage throwing) fails
 * closed: gates stay on and verification never succeeds, until the PIN
 * is changed/removed from Settings in the manager view.
 */
export type ManagerPinState = 'unset' | 'set' | 'unreadable';

export function managerPinState(): ManagerPinState {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEYS.managerPin);
  } catch {
    return 'unreadable';
  }
  if (raw === null || raw.trim() === '' || raw.trim() === 'null') return 'unset';
  try {
    const pin = JSON.parse(raw) as Partial<ManagerPin> | null;
    return pin && typeof pin.salt === 'string' && !!pin.salt &&
      typeof pin.hash === 'string' && !!pin.hash
      ? 'set'
      : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

function loadManagerPin(): ManagerPin | null {
  if (managerPinState() !== 'set') return null;
  const pin = load<ManagerPin | null>(STORAGE_KEYS.managerPin, null);
  return pin && typeof pin.salt === 'string' && typeof pin.hash === 'string' ? pin : null;
}

/** True when a manager PIN gates exits — including unreadable (M5). */
export function hasManagerPin(): boolean {
  return managerPinState() !== 'unset';
}

/**
 * Set/change the manager PIN. False = not set: invalid, weak (L13), or
 * the write failed (M5, e.g. storage full) — callers must surface that
 * instead of claiming the PIN was saved. On failure the previous PIN
 * and throttle state are left untouched.
 */
export async function setManagerPin(pin: string): Promise<boolean> {
  if (!isValidPin(pin) || isWeakPin(pin)) return false;
  const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
  if (!save(STORAGE_KEYS.managerPin, { salt, hash: await hashPin(pin, salt) })) return false;
  resetPinThrottle(MANAGER_PIN_SCOPE); // fresh PIN, fresh attempt count
  return true;
}

/** Returns false when removal could not be persisted (PIN may remain). */
export function removeManagerPin(): boolean {
  let removed = false;
  try {
    localStorage.removeItem(STORAGE_KEYS.managerPin);
    removed = localStorage.getItem(STORAGE_KEYS.managerPin) === null;
  } catch {
    removed = save(STORAGE_KEYS.managerPin, null);
  }
  // Only a persisted removal earns a fresh attempt count; if the PIN is
  // still there, its lockout state must survive with it.
  if (removed) resetPinThrottle(MANAGER_PIN_SCOPE);
  return removed;
}

export async function verifyManagerPin(pin: string, now: number = Date.now()): Promise<boolean> {
  const state = managerPinState();
  if (state === 'unset') return true; // no PIN set — exit is unrestricted
  if (state === 'unreadable') return false; // M5 fail closed, never unrestricted
  const entry = loadManagerPin();
  if (!entry) return false;
  if (!isValidPin(pin)) return false;
  if (getPinLockoutRemainingMs(MANAGER_PIN_SCOPE, now) > 0) return false;
  const ok = (await hashPin(pin, entry.salt)) === entry.hash;
  if (ok) resetPinThrottle(MANAGER_PIN_SCOPE);
  else recordPinFailure(MANAGER_PIN_SCOPE, now);
  return ok;
}
