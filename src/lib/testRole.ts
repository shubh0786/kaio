import { load, loadStr, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { hashPin, isValidPin } from './pinAuth';

/**
 * Local "View as" role switcher for testing/demo only — no cloud,
 * no accounts, no real access control. Lets Shubh preview exactly
 * what each franchise role would see before Kaio Cloud exists.
 * The chosen role persists on this device; a clear TESTING banner
 * is shown whenever a non-default role is active.
 */
export type TestRole = 'hq' | 'owner' | 'manager' | 'staff' | 'verifier';

export interface TestRoleMeta {
  id: TestRole;
  label: string;
  short: string;
  desc: string;
  /** View the role lands on when switched to. */
  homeView: string;
  /** Primary nav areas visible to this role. */
  areas: string[];
}

export const TEST_ROLES: TestRoleMeta[] = [
  { id: 'hq', label: 'Master Franchisor', short: 'HQ', desc: 'All stores, network compliance, alerts', homeView: 'hq', areas: ['today', 'verify', 'settings'] },
  { id: 'owner', label: 'Franchise Owner', short: 'Owner', desc: 'Own store dashboard, records, verification', homeView: 'today', areas: ['today', 'records', 'verify', 'settings'] },
  { id: 'manager', label: 'Manager', short: 'Manager', desc: 'Manager dashboard, due checks, team', homeView: 'today', areas: ['today', 'records', 'verify', 'settings'] },
  { id: 'staff', label: 'Staff', short: 'Staff', desc: 'Colour task cards only — no manager tabs', homeView: 'staff-home', areas: [] },
  { id: 'verifier', label: 'Verifier', short: 'Verifier', desc: 'Read-only verification pack', homeView: 'verify', areas: ['verify'] },
];

export const DEFAULT_ROLE: TestRole = 'manager';

export function roleMeta(role: TestRole): TestRoleMeta {
  return TEST_ROLES.find((r) => r.id === role) ?? TEST_ROLES[2];
}

export function isTestRole(v: string): v is TestRole {
  return TEST_ROLES.some((r) => r.id === v);
}

export function loadTestRole(): TestRole {
  const v = loadStr(STORAGE_KEYS.testRole);
  return isTestRole(v) ? v : DEFAULT_ROLE;
}

export function saveTestRole(role: TestRole): void {
  saveStr(STORAGE_KEYS.testRole, role);
}

/** Views each role may open. Anything else redirects to the role home. */
export function canAccessView(role: TestRole, view: string): boolean {
  if (view === 'settings') return true; // always reachable so testers can switch back
  switch (role) {
    case 'hq':
      return ['hq', 'today', 'verify', 'checks'].includes(view);
    case 'staff':
      return ['staff-home', 'guided', 'quick-temp', 'chiller-grid', 'checks', 'temps', 'diary', 'cleaning', 'cooking', 'cooling', 'chomp', 'complaints', 'incidents', 'staff'].includes(view);
    case 'verifier':
      return view === 'verify';
    case 'owner':
    case 'manager':
      return true;
  }
}

export function isReadOnlyRole(role: TestRole): boolean {
  return role === 'verifier' || role === 'hq';
}

/* ---- optional per-role demo PIN (realism only, salted hash) ---- */
interface RolePin { salt: string; hash: string }
type RolePins = Partial<Record<TestRole, RolePin>>;

function loadRolePins(): RolePins {
  return load<RolePins>(STORAGE_KEYS.testRolePins, {});
}

export function roleHasPin(role: TestRole): boolean {
  return Boolean(loadRolePins()[role]);
}

export async function setRolePin(role: TestRole, pin: string): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const pins = loadRolePins();
  pins[role] = { salt, hash: await hashPin(pin, salt) };
  save(STORAGE_KEYS.testRolePins, pins);
  return true;
}

export function removeRolePin(role: TestRole): void {
  const pins = loadRolePins();
  delete pins[role];
  save(STORAGE_KEYS.testRolePins, pins);
}

export async function verifyRolePin(role: TestRole, pin: string): Promise<boolean> {
  const entry = loadRolePins()[role];
  if (!entry) return true;
  return (await hashPin(pin, entry.salt)) === entry.hash;
}
