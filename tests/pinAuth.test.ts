import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIN_SESSION_KEY,
  clearPinSession,
  getPinSession,
  pinSessionMinutes,
  pinSessionSignOff,
  removeStaffPin,
  setPinSessionMinutes,
  setPinsEnabled,
  setStaffPin,
  signOffWithPin,
  startPinSession,
} from '../src/lib/pinAuth';
import { installLocalStorageStub, LocalStorageStub } from './localStorageStub';

let local: LocalStorageStub;
let sessionStore: LocalStorageStub;
const T0 = Date.parse('2026-12-25T08:00:00.000Z');
const MIN = 60_000;

beforeEach(async () => {
  local = installLocalStorageStub();
  sessionStore = new LocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = sessionStore;
  clearPinSession();
  await setStaffPin('staff-1', 'Aroha', '7391');
  await setStaffPin('staff-2', 'Ben', '4820');
  setPinsEnabled(true);
});

test('default window is 30 minutes; invalid stored values fall back to it', () => {
  assert.equal(pinSessionMinutes(), 30);
  local.setItem('kaio-pin-session-minutes', '999');
  assert.equal(pinSessionMinutes(), 30);
  setPinSessionMinutes(60);
  assert.equal(pinSessionMinutes(), 60);
  assert.equal(local.getItem('kaio-pin-session-minutes'), '60');
});

test('correct PIN opens a session in sessionStorage only, never localStorage', async () => {
  const stamp = await signOffWithPin('staff-1', '7391', T0);
  assert.deepEqual(stamp, {
    staffName: 'Aroha',
    signed: true,
    signedAt: new Date(T0).toISOString(),
  });
  assert.ok(sessionStore.getItem(PIN_SESSION_KEY));
  assert.equal(local.getItem(PIN_SESSION_KEY), null);
  // Session holds no PIN material.
  assert.ok(!sessionStore.getItem(PIN_SESSION_KEY)!.includes('7391'));
  assert.equal(getPinSession(T0)?.staffName, 'Aroha');
});

test('wrong PIN signs nothing and opens no session', async () => {
  assert.equal(await signOffWithPin('staff-1', '0000', T0), null);
  assert.equal(getPinSession(T0), null);
  assert.equal(pinSessionSignOff(T0), null);
});

test('session is reused with a fresh stamp and slides on each use', async () => {
  await signOffWithPin('staff-1', '7391', T0);
  // Peek does not extend the window.
  assert.equal(getPinSession(T0 + 29 * MIN)?.lastActivityAt, T0);
  // Reuse at +29 min: fresh signedAt, window slides from there...
  const reused = pinSessionSignOff(T0 + 29 * MIN);
  assert.equal(reused?.staffName, 'Aroha');
  assert.equal(reused?.signed, true);
  assert.equal(reused?.signedAt, new Date(T0 + 29 * MIN).toISOString());
  // ...so +58 min from entry is still live, but 31 idle minutes is not.
  assert.ok(pinSessionSignOff(T0 + 58 * MIN));
  assert.equal(pinSessionSignOff(T0 + 89 * MIN), null);
  // Expired session is cleared, not just ignored.
  assert.equal(sessionStore.getItem(PIN_SESSION_KEY), null);
  assert.equal(getPinSession(T0 + 89 * MIN), null);
});

test('lock ends the session immediately (handover/logout)', async () => {
  await signOffWithPin('staff-1', '7391', T0);
  clearPinSession();
  assert.equal(getPinSession(T0 + MIN), null);
  assert.equal(pinSessionSignOff(T0 + MIN), null);
});

test('"ask every time" (0) stores no session and locks an existing one', async () => {
  await signOffWithPin('staff-1', '7391', T0);
  setPinSessionMinutes(0);
  assert.equal(getPinSession(T0 + MIN), null);
  const stamp = await signOffWithPin('staff-1', '7391', T0 + 2 * MIN);
  assert.equal(stamp?.signed, true); // this record still signs
  assert.equal(sessionStore.getItem(PIN_SESSION_KEY), null); // but nothing is kept
  assert.equal(pinSessionSignOff(T0 + 3 * MIN), null);
});

test('shorter configured window applies to an existing session', async () => {
  setPinSessionMinutes(240);
  await signOffWithPin('staff-1', '7391', T0);
  setPinSessionMinutes(15);
  assert.ok(getPinSession(T0 + 14 * MIN));
  assert.equal(getPinSession(T0 + 16 * MIN), null);
});

