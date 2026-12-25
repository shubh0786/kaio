import { load, loadStr, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import {
  hashPin, isValidPin, MANAGER_PIN_SCOPE,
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

export function saveStaffMode(on: boolean): void {
  saveStr(STORAGE_KEYS.staffMode, on ? '1' : '0');
}

/* ---- optional manager PIN to exit staff mode ---- */
interface ManagerPin { salt: string; hash: string }

function loadManagerPin(): ManagerPin | null {
  const pin = load<ManagerPin | null>(STORAGE_KEYS.managerPin, null);
  return pin && typeof pin.salt === 'string' && typeof pin.hash === 'string' ? pin : null;
}

export function hasManagerPin(): boolean {
  return loadManagerPin() !== null;
}

export async function setManagerPin(pin: string): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
  save(STORAGE_KEYS.managerPin, { salt, hash: await hashPin(pin, salt) });
  resetPinThrottle(MANAGER_PIN_SCOPE); // fresh PIN, fresh attempt count
  return true;
}

export function removeManagerPin(): void {
  resetPinThrottle(MANAGER_PIN_SCOPE);
  try {
    localStorage.removeItem(STORAGE_KEYS.managerPin);
  } catch {
    save(STORAGE_KEYS.managerPin, null);
  }
}

export async function verifyManagerPin(pin: string, now: number = Date.now()): Promise<boolean> {
  const entry = loadManagerPin();
  if (!entry) return true; // no PIN set — exit is unrestricted
  if (!isValidPin(pin)) return false;
  if (getPinLockoutRemainingMs(MANAGER_PIN_SCOPE, now) > 0) return false;
  const ok = (await hashPin(pin, entry.salt)) === entry.hash;
  if (ok) resetPinThrottle(MANAGER_PIN_SCOPE);
  else recordPinFailure(MANAGER_PIN_SCOPE, now);
  return ok;
}
