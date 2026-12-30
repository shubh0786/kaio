import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import {
  loadStaffMode, saveStaffMode, canAccessStaffView,
  hasManagerPin, setManagerPin, verifyManagerPin, removeManagerPin,
} from '../src/lib/staffMode';

test('staff mode persists, defaults off (manager app)', () => {
  localStorage.clear();
  assert.equal(loadStaffMode(), false);
  saveStaffMode(true);
  assert.equal(loadStaffMode(), true);
  saveStaffMode(false);
  assert.equal(loadStaffMode(), false);
});

test('legacy testing role migrates: staff stays staff, others become manager', () => {
  localStorage.clear();
  localStorage.setItem('kaio-test-role', 'hq');
  localStorage.setItem('kaio-test-role-pins-v1', '{}');
  assert.equal(loadStaffMode(), false);
  assert.equal(localStorage.getItem('kaio-test-role'), null);
  assert.equal(localStorage.getItem('kaio-test-role-pins-v1'), null);

  localStorage.clear();
  localStorage.setItem('kaio-test-role', 'staff');
  assert.equal(loadStaffMode(), true);
});

test('staff can reach checks, not manager tabs or HQ', () => {
  assert.equal(canAccessStaffView('staff-home'), true);
  assert.equal(canAccessStaffView('guided'), true);
  assert.equal(canAccessStaffView('daily-records'), true);
  assert.equal(canAccessStaffView('chomp'), true); // legacy alias
  assert.equal(canAccessStaffView('today'), false);
  assert.equal(canAccessStaffView('records'), false);
  assert.equal(canAccessStaffView('verify'), false);
  assert.equal(canAccessStaffView('settings'), false);
  assert.equal(canAccessStaffView('hq'), false);
  // Manager-only records: sickness/staff admin and customer complaints.
  assert.equal(canAccessStaffView('staff'), false);
  assert.equal(canAccessStaffView('complaints'), false);
});

test('optional manager PIN gates exiting staff mode', async () => {
  localStorage.clear();
  assert.equal(hasManagerPin(), false);
  assert.equal(await verifyManagerPin('0000'), true); // no PIN set
  assert.equal(await setManagerPin('12'), false); // invalid
  assert.equal(await setManagerPin('7391'), true);
  assert.equal(hasManagerPin(), true);
  assert.equal(await verifyManagerPin('7391'), true);
  assert.equal(await verifyManagerPin('9999'), false);
  removeManagerPin();
  assert.equal(hasManagerPin(), false);
});

/* ---- Phase 0 manager PIN PBKDF2 ---- */
test('manager PIN is stored as PBKDF2 with a crypto-random salt', async () => {
  const { installLocalStorageStub: install } = await import('./localStorageStub');
  const store = install();
  assert.equal(await setManagerPin('7391'), true);
  const rec = JSON.parse(store.getItem('kaio-manager-pin-v1') ?? '{}') as { salt: string; hash: string };
  assert.match(rec.hash, /^v2:pbkdf2-sha256:600000:[0-9a-f]{64}$/);
  assert.match(rec.salt, /^[0-9a-f]{32}$/);
  assert.equal(await verifyManagerPin('7391'), true);
  assert.equal(await verifyManagerPin('9999'), false);
});

test('legacy manager PIN verifies and is rehashed on entry', async () => {
  const { installLocalStorageStub: install } = await import('./localStorageStub');
  const { hashPin } = await import('../src/lib/pinAuth');
  const store = install();
  const salt = 'old-manager-salt';
  store.setItem('kaio-manager-pin-v1', JSON.stringify({ salt, hash: await hashPin('7391', salt) }));
  assert.equal(await verifyManagerPin('9999'), false);
  assert.equal(JSON.parse(store.getItem('kaio-manager-pin-v1') ?? '{}').hash, await hashPin('7391', salt));
  assert.equal(await verifyManagerPin('7391'), true);
  const rec = JSON.parse(store.getItem('kaio-manager-pin-v1') ?? '{}') as { salt: string; hash: string };
  assert.match(rec.hash, /^v2:pbkdf2-sha256:600000:[0-9a-f]{64}$/);
  assert.equal(await verifyManagerPin('7391'), true);
});
