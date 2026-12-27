import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub, LocalStorageStub } from './localStorageStub';
import {
  clearPinSession, getPinSession, hasPinFor, isWeakPin, listOrphanStaffPins,
  removeStaffPin, setPinSessionMinutes, setPinsEnabled, setStaffPin,
  signOffWithPin, startPinSession, verifyStaffPin,
} from '../src/lib/pinAuth';
import {
  hasManagerPin, managerPinState, removeManagerPin, setManagerPin,
  verifyManagerPin,
} from '../src/lib/staffMode';
import {
  clearTodaysRecords, enterDemoMode, exitDemoMode, fullReset,
} from '../src/lib/demoMode';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

/**
 * Batch A identity items: M3 orphan PINs, M5 fail-closed PIN saves /
 * unreadable manager PIN / session clearing, M1 clear-today gate +
 * signed tombstone, L13 weak-PIN denylist.
 */

let local: LocalStorageStub;
const NOW = new Date('2026-12-27T10:00:00');
const TODAY = '2026-12-27';

beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
  clearPinSession();
});

function seedStaff(ids: string[]) {
  local.setItem(STORAGE_KEYS.staffList, JSON.stringify(
    ids.map((id) => ({ id, name: `Staff ${id}`, position: '', startDate: '', email: '', phone: '' })),
  ));
}

/** Storage stub whose writes to the named keys throw (quota-full device). */
class FailingStorage extends LocalStorageStub {
  constructor(private failKeys: Set<string>) { super(); }
  override setItem(key: string, value: string): void {
    if (this.failKeys.has(key)) throw new Error('QuotaExceededError');
    super.setItem(key, value);
  }
}

function installFailing(failKeys: string[]): FailingStorage {
  const stub = new FailingStorage(new Set(failKeys));
  (globalThis as { localStorage: unknown }).localStorage = stub;
  local = stub;
  return stub;
}

// ---- L13 weak-PIN denylist ----

test('L13: common/pattern PINs are weak, ordinary PINs are not', () => {
  for (const weak of ['1234', '1111', '0000', '9876', '1212', '1122', '2580', '2024', '7777', '2345', '6543']) {
    assert.equal(isWeakPin(weak), true, weak);
  }
  for (const ok of ['7391', '4820', '9153', '2608', '7319']) {
    assert.equal(isWeakPin(ok), false, ok);
  }
  assert.equal(isWeakPin('12'), false); // invalid is a separate check
});

test('L13: weak PINs are refused on staff and manager PIN set/change', async () => {
  seedStaff(['staff-1']);
  await assert.rejects(() => setStaffPin('staff-1', 'Aroha', '1234'), /too easy to guess/);
  assert.equal(hasPinFor('staff-1'), false);
  await setStaffPin('staff-1', 'Aroha', '7391');
  await assert.rejects(() => setStaffPin('staff-1', 'Aroha', '1111'), /too easy to guess/);
  // The previous PIN still verifies after a refused change.
  assert.equal(await verifyStaffPin('staff-1', '7391'), true);

  assert.equal(await setManagerPin('1234'), false);
  assert.equal(managerPinState(), 'unset');
  assert.equal(await setManagerPin('7391'), true);
  assert.equal(await setManagerPin('0000'), false);
  assert.equal(await verifyManagerPin('7391'), true);
});

// ---- M5 fail-closed PIN saves ----

test('M5: staff PIN save failure throws and stores nothing', async () => {
  installFailing([STORAGE_KEYS.staffPins]);
  seedStaff(['staff-1']);
  await assert.rejects(() => setStaffPin('staff-1', 'Aroha', '7391'), /could not be saved/);
  assert.equal(hasPinFor('staff-1'), false);
});

test('M5: manager PIN save failure returns false and stays unset', async () => {
  installFailing([STORAGE_KEYS.managerPin]);
  assert.equal(await setManagerPin('7391'), false);
  assert.equal(managerPinState(), 'unset');
  assert.equal(hasManagerPin(), false);
});

test('M5: PIN toggle/session-length save failures return false', () => {
  installFailing([STORAGE_KEYS.pinEnabled, STORAGE_KEYS.pinSessionMinutes]);
  assert.equal(setPinsEnabled(true), false);
  assert.equal(setPinSessionMinutes(60), false);
});

test('M5: PIN removal save failure returns false and the PIN remains', async () => {
  seedStaff(['staff-1']);
  await setStaffPin('staff-1', 'Aroha', '7391');
  const saved = local.getItem(STORAGE_KEYS.staffPins)!;
  installFailing([STORAGE_KEYS.staffPins]);
  // Restore the pre-existing PIN record into the failing store directly.
  LocalStorageStub.prototype.setItem.call(local, STORAGE_KEYS.staffPins, saved);
  seedStaff(['staff-1']);
  assert.equal(removeStaffPin('staff-1'), false);
  assert.equal(hasPinFor('staff-1'), true);
});

test('M5: unreadable manager PIN fails closed, unset stays unrestricted', async () => {
  assert.equal(managerPinState(), 'unset');
  assert.equal(await verifyManagerPin('7391'), true); // no PIN set

  local.setItem(STORAGE_KEYS.managerPin, '{corrupt');
  assert.equal(managerPinState(), 'unreadable');
  assert.equal(hasManagerPin(), true); // gates stay on
  assert.equal(await verifyManagerPin('7391'), false);

  local.setItem(STORAGE_KEYS.managerPin, JSON.stringify({ salt: 42 }));
  assert.equal(managerPinState(), 'unreadable');
  assert.equal(await verifyManagerPin('7391'), false);

  // Recovery path: changing/removing it from Settings works again.
  assert.equal(await setManagerPin('7391'), true);
  assert.equal(managerPinState(), 'set');
  assert.equal(await verifyManagerPin('7391'), true);
  assert.equal(removeManagerPin(), true);
  assert.equal(managerPinState(), 'unset');
});

