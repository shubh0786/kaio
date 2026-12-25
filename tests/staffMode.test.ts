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
  assert.equal(canAccessStaffView('chomp'), true);
  assert.equal(canAccessStaffView('today'), false);
  assert.equal(canAccessStaffView('records'), false);
  assert.equal(canAccessStaffView('verify'), false);
  assert.equal(canAccessStaffView('settings'), false);
  assert.equal(canAccessStaffView('hq'), false);
});

test('optional manager PIN gates exiting staff mode', async () => {
  localStorage.clear();
  assert.equal(hasManagerPin(), false);
  assert.equal(await verifyManagerPin('0000'), true); // no PIN set
  assert.equal(await setManagerPin('12'), false); // invalid
  assert.equal(await setManagerPin('1234'), true);
  assert.equal(hasManagerPin(), true);
  assert.equal(await verifyManagerPin('1234'), true);
  assert.equal(await verifyManagerPin('9999'), false);
  removeManagerPin();
  assert.equal(hasManagerPin(), false);
});