test('turning PIN sign-off off, removing or changing the PIN locks the session', async () => {
  await signOffWithPin('staff-1', '7391', T0);
  setPinsEnabled(false);
  assert.equal(getPinSession(T0 + MIN), null);

  setPinsEnabled(true);
  await signOffWithPin('staff-1', '7391', T0);
  await setStaffPin('staff-1', 'Aroha', '9153'); // changed PIN
  assert.equal(getPinSession(T0 + MIN), null);

  await signOffWithPin('staff-1', '9153', T0);
  removeStaffPin('staff-1');
  assert.equal(getPinSession(T0 + MIN), null);
});

test("another staff member's PIN change does not lock the session", async () => {
  await signOffWithPin('staff-1', '7391', T0);
  await setStaffPin('staff-2', 'Ben', '2608');
  assert.equal(getPinSession(T0 + MIN)?.staffName, 'Aroha');
});

test('corrupt, unknown-staff and clock-skewed sessions are cleared', () => {
  sessionStore.setItem(PIN_SESSION_KEY, '{broken');
  assert.equal(getPinSession(T0), null);

  startPinSession('ghost', 'Ghost', T0);
  assert.equal(getPinSession(T0 + MIN), null);
  assert.equal(sessionStore.getItem(PIN_SESSION_KEY), null);

  startPinSession('staff-1', 'Aroha', T0 + 60 * MIN); // from the future
  assert.equal(getPinSession(T0), null);
  assert.equal(sessionStore.getItem(PIN_SESSION_KEY), null);
});

/* ---- Phase 0 PBKDF2 PIN hashing ---- */
import {
  createPinHash,
  hashPin,
  listStaffPins,
  verifyPinHash,
  verifyStaffPin,
  PIN_PBKDF2_ITERATIONS,
} from '../src/lib/pinAuth';

test('new PINs are stored as versioned PBKDF2 (~600k), never legacy SHA-256', async () => {
  assert.equal(PIN_PBKDF2_ITERATIONS, 600_000);
  const rec = listStaffPins().find((p) => p.staffId === 'staff-1');
  assert.ok(rec);
  assert.match(rec.hash, /^v2:pbkdf2-sha256:600000:[0-9a-f]{64}$/);
  assert.match(rec.salt, /^[0-9a-f]{32}$/); // 128-bit crypto-random salt
  assert.equal((await verifyPinHash('7391', rec.salt, rec.hash)).ok, true);
  assert.equal((await verifyPinHash('7392', rec.salt, rec.hash)).ok, false);
  // Same PIN, fresh salt -> different hash.
  const a = await createPinHash('7391');
  const b = await createPinHash('7391');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
});

test('legacy SHA-256 PIN verifies once and is rehashed to PBKDF2 on entry', async () => {
  const salt = 'legacy-salt-123';
  const legacyHash = await hashPin('4820', salt);
  local.setItem('kaio-staff-pins-v1', JSON.stringify([
    { staffId: 'staff-2', staffName: 'Ben', salt, hash: legacyHash, updatedAt: '2026-01-01T00:00:00.000Z' },
  ]));
  // Wrong PIN: no rehash, legacy record untouched.
  assert.equal(await verifyStaffPin('staff-2', '9999', T0), false);
  assert.equal(listStaffPins()[0].hash, legacyHash);
  // Correct PIN: verifies and upgrades in place.
  assert.equal(await verifyStaffPin('staff-2', '4820', T0), true);
  const upgraded = listStaffPins()[0];
  assert.match(upgraded.hash, /^v2:pbkdf2-sha256:600000:[0-9a-f]{64}$/);
  assert.notEqual(upgraded.salt, salt);
  // And the upgraded hash keeps verifying (wrong PIN still refused).
  assert.equal(await verifyStaffPin('staff-2', '4820', T0), true);
  assert.equal(await verifyStaffPin('staff-2', '4821', T0), false);
});

test('malformed or absurd stored PIN hashes never verify', async () => {
  assert.equal((await verifyPinHash('7391', 's', 'v2:pbkdf2-sha256:999999999:aa')).ok, false);
  assert.equal((await verifyPinHash('7391', 's', 'v2:pbkdf2-sha256:600000:not-hex')).ok, false);
  assert.equal((await verifyPinHash('7391', 's', 'garbage')).ok, false);
});
