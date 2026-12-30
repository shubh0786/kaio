import { load, loadStr, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { physicalStorageKey } from './storageNamespace';
import {
  createPinHash, verifyPinHash, isValidPin, isWeakPin, MANAGER_PIN_SCOPE,
  getPinLockoutRemainingMs, pinUsedByOther, recordPinFailure, resetPinThrottle,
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
 * The manager PIN is stored only as a salted PBKDF2 hash (legacy SHA-256
 * hashes verify once and are rehashed on entry). It is a local deterrent
 * on a shared device, not server authentication.
 */

const LEGACY_TEST_ROLE_KEY = 'kaio-test-role';
const LEGACY_TEST_ROLE_PINS_KEY = 'kaio-test-role-pins-v1';

/** Views staff may open while staff mode is on. Everything else goes home. */
const STAFF_VIEWS = new Set([
  'staff-home', 'guided', 'quick-temp', 'chiller-grid', 'checks',
  'temps', 'diary', 'cleaning', 'cooking', 'cooling', 'daily-records',
  'incidents', 'ask',
  // Deliberately NOT staff views: 'complaints' (customer names/details)
  // and 'staff' (staff list + contact details, sickness log, training
  // matrix, manager tick, add/delete staff) are manager-only. Staff
  // reporting a complaint or sickness goes through the manager, who
  // records it — staff never browse or delete those records.
]);

export function canAccessStaffView(view: string): boolean {
  // Legacy alias: pre-rename bookmarks (#/app/chomp) resolve to
  // daily-records in route.ts; accept the raw alias here too.
  return STAFF_VIEWS.has(view === 'chomp' ? 'daily-records' : view);
}

export function loadStaffMode(): boolean {
  // One-time migration from the old testing role switcher: a device left
  // previewing as Staff stays in staff mode; every other preview (HQ,
  // owner, verifier…) simply becomes the normal manager app.
  try {
    const legacy = localStorage.getItem(physicalStorageKey(LEGACY_TEST_ROLE_KEY));
    if (legacy !== null) {
      if (legacy === 'staff' && loadStr(STORAGE_KEYS.staffMode) === '') {
        saveStr(STORAGE_KEYS.staffMode, '1');
      }
      localStorage.removeItem(physicalStorageKey(LEGACY_TEST_ROLE_KEY));
      localStorage.removeItem(physicalStorageKey(LEGACY_TEST_ROLE_PINS_KEY));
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
interface ManagerPin { salt: string; hash: string; updatedAt?: string }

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
    raw = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.managerPin));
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

/** When the manager PIN was last set/changed (ms epoch), or null for a
 *  legacy record without a stamp. Role-session revalidation uses this
 *  to end a manager session opened with a since-changed PIN. */
export function managerPinUpdatedAt(): number | null {
  const pin = loadManagerPin();
  if (!pin?.updatedAt) return null;
  const t = Date.parse(pin.updatedAt);
  return Number.isFinite(t) ? t : null;
}

/**
 * Set/change the manager PIN. False = not set: invalid, weak (L13), or
 * the write failed (M5, e.g. storage full) — callers must surface that
 * instead of claiming the PIN was saved. On failure the previous PIN
 * and throttle state are left untouched.
 */
export async function setManagerPin(pin: string): Promise<boolean> {
  if (!isValidPin(pin) || isWeakPin(pin)) return false;
  // PIN login identifies a person by PIN alone: the manager PIN must not
  // duplicate any staff PIN (and vice versa — see PinSettings).
  if (await pinUsedByOther(pin)) return false;
  const { salt, hash } = await createPinHash(pin);
  if (!save(STORAGE_KEYS.managerPin, { salt, hash, updatedAt: new Date().toISOString() })) return false;
  resetPinThrottle(MANAGER_PIN_SCOPE); // fresh PIN, fresh attempt count
  return true;
}

/** Returns false when removal could not be persisted (PIN may remain). */
export function removeManagerPin(): boolean {
  let removed = false;
  try {
    localStorage.removeItem(physicalStorageKey(STORAGE_KEYS.managerPin));
    removed = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.managerPin)) === null;
  } catch {
    removed = save(STORAGE_KEYS.managerPin, null);
  }
  // Only a persisted removal earns a fresh attempt count; if the PIN is
  // still there, its lockout state must survive with it.
  if (removed) resetPinThrottle(MANAGER_PIN_SCOPE);
  return removed;
}

/** Hash-only manager PIN match: no throttling, no side effects. For
 *  duplicate checks when setting a staff PIN. */
export async function managerPinMatches(pin: string): Promise<boolean> {
  if (managerPinState() !== 'set' || !isValidPin(pin)) return false;
  const entry = loadManagerPin();
  if (!entry) return false;
  return (await verifyPinHash(pin, entry.salt, entry.hash)).ok;
}

export async function verifyManagerPin(
  pin: string,
  now: number = Date.now(),
  opts: { throttle?: boolean } = {},
): Promise<boolean> {
  const throttle = opts.throttle !== false;
  const state = managerPinState();
  if (state === 'unset') return true; // no PIN set — exit is unrestricted
  if (state === 'unreadable') return false; // M5 fail closed, never unrestricted
  const entry = loadManagerPin();
  if (!entry) return false;
  if (!isValidPin(pin)) return false;
  if (throttle && getPinLockoutRemainingMs(MANAGER_PIN_SCOPE, now) > 0) return false;
  const { ok, needsRehash } = await verifyPinHash(pin, entry.salt, entry.hash);
  if (ok) {
    if (throttle) resetPinThrottle(MANAGER_PIN_SCOPE);
    if (needsRehash) {
      // Upgrade legacy/weak hash in place, best-effort (never lock out).
      try {
        const fresh = await createPinHash(pin);
        const current = loadManagerPin();
        if (current && current.salt === entry.salt && current.hash === entry.hash) {
          // Same PIN, stronger hash: keep updatedAt so a live manager
          // session is not invalidated by the upgrade.
          save(STORAGE_KEYS.managerPin, { ...fresh, updatedAt: entry.updatedAt });
        }
      } catch { /* keep the legacy hash; verification already succeeded */ }
    }
  } else if (throttle) recordPinFailure(MANAGER_PIN_SCOPE, now);
  return ok;
}
