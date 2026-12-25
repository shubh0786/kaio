import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPinFailure,
  getPinLockoutRemainingMs,
  pinLockoutMessage,
  pinLockoutMs,
  pinLockoutRemainingMs,
  resetPinThrottle,
  setPinsEnabled,
  setStaffPin,
  signOffWithPin,
  staffPinScope,
  verifyStaffPin,
} from '../src/lib/pinAuth';
import { setManagerPin, verifyManagerPin } from '../src/lib/staffMode';
import { installLocalStorageStub } from './localStorageStub';

const T0 = Date.parse('2026-12-26T08:00:00.000Z');
const SEC = 1000;

beforeEach(async () => {
  installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = installLocalStorageStub();
  await setStaffPin('staff-1', 'Aroha', '1234');
  setPinsEnabled(true);
});

test('lockout schedule: free for 4 failures, then 30s doubling capped at 5 minutes', () => {
  assert.equal(pinLockoutMs(0), 0);
  assert.equal(pinLockoutMs(4), 0);
  assert.equal(pinLockoutMs(5), 30 * SEC);
  assert.equal(pinLockoutMs(6), 60 * SEC);
  assert.equal(pinLockoutMs(7), 120 * SEC);
  assert.equal(pinLockoutMs(8), 240 * SEC);
  assert.equal(pinLockoutMs(9), 300 * SEC);
  assert.equal(pinLockoutMs(50), 300 * SEC);
});

test('applyPinFailure counts up and stamps the lockout window', () => {
  let state = { failures: 0, lockedUntil: 0 };
  for (let i = 0; i < 4; i++) state = applyPinFailure(state, T0);
  assert.deepEqual(state, { failures: 4, lockedUntil: 0 });
  state = applyPinFailure(state, T0);
  assert.equal(state.failures, 5);
  assert.equal(pinLockoutRemainingMs(state, T0), 30 * SEC);
  assert.equal(pinLockoutRemainingMs(state, T0 + 30 * SEC), 0);
});

test('lockout message is user-ready', () => {
  assert.equal(pinLockoutMessage(30 * SEC), 'Too many wrong PINs. Try again in 30 seconds.');
  assert.equal(pinLockoutMessage(61 * SEC), 'Too many wrong PINs. Try again in 2 minutes.');
  assert.equal(pinLockoutMessage(500), 'Too many wrong PINs. Try again in 1 second.');
});

test('staff PIN locks after 5 wrong tries, even for the correct PIN, then recovers', async () => {
  for (let i = 0; i < 5; i++) {
    assert.equal(await verifyStaffPin('staff-1', '0000', T0), false);
  }
  assert.equal(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0), 30 * SEC);
  // Correct PIN is refused during the lockout...
  assert.equal(await verifyStaffPin('staff-1', '1234', T0 + 10 * SEC), false);
  assert.equal(await signOffWithPin('staff-1', '1234', T0 + 10 * SEC), null);
  // ...and works once it expires, resetting the count.
  const stamp = await signOffWithPin('staff-1', '1234', T0 + 31 * SEC);
  assert.equal(stamp?.signed, true);
  assert.equal(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0 + 31 * SEC), 0);
  // Count really reset: one wrong PIN does not re-lock.
  assert.equal(await verifyStaffPin('staff-1', '0000', T0 + 32 * SEC), false);
  assert.equal(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0 + 32 * SEC), 0);
});

test('success before lockout resets the failure count', async () => {
  for (let i = 0; i < 4; i++) await verifyStaffPin('staff-1', '0000', T0);
  assert.equal(await verifyStaffPin('staff-1', '1234', T0), true);
  for (let i = 0; i < 4; i++) await verifyStaffPin('staff-1', '0000', T0);
  assert.equal(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0), 0);
});

test('lockout is per staff member and cleared by setting a fresh PIN', async () => {
  await setStaffPin('staff-2', 'Ben', '9876');
  for (let i = 0; i < 5; i++) await verifyStaffPin('staff-1', '0000', T0);
  assert.ok(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0) > 0);
  assert.equal(await verifyStaffPin('staff-2', '9876', T0), true);

  await setStaffPin('staff-1', 'Aroha', '5555');
  assert.equal(getPinLockoutRemainingMs(staffPinScope('staff-1'), T0), 0);
  assert.equal(await verifyStaffPin('staff-1', '5555', T0), true);
});

test('manager PIN throttles the same way and recovers after expiry', async () => {
  await setManagerPin('1234');
  for (let i = 0; i < 5; i++) {
    assert.equal(await verifyManagerPin('9999', T0), false);
  }
  assert.equal(await verifyManagerPin('1234', T0 + 5 * SEC), false);
  assert.equal(await verifyManagerPin('1234', T0 + 31 * SEC), true);
  // Reset on success: a single wrong PIN does not re-lock.
  assert.equal(await verifyManagerPin('9999', T0 + 32 * SEC), false);
  assert.equal(await verifyManagerPin('1234', T0 + 32 * SEC), true);
});

test('resetPinThrottle clears a lockout immediately', async () => {
  for (let i = 0; i < 5; i++) await verifyStaffPin('staff-1', '0000', T0);
  resetPinThrottle(staffPinScope('staff-1'));
  assert.equal(await verifyStaffPin('staff-1', '1234', T0), true);
});