// ---- M3 orphan PINs ----

test('M3: orphan PIN is listed, never verifies, holds no session, revokes', async () => {
  seedStaff(['staff-1', 'ghost']);
  await setStaffPin('staff-1', 'Aroha', '7391');
  await setStaffPin('ghost', 'Former Staff', '4820');
  setPinsEnabled(true);
  // Staff member deleted without PIN cleanup (pre-fix orphan).
  seedStaff(['staff-1']);

  const orphans = listOrphanStaffPins('Recorder');
  assert.deepEqual(orphans.map((p) => p.staffId), ['ghost']);
  assert.equal(await verifyStaffPin('ghost', '4820'), false);
  assert.equal(await signOffWithPin('ghost', '4820'), null);
  startPinSession('ghost', 'Former Staff');
  assert.equal(getPinSession(), null);

  // Current staff are unaffected.
  assert.equal(await verifyStaffPin('staff-1', '7391'), true);
  assert.deepEqual(listOrphanStaffPins('Recorder').map((p) => p.staffId), ['ghost']);

  // Revoke path (PinSettings orphan list) removes it for good.
  assert.equal(removeStaffPin('ghost'), true);
  assert.equal(hasPinFor('ghost'), false);
  assert.deepEqual(listOrphanStaffPins('Recorder'), []);
});

test('M3: setting a PIN for a non-staff id is refused when a staff list exists', async () => {
  seedStaff(['staff-1']);
  await assert.rejects(() => setStaffPin('ghost', 'Former Staff', '4820'), /no longer in the staff list/);
  assert.equal(hasPinFor('ghost'), false);
});

test('M3: recorder-fallback PIN is not an orphan while the staff list is empty', async () => {
  await setStaffPin('recorder', 'Shubh', '7391');
  setPinsEnabled(true);
  assert.deepEqual(listOrphanStaffPins('Shubh'), []);
  assert.equal(await verifyStaffPin('recorder', '7391'), true);
});

// ---- M5 session clearing on demo/reset transitions ----

async function signedInSession(nowMs: number = Date.now()) {
  seedStaff(['staff-1']);
  await setStaffPin('staff-1', 'Aroha', '7391');
  setPinsEnabled(true);
  const stamp = await signOffWithPin('staff-1', '7391', nowMs);
  assert.equal(stamp?.signed, true);
  assert.ok(getPinSession(nowMs));
}

test('M5: entering and exiting demo clears the PIN session', async () => {
  local.setItem(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  await signedInSession();
  enterDemoMode(NOW);
  assert.equal(getPinSession(), null);

  // A session opened inside demo must not survive the restore either.
  seedStaff(['demo-s-1']);
  await setStaffPin('demo-s-1', 'Demo Staff', '7391');
  setPinsEnabled(true);
  await signOffWithPin('demo-s-1', '7391');
  assert.ok(getPinSession());
  exitDemoMode();
  assert.equal(getPinSession(), null);
});

test('M5: full reset clears the PIN session', async () => {
  await signedInSession();
  fullReset();
  assert.equal(getPinSession(), null);
  assert.equal(hasPinFor('staff-1'), false);
});

// ---- M1 clear-today gate + signed tombstone ----

function seedTodayRecord() {
  local.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([
    { unitId: 'u1', date: TODAY, temperature: '3.0', recorder: 'Shubh' },
    { unitId: 'u1', date: '2026-12-26', temperature: '3.1', recorder: 'Shubh' },
  ]));
  local.setItem(STORAGE_KEYS.recorder, 'Shubh');
}

function auditEntries() {
  return JSON.parse(local.getItem(STORAGE_KEYS.auditTrail) ?? '[]');
}

test('M1: clear-today is blocked without manager PIN verification', async () => {
  seedTodayRecord();
  assert.equal(await setManagerPin('7391'), true);
  assert.throws(() => clearTodaysRecords(NOW), /manager PIN/);
  // Nothing was removed.
  assert.equal(JSON.parse(local.getItem(STORAGE_KEYS.tempRecords)!).length, 2);

  const { removed, tombstoneSaved } = clearTodaysRecords(NOW, { managerPinVerified: true });
  assert.equal(removed, 1);
  assert.equal(tombstoneSaved, true);
  const [tombstone] = auditEntries();
  assert.equal(tombstone.refId, `clear-today-${TODAY}`);
  assert.match(tombstone.detail, /Manager PIN verified/);
});

test('M1/M5: unreadable manager PIN blocks clear-today outright', () => {
  seedTodayRecord();
  local.setItem(STORAGE_KEYS.managerPin, '{corrupt');
  assert.throws(
    () => clearTodaysRecords(NOW, { managerPinVerified: true }),
    /could not be read/,
  );
  assert.equal(JSON.parse(local.getItem(STORAGE_KEYS.tempRecords)!).length, 2);
});

test('M1: tombstone is signed from the live PIN session', async () => {
  seedTodayRecord();
  await signedInSession(NOW.getTime());
  const { removed } = clearTodaysRecords(NOW);
  assert.equal(removed, 1);
  const [tombstone] = auditEntries();
  assert.equal(tombstone.who, 'Aroha');
  assert.equal(tombstone.signed, true);
});

test('M1: without a session or manager PIN the tombstone is unsigned recorder', () => {
  seedTodayRecord();
  const { removed } = clearTodaysRecords(NOW);
  assert.equal(removed, 1);
  const [tombstone] = auditEntries();
  assert.equal(tombstone.who, 'Shubh');
  assert.equal(tombstone.signed, false);
});
