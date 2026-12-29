import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import {
  clearPinSession, getPinLockoutRemainingMs, isOrphanPinId, listStaffPins,
  pinLockoutMessage, pinSessionMinutes, recordPinFailure, resetPinThrottle,
  startPinSession, verifyPinHash,
} from './pinAuth';
import { hasManagerPin, verifyManagerPin } from './staffMode';

/**
 * PIN-first roles (30 Dec 2026, Shubh): the app starts at a PIN pad, the
 * PIN identifies the person AND their role. Staff PIN -> staff experience
 * only (no manager tab/reference/analytics/settings anywhere). Manager
 * PIN -> manager experience (dashboard, missed checks, team, records,
 * verifier, settings). One app, PIN decides which experience loads.
 *
 * Local deterrent/attribution on a shared café tablet, not server auth:
 * PINs are PBKDF2 hashes (pinAuth), attempts are throttled, the session
 * lives in sessionStorage only and auto-locks on inactivity.
 */

export type Role = 'staff' | 'manager';

export interface RoleSession {
  staffId: string;
  name: string;
  role: Role;
  startedAt: number;
  lastActivityAt: number;
}

export const ROLE_SESSION_KEY = 'kaio-role-session-v1';
export const LOGIN_PIN_SCOPE = 'pin-login';
const ABSOLUTE_CAP_MS = 4 * 60 * 60_000;

interface StaffRow { id: string; name: string; isManager?: boolean; position?: string }

export function roleOfStaffRow(row: { isManager?: boolean; position?: string } | undefined): Role {
  if (!row) return 'staff';
  if (row.isManager) return 'manager';
  return /manager|owner/i.test(row.position ?? '') ? 'manager' : 'staff';
}

export function staffRole(staffId: string): Role {
  const staff = load<StaffRow[]>(STORAGE_KEYS.staffList, []);
  return roleOfStaffRow(Array.isArray(staff) ? staff.find((s) => s?.id === staffId) : undefined);
}

/** Permission rule: only a manager may complete due/missed (overdue) checks. */
export function canCompleteCheck(role: Role, overdue: boolean): boolean {
  return !overdue || role === 'manager';
}

/** PIN login is active once any staff PIN or the manager PIN exists. */
export function pinLoginEnabled(): boolean {
  return listStaffPins().length > 0 || hasManagerPin();
}

function inactivityMs(): number {
  const m = pinSessionMinutes();
  return (m === 0 ? 30 : m) * 60_000;
}

let memorySession: RoleSession | null = null;

export function saveRoleSession(s: RoleSession): void {
  memorySession = s;
  try { sessionStorage.setItem(ROLE_SESSION_KEY, JSON.stringify(s)); } catch { /* memory only */ }
}

export function clearRoleSession(): void {
  memorySession = null;
  clearPinSession();
  try { sessionStorage.removeItem(ROLE_SESSION_KEY); } catch { /* already gone */ }
}

export function loadRoleSession(now: number = Date.now()): RoleSession | null {
  let s: RoleSession | null = memorySession;
  if (!s) {
    try {
      const raw = sessionStorage.getItem(ROLE_SESSION_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<RoleSession>;
        if (typeof p.staffId === 'string' && typeof p.name === 'string' &&
          (p.role === 'staff' || p.role === 'manager') &&
          typeof p.startedAt === 'number' && typeof p.lastActivityAt === 'number') {
          s = p as RoleSession;
        }
      }
    } catch { s = null; }
  }
  if (!s) return null;
  if (s.lastActivityAt > now || now - s.lastActivityAt > inactivityMs() ||
    now - s.startedAt > ABSOLUTE_CAP_MS || !pinLoginEnabled()) {
    clearRoleSession();
    return null;
  }
  memorySession = s;
  return s;
}

export function touchRoleSession(now: number = Date.now()): void {
  const s = loadRoleSession(now);
  if (s) saveRoleSession({ ...s, lastActivityAt: now });
}

export type PinLoginResult =
  | { ok: true; session: RoleSession }
  | { ok: false; message: string };

/**
 * Identify a person by PIN alone. Candidates are checked against their
 * PBKDF2 hashes without per-person throttling (a wrong guess must not
 * lock out every colleague); failures throttle the login pad itself.
 */
export async function loginWithPin(pin: string, now: number = Date.now()): Promise<PinLoginResult> {
  const locked = getPinLockoutRemainingMs(LOGIN_PIN_SCOPE, now);
  if (locked > 0) return { ok: false, message: pinLockoutMessage(locked) };
  if (!/^\d{4}$/.test(pin)) return { ok: false, message: 'Enter your 4-digit PIN.' };

  for (const rec of listStaffPins()) {
    if (isOrphanPinId(rec.staffId)) continue;
    const { ok } = await verifyPinHash(pin, rec.salt, rec.hash);
    if (ok) {
      resetPinThrottle(LOGIN_PIN_SCOPE);
      const session: RoleSession = {
        staffId: rec.staffId, name: rec.staffName,
        role: staffRole(rec.staffId), startedAt: now, lastActivityAt: now,
      };
      saveRoleSession(session);
      startPinSession(rec.staffId, rec.staffName, now);
      return { ok: true, session };
    }
  }
  // Standalone manager PIN (Settings) opens the manager experience.
  if (hasManagerPin() && await verifyManagerPin(pin, now)) {
    resetPinThrottle(LOGIN_PIN_SCOPE);
    const session: RoleSession = {
      staffId: 'manager', name: 'Manager', role: 'manager',
      startedAt: now, lastActivityAt: now,
    };
    saveRoleSession(session);
    return { ok: true, session };
  }
  recordPinFailure(LOGIN_PIN_SCOPE, now);
  const after = getPinLockoutRemainingMs(LOGIN_PIN_SCOPE, now);
  return {
    ok: false,
    message: after > 0 ? pinLockoutMessage(after) : 'That PIN was not recognised. Try again.',
  };
}
