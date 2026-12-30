import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import {
  clearPinSession, getPinFailureCount, getPinLockoutRemainingMs, isOrphanPinId,
  listStaffPins, PIN_FAILURES_BEFORE_LOCKOUT, pinLockoutMessage,
  pinSessionMinutes, recordPinFailure, resetPinThrottle, staffPinsUnreadable,
  startPinSession, verifyPinHash,
} from './pinAuth';
import {
  hasManagerPin, loadStaffMode, managerPinState, managerPinUpdatedAt,
  verifyManagerPin,
} from './staffMode';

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

/** PIN login is active once any staff PIN or the manager PIN exists.
 *  Fail closed: PIN storage that exists but cannot be read still gates
 *  the app (hasManagerPin already covers an unreadable manager PIN) —
 *  corrupt storage must never silently drop the PIN pad and open the
 *  manager experience. */
export function pinLoginEnabled(): boolean {
  return listStaffPins().length > 0 || staffPinsUnreadable() || hasManagerPin();
}

/**
 * The role the UI may act as right now. A live session decides; with
 * PIN login on but no (valid) session the answer is 'staff', never
 * 'manager' — callers must not default a missing/expired session to
 * manager privileges. Only a device with no PINs at all (single-user
 * mode) acts as manager without a session.
 */
export function effectiveRole(now: number = Date.now()): Role {
  const session = loadRoleSession(now);
  if (session) return session.role;
  return pinLoginEnabled() ? 'staff' : 'manager';
}

/**
 * True when manager-only surfaces (sickness, complaints, staff admin,
 * backup/export, edit/delete of existing records, unit setup) must be
 * hidden and refused: a staff PIN session, the manager-toggled staff
 * mode, or PIN login on with no valid session. Deriving this from the
 * role session as well as the staff-mode flag means clearing/tampering
 * with the flag alone cannot promote a staff session to manager.
 */
export function staffRestricted(now: number = Date.now()): boolean {
  if (loadStaffMode()) return true;
  const session = loadRoleSession(now);
  if (session) return session.role === 'staff';
  return pinLoginEnabled();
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

/**
 * The live role session, revalidated against current records on every
 * load — the stored session is never trusted as-is. It is cleared
 * (fail closed, PIN pad next) when: timestamps are malformed/future,
 * it has idled out or hit the absolute cap, PIN login is no longer
 * enabled, the person's PIN was removed or changed since login
 * (updatedAt), they left the staff list, their current role no longer
 * matches the session role (demoted/promoted), or a standalone-manager
 * session's manager PIN was removed/changed/is unreadable. The name
 * shown is always the current record's, not the stored one, so editing
 * sessionStorage cannot rename or re-role the signed-in person.
 */
export function loadRoleSession(now: number = Date.now()): RoleSession | null {
  let s: RoleSession | null = memorySession;
  if (!s) {
    try {
      const raw = sessionStorage.getItem(ROLE_SESSION_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<RoleSession>;
        if (typeof p.staffId === 'string' && !!p.staffId && typeof p.name === 'string' &&
          (p.role === 'staff' || p.role === 'manager') &&
          typeof p.startedAt === 'number' && Number.isFinite(p.startedAt) &&
          typeof p.lastActivityAt === 'number' && Number.isFinite(p.lastActivityAt)) {
          s = p as RoleSession;
        }
      }
    } catch { s = null; }
  }
  if (!s) return null;
  const invalid =
    s.startedAt > now || s.lastActivityAt > now || s.startedAt > s.lastActivityAt ||
    now - s.lastActivityAt > inactivityMs() ||
    now - s.startedAt > ABSOLUTE_CAP_MS || !pinLoginEnabled();
  if (invalid) {
    clearRoleSession();
    return null;
  }
  if (s.staffId === 'manager') {
    const updatedAt = managerPinUpdatedAt();
    if (s.role !== 'manager' || managerPinState() !== 'set' ||
      (updatedAt !== null && updatedAt > s.startedAt)) {
      clearRoleSession();
      return null;
    }
    s = { ...s, name: 'Manager' };
  } else {
    const rec = listStaffPins().find((p) => p.staffId === s!.staffId);
    const pinChangedAt = rec ? Date.parse(rec.updatedAt) : NaN;
    if (!rec || isOrphanPinId(s.staffId) ||
      (Number.isFinite(pinChangedAt) && pinChangedAt > s.startedAt) ||
      staffRole(s.staffId) !== s.role) {
      clearRoleSession();
      return null;
    }
    const staff = load<StaffRow[]>(STORAGE_KEYS.staffList, []);
    const row = Array.isArray(staff) ? staff.find((r) => r?.id === s!.staffId) : undefined;
    s = { ...s, name: row?.name || rec.staffName || s.name };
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
