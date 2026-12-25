import { load, save, loadStr, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Optional local PIN sign-off.
 *
 * PINs are stored only as a salted SHA-256 hash (Web Crypto) — never in
 * plaintext. This is a local deterrent / attribution aid on a shared kitchen
 * device, NOT server authentication: anyone with device access could clear
 * localStorage. Records stamped `signed: true` mean the named staff member
 * entered their PIN on this device at `signedAt`.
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
}

export async function setStaffPin(staffId: string, staffName: string, pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new Error('PIN must be exactly 4 digits.');
  const salt = randomSalt();
  const hash = await hashPin(pin, salt);
  const rest = listStaffPins().filter((p) => p.staffId !== staffId);
  save(PINS_KEY, [...rest, { staffId, staffName, salt, hash, updatedAt: new Date().toISOString() }]);
}

export function removeStaffPin(staffId: string) {
  save(PINS_KEY, listStaffPins().filter((p) => p.staffId !== staffId));
}

export async function verifyStaffPin(staffId: string, pin: string): Promise<boolean> {
  const rec = listStaffPins().find((p) => p.staffId === staffId);
  if (!rec || !isValidPin(pin)) return false;
  return (await hashPin(pin, rec.salt)) === rec.hash;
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
