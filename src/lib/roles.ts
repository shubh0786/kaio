import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import {
  clearPinSession, getPinFailureCount, getPinLockoutRemainingMs, isOrphanPinId,
  listStaffPins, PIN_FAILURES_BEFORE_LOCKOUT, pinLockoutMessage,
  pinSessionMinutes, recordPinFailure, resetPinThrottle, startPinSession,
  verifyPinHash,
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

  // Collect every match: legacy duplicate PINs (set before duplicates
  // were refused) must not silently sign in as the first person.
  const matches: RoleSession[] = [];
  for (const rec of listStaffPins()) {
    if (isOrphanPinId(rec.staffId)) continue;
    const { ok } = await verifyPinHash(pin, rec.salt, rec.hash);
    if (ok) {
      matches.push({
        staffId: rec.staffId, name: rec.staffName,
        role: staffRole(rec.staffId), startedAt: now, lastActivityAt: now,
      });
    }
  }
  // Standalone manager PIN (Settings) opens the manager experience.
  // throttle:false — the login pad has its own throttle; staff typos
  // must not also lock out the manager PIN at the exit prompt.
  if (hasManagerPin() && await verifyManagerPin(pin, now, { throttle: false })) {
    matches.push({
      staffId: 'manager', name: 'Manager', role: 'manager',
      startedAt: now, lastActivityAt: now,
    });
  }
  if (matches.length > 1) {
    return {
      ok: false,
      message: 'That PIN is shared by more than one person, so it cannot sign anyone in. A manager needs to give each person their own PIN in Settings.',
    };
  }
  if (matches.length === 1) {
    resetPinThrottle(LOGIN_PIN_SCOPE);
    const session = matches[0];
    saveRoleSession(session);
    if (session.staffId !== 'manager') startPinSession(session.staffId, session.name, now);
    return { ok: true, session };
  }
  recordPinFailure(LOGIN_PIN_SCOPE, now);
  const after = getPinLockoutRemainingMs(LOGIN_PIN_SCOPE, now);
  const left = Math.max(0, PIN_FAILURES_BEFORE_LOCKOUT - getPinFailureCount(LOGIN_PIN_SCOPE));
  return {
    ok: false,
    message: after > 0
      ? pinLockoutMessage(after)
      : `That PIN was not recognised. ${left} attempt${left === 1 ? '' : 's'} left before a short lock.`,
  };
}
