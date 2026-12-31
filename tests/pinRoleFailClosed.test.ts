import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { installLocalStorageStub, LocalStorageStub } from './localStorageStub';

installLocalStorageStub();
(globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();

import {
  clearRoleSession, effectiveRole, loadRoleSession, pinLoginEnabled,
  saveRoleSession, staffRestricted, type RoleSession,
} from '../src/lib/roles';
import { canAccessStaffView, saveStaffMode, setManagerPin } from '../src/lib/staffMode';
import { enterDemoMode, exitDemoMode } from '../src/lib/demoMode';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

const NOW = Date.now();
const PINS_KEY = 'kaio-staff-pins-v1';

function seedStaff(opts: { manager?: boolean; pinUpdatedAt?: string } = {}) {
  localStorage.clear();
  sessionStorage.clear();
  clearRoleSession();
  localStorage.setItem(STORAGE_KEYS.staffList, JSON.stringify([
    { id: 's1', name: 'Alex Staff', position: opts.manager ? 'Manager' : 'Barista', isManager: !!opts.manager },
    { id: 's2', name: 'Sam Staff', position: 'Chef' },
  ]));
  localStorage.setItem(PINS_KEY, JSON.stringify([
    {
      staffId: 's1', staffName: 'Alex Staff', salt: 'salt1', hash: 'hash1',
      updatedAt: opts.pinUpdatedAt ?? new Date(NOW - 60_000).toISOString(),
    },
  ]));
  saveStaffMode(false);
}

function session(role: RoleSession['role'], staffId = 's1', name = 'Alex Staff'): RoleSession {
  return { staffId, name, role, startedAt: NOW - 1000, lastActivityAt: NOW - 1000 };
}

test('valid staff session revalidates; tampered role/name do not stick', () => {
  seedStaff();
  saveRoleSession(session('staff'));
  assert.equal(loadRoleSession(NOW)?.role, 'staff');
  assert.equal(staffRestricted(NOW), true); // even with staff-mode flag off

  // Editing the stored session to manager must not promote a staff PIN.
  saveRoleSession(session('manager'));
  assert.equal(loadRoleSession(NOW), null);
  assert.equal(effectiveRole(NOW), 'staff'); // PIN on, no session: never manager

  saveRoleSession(session('staff', 's1', 'Forged Name'));
  assert.equal(loadRoleSession(NOW)?.name, 'Alex Staff');
});

test('session ends when PIN removed/changed, staff deleted, or role changes', () => {
  seedStaff({ manager: true });
  saveRoleSession(session('manager'));
  assert.equal(loadRoleSession(NOW)?.role, 'manager');
  assert.equal(staffRestricted(NOW), false);

  // Demoted since login.
  localStorage.setItem(STORAGE_KEYS.staffList, JSON.stringify([
    { id: 's1', name: 'Alex Staff', position: 'Barista' },
  ]));
  assert.equal(loadRoleSession(NOW), null);

  // PIN changed since login (updatedAt after session start).
  seedStaff({ pinUpdatedAt: new Date(NOW + 60_000).toISOString() });
  saveRoleSession(session('staff'));
  assert.equal(loadRoleSession(NOW), null);

  // PIN removed.
  seedStaff();
  saveRoleSession(session('staff'));
  localStorage.setItem(PINS_KEY, '[]');
  assert.equal(loadRoleSession(NOW), null);

  // Staff member deleted (orphan PIN).
  seedStaff();
  saveRoleSession(session('staff'));
  localStorage.setItem(STORAGE_KEYS.staffList, JSON.stringify([
    { id: 's2', name: 'Sam Staff', position: 'Chef' },
  ]));
  assert.equal(loadRoleSession(NOW), null);
});

test('standalone manager session ends when manager PIN removed/changed', async () => {
  localStorage.clear();
  sessionStorage.clear();
  clearRoleSession();
  saveStaffMode(false);
  assert.equal(await setManagerPin('7391'), true);
  // Session started before the PIN was set/changed: not proven against it.
  saveRoleSession({
    staffId: 'manager', name: 'Manager', role: 'manager',
    startedAt: NOW - 60_000, lastActivityAt: NOW - 1000,
  });
  assert.equal(loadRoleSession(NOW), null);

  const after = Date.now() + 1000;
  saveRoleSession({
    staffId: 'manager', name: 'Forged', role: 'manager',
    startedAt: after - 500, lastActivityAt: after - 500,
  });
  assert.equal(loadRoleSession(after)?.name, 'Manager');
  assert.equal(staffRestricted(after), false);

  localStorage.removeItem(STORAGE_KEYS.managerPin);
  assert.equal(loadRoleSession(after), null);
});

test('corrupt PIN storage fails closed instead of opening manager view', () => {
  localStorage.clear();
  sessionStorage.clear();
  clearRoleSession();
  saveStaffMode(false);
  assert.equal(pinLoginEnabled(), false);
  assert.equal(effectiveRole(NOW), 'manager'); // genuinely no PINs: single-user

  localStorage.setItem(PINS_KEY, '{not json');
  assert.equal(pinLoginEnabled(), true);
  assert.equal(effectiveRole(NOW), 'staff');
  assert.equal(staffRestricted(NOW), true);

  localStorage.setItem(PINS_KEY, JSON.stringify([{ staffId: 's1' }])); // malformed entry
  assert.equal(pinLoginEnabled(), true);
  assert.equal(staffRestricted(NOW), true);
});

test('staff cannot open sickness/staff admin or complaints', () => {
  assert.equal(canAccessStaffView('staff'), false);
  assert.equal(canAccessStaffView('complaints'), false);
  assert.equal(canAccessStaffView('settings'), false);
  assert.equal(canAccessStaffView('guided'), true);
  assert.equal(canAccessStaffView('staff-home'), true);

  const root = join(__dirname, '..', '..');
  const staffHome = readFileSync(join(root, 'src/components/StaffHome.tsx'), 'utf8');
  assert.doesNotMatch(staffHome, /id: 'complaints'|id: 'staff'|Staff unwell/);
  for (const f of ['src/components/StaffTraining.tsx', 'src/components/CustomerComplaints.tsx']) {
    assert.match(readFileSync(join(root, f), 'utf8'), /staffRestricted\(\)/, f);
  }
});

test('exit demo re-locks when restored real data requires a PIN', async () => {
  localStorage.clear();
  sessionStorage.clear();
  clearRoleSession();
  localStorage.setItem(STORAGE_KEYS.venueTitle, 'Real Cafe');
  localStorage.setItem(STORAGE_KEYS.setupComplete, '1');
  assert.equal(await setManagerPin('7391'), true);
  const t = Date.now() + 1000;
  saveRoleSession({
    staffId: 'manager', name: 'Manager', role: 'manager',
    startedAt: t - 500, lastActivityAt: t - 500,
  });
  assert.ok(loadRoleSession(t));

  enterDemoMode(new Date());
  assert.equal(loadRoleSession(t), null); // real session does not carry into demo

  // Even a session somehow live during demo must not unlock real data.
  saveRoleSession({
    staffId: 'manager', name: 'Manager', role: 'manager',
    startedAt: t - 500, lastActivityAt: t - 500,
  });
  exitDemoMode();
  assert.equal(localStorage.getItem(STORAGE_KEYS.venueTitle), 'Real Cafe');
  assert.equal(pinLoginEnabled(), true);
  assert.equal(loadRoleSession(t), null); // PIN pad next, not manager view
  assert.equal(staffRestricted(t), true);
});

test('every PIN input in the app is masked (type=password)', () => {
  const root = join(__dirname, '..', '..', 'src');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.tsx')) files.push(path);
    }
  };
  walk(root);
  let pinInputs = 0;
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<input\b[\s\S]*?\/>/g)) {
      const tag = m[0];
      if (!/pin/i.test(tag)) continue;
      pinInputs++;
      assert.match(tag, /type="password"/, `${file}: unmasked PIN input: ${tag.slice(0, 160)}`);
    }
  }
  assert.ok(pinInputs >= 5, `expected PIN inputs to scan, found ${pinInputs}`);
});
