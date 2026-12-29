import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import { createPinHash, getPinLockoutRemainingMs, MANAGER_PIN_SCOPE, setStaffPin } from '../src/lib/pinAuth';
import { setManagerPin, verifyManagerPin } from '../src/lib/staffMode';
import { loginWithPin, LOGIN_PIN_SCOPE } from '../src/lib/roles';
import { save } from '../src/lib/storage';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

beforeEach(() => {
  installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = installLocalStorageStub();
  save(STORAGE_KEYS.staffList, [
    { id: 'staff-1', name: 'Aroha' },
    { id: 'staff-2', name: 'Ben' },
  ]);
});

test('duplicate PIN refused for another staff member and for manager PIN', async () => {
  await setStaffPin('staff-1', 'Aroha', '7391');
  await assert.rejects(() => setStaffPin('staff-2', 'Ben', '7391'), /already used by someone else/);
  assert.equal(await setManagerPin('7391'), false);
  // Same person re-setting their own PIN is fine.
  await setStaffPin('staff-1', 'Aroha', '7391');
});

test('legacy duplicate PIN cannot sign in as the first person', async () => {
  const a = await createPinHash('7391');
  const b = await createPinHash('7391');
  save('kaio-staff-pins-v1', [
    { staffId: 'staff-1', staffName: 'Aroha', ...a, updatedAt: '' },
    { staffId: 'staff-2', staffName: 'Ben', ...b, updatedAt: '' },
  ]);
  const r = await loginWithPin('7391');
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.message, /shared by more than one person/);
});

test('login typos throttle the pad only, not the manager PIN', async () => {
  await setManagerPin('4820');
  for (let i = 0; i < 5; i++) await loginWithPin('7391');
  assert.ok(getPinLockoutRemainingMs(LOGIN_PIN_SCOPE) > 0);
  assert.equal(getPinLockoutRemainingMs(MANAGER_PIN_SCOPE), 0);
  assert.equal(await verifyManagerPin('4820'), true);
});
