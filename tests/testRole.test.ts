import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import {
  TEST_ROLES, DEFAULT_ROLE, loadTestRole, saveTestRole, canAccessView,
  roleMeta, setRolePin, verifyRolePin, removeRolePin, roleHasPin,
} from '../src/lib/testRole';

test('five roles with distinct homes', () => {
  assert.equal(TEST_ROLES.length, 5);
  assert.equal(roleMeta('hq').homeView, 'hq');
  assert.equal(roleMeta('staff').homeView, 'staff-home');
  assert.equal(roleMeta('verifier').homeView, 'verify');
  assert.equal(roleMeta('owner').homeView, 'today');
  assert.equal(roleMeta('manager').homeView, 'today');
});

test('role persists locally, defaults to manager', () => {
  localStorage.clear();
  assert.equal(loadTestRole(), DEFAULT_ROLE);
  saveTestRole('staff');
  assert.equal(loadTestRole(), 'staff');
  saveTestRole('hq');
  assert.equal(loadTestRole(), 'hq');
});

test('staff cannot reach manager tabs, verifier read-only pack only', () => {
  assert.equal(canAccessView('staff', 'guided'), true);
  assert.equal(canAccessView('staff', 'verify'), false);
  assert.equal(canAccessView('staff', 'records'), false);
  assert.equal(canAccessView('staff', 'hq'), false);
  assert.equal(canAccessView('verifier', 'verify'), true);
  assert.equal(canAccessView('verifier', 'today'), false);
  assert.equal(canAccessView('verifier', 'guided'), false);
  assert.equal(canAccessView('hq', 'hq'), true);
  assert.equal(canAccessView('hq', 'temps'), false);
  // Settings always reachable so testers can switch back
  for (const r of TEST_ROLES) assert.equal(canAccessView(r.id, 'settings'), true);
});

test('optional demo PIN per role', async () => {
  localStorage.clear();
  assert.equal(roleHasPin('hq'), false);
  assert.equal(await verifyRolePin('hq', '0000'), true); // no PIN set
  assert.equal(await setRolePin('hq', '12'), false); // invalid
  assert.equal(await setRolePin('hq', '1234'), true);
  assert.equal(roleHasPin('hq'), true);
  assert.equal(await verifyRolePin('hq', '1234'), true);
  assert.equal(await verifyRolePin('hq', '9999'), false);
  removeRolePin('hq');
  assert.equal(roleHasPin('hq'), false);
});
