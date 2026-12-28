import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendAudit,
  appendAuditChecked,
  auditTrailStatus,
  clearAuditWarningThrottle,
  listAuditTrail,
  livePinSessionWithinCap,
  revalidateSignOff,
  AUDIT_WARN_AT_ENTRIES,
  FRESH_PIN_STAMP_MAX_AGE_MS,
  MAX_AUDIT_ENTRIES,
  PIN_SESSION_ABSOLUTE_CAP_MS,
  type AuditEntry,
} from '../src/lib/auditTrail';
import { saveGridEntries } from '../src/lib/chillerGrid';
import {
  clearPinSession,
  getPinSession,
  setPinSessionMinutes,
  setPinsEnabled,
  setStaffPin,
  signOffWithPin,
  type SignOff,
} from '../src/lib/pinAuth';
import { toastStore } from '../src/lib/toast';
import { installLocalStorageStub, LocalStorageStub } from './localStorageStub';

/**
 * Batch B: M4 (staff lock/switch identity, Guided sign-off revalidation,
 * absolute session cap) and M14-lite (audit eviction warning/export
 * prompt, appendAudit save-result checks, chiller grid write order).
 */

let local: LocalStorageStub;
let sessionStore: LocalStorageStub;
const T0 = Date.parse('2026-12-27T08:00:00.000Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const AUDIT_KEY = 'kaio-audit-trail-v1';
const TEMP_RECORDS_KEY = 'cafe-tl-records';

const signed: SignOff = { staffName: 'Aroha', signed: true, signedAt: new Date(T0).toISOString() };

beforeEach(async () => {
  local = installLocalStorageStub();
  sessionStore = new LocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = sessionStore;
  clearPinSession();
  clearAuditWarningThrottle();
  toastStore.clear();
  await setStaffPin('staff-1', 'Aroha', '7392');
  await setStaffPin('staff-2', 'Ben', '9753');
  setPinsEnabled(true);
  setPinSessionMinutes(30);
});

// ---- M4: revalidation ----

test('M4 live session revalidates with a fresh stamp and slides', async () => {
  await signOffWithPin('staff-1', '7392', T0);
  const check = revalidateSignOff(signed, 'Recorder', { now: T0 + 10 * MIN });
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.via, 'session');
    assert.equal(check.signOff.staffName, 'Aroha');
    // Fresh signedAt, never the original PIN-entry stamp.
    assert.equal(check.signOff.signedAt, new Date(T0 + 10 * MIN).toISOString());
  }
  assert.equal(getPinSession(T0 + 10 * MIN)?.lastActivityAt, T0 + 10 * MIN);
});

test('M4 switched session identity wins over the captured stamp', async () => {
  await signOffWithPin('staff-2', '9753', T0);
  const check = revalidateSignOff(signed, 'Recorder', { now: T0 + MIN });
  assert.equal(check.ok, true);
  if (check.ok) assert.equal(check.signOff.staffName, 'Ben');
});

test('M4 expired session forces a fresh PIN instead of reusing the stamp', async () => {
  setPinSessionMinutes(15);
  await signOffWithPin('staff-1', '7392', T0);
  assert.equal(revalidateSignOff(signed, 'Recorder', { now: T0 + 14 * MIN }).ok, true);
  // 16 idle minutes after that last activity: expired.
  const check = revalidateSignOff(signed, 'Recorder', { now: T0 + 30 * MIN });
  assert.deepEqual(check, { ok: false, reason: 'pin-required' });
  assert.equal(getPinSession(T0 + 30 * MIN), null);
});

test('M4 lock (clearPinSession) forces a fresh PIN on the next save', async () => {
  await signOffWithPin('staff-1', '7392', T0);
  clearPinSession();
  assert.deepEqual(
    revalidateSignOff(signed, 'Recorder', { now: T0 + MIN }),
    { ok: false, reason: 'pin-required' },
  );
});

test('M4 PIN removal forces a fresh PIN even if the session was never cleared', async () => {
  await signOffWithPin('staff-1', '7392', T0);
  // Remove the PIN record directly, bypassing removeStaffPin's session clear.
  const pins = JSON.parse(local.getItem('kaio-staff-pins-v1')!) as { staffId: string }[];
  local.setItem('kaio-staff-pins-v1', JSON.stringify(pins.filter((p) => p.staffId !== 'staff-1')));
  assert.deepEqual(
    revalidateSignOff(signed, 'Recorder', { now: T0 + MIN }),
    { ok: false, reason: 'pin-required' },
  );
  assert.equal(getPinSession(T0 + MIN), null);
});

test('M4 absolute cap: active session still dies 4 hours after PIN entry', async () => {
  setPinSessionMinutes(240);
  await signOffWithPin('staff-1', '7392', T0);
  // Keep it active hourly — sliding expiry alone would keep this alive.
  for (const hours of [1, 2, 3]) {
    assert.equal(
      revalidateSignOff(signed, 'Recorder', { now: T0 + hours * HOUR }).ok,
      true,
      `+${hours}h should still sign`,
    );
  }
  assert.equal(PIN_SESSION_ABSOLUTE_CAP_MS, 4 * HOUR);
  // Exactly at the cap is the last valid instant; past it, cleared.
  assert.equal(revalidateSignOff(signed, 'Recorder', { now: T0 + 4 * HOUR }).ok, true);
  assert.deepEqual(
    revalidateSignOff(signed, 'Recorder', { now: T0 + 4 * HOUR + 1 }),
    { ok: false, reason: 'pin-required' },
  );
  assert.equal(getPinSession(T0 + 4 * HOUR + 1), null);
  assert.equal(livePinSessionWithinCap(T0 + 4 * HOUR + 2), null);
});

test('M4 ask-every-time: fresh stamp signs once, consumed/stale/removed does not', async () => {
  setPinSessionMinutes(0);
  const stamp = await signOffWithPin('staff-1', '7392', T0);
  assert.ok(stamp);
  const fresh = revalidateSignOff(stamp, 'Recorder', { now: T0 + MIN });
  assert.equal(fresh.ok, true);
  if (fresh.ok) assert.equal(fresh.via, 'fresh-stamp');
  // Consumed stamp (caller tracks this): next save asks again.
  assert.deepEqual(
    revalidateSignOff(stamp, 'Recorder', { now: T0 + MIN, allowFreshStamp: false }),
    { ok: false, reason: 'pin-required' },
  );
  // Sitting on the screen past the freshness bound: asks again.
  assert.deepEqual(
    revalidateSignOff(stamp, 'Recorder', { now: T0 + FRESH_PIN_STAMP_MAX_AGE_MS + 1 }),
    { ok: false, reason: 'pin-required' },
  );
  // PIN removed since entry: asks again.
  const pins = JSON.parse(local.getItem('kaio-staff-pins-v1')!) as { staffId: string }[];
  local.setItem('kaio-staff-pins-v1', JSON.stringify(pins.filter((p) => p.staffId !== 'staff-1')));
  assert.deepEqual(
    revalidateSignOff(stamp, 'Recorder', { now: T0 + MIN }),
    { ok: false, reason: 'pin-required' },
  );
});

test('M4 PINs off revalidates to an honest unsigned stamp', async () => {
  await signOffWithPin('staff-1', '7392', T0);
  setPinsEnabled(false);
  const check = revalidateSignOff(signed, 'Recorder', { now: T0 + MIN });
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.via, 'unsigned');
    assert.equal(check.signOff.signed, false);
    assert.equal(check.signOff.staffName, 'Recorder');
  }
});

// ---- M14-lite: audit append checks + eviction warning ----

function seedAudit(count: number) {
  const seed: AuditEntry[] = Array.from({ length: count }, (_, i) => ({
    id: `audit-seed-${i}`,
    at: '2026-01-01T00:00:00.000Z',
    who: 'Seed',
    signed: false,
    module: 'temps',
    refId: 'ref',
    action: 'create',
    detail: `seed ${i}`,
  }));
  local.setItem(AUDIT_KEY, JSON.stringify(seed));
}

test('M14 appendAuditChecked reports saved/count; appendAudit stays compatible', () => {
  const result = appendAuditChecked(signed, 'temps', 'fridge-1', 'create', 'Logged 3.5°C');
  assert.equal(result.saved, true);
  assert.equal(result.evicted, 0);
  assert.equal(result.count, 1);
  assert.equal(result.nearLimit, false);
  const entry = appendAudit(signed, 'temps', 'fridge-1', 'edit', 'Logged 3.6°C');
  assert.equal(entry.detail, 'Logged 3.6°C');
  assert.equal(listAuditTrail().length, 2);
  const status = auditTrailStatus();
  assert.equal(status.count, 2);
  assert.equal(status.max, MAX_AUDIT_ENTRIES);
  assert.equal(status.nearLimit, false);
  assert.equal(status.full, false);
  assert.equal(status.headSeq, 2);
  assert.match(status.headHash ?? '', /^[0-9a-f]{64}$/);
  assert.equal(status.evictedCount, 0);
});

test('M14 near-limit append warns with an export prompt before eviction', () => {
  seedAudit(AUDIT_WARN_AT_ENTRIES - 1);
  const result = appendAuditChecked(signed, 'temps', 'ref', 'create', 'nearly full');
  assert.equal(result.saved, true);
  assert.equal(result.count, AUDIT_WARN_AT_ENTRIES);
  assert.equal(result.nearLimit, true);
  assert.equal(result.evicted, 0);
  const messages = toastStore.getToasts().map((t) => t.message);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /nearly full/);
  assert.match(messages[0], /backup export/);
  toastStore.clear();
});

test('M14 eviction is reported and warned, not silent', () => {
  seedAudit(MAX_AUDIT_ENTRIES);
  const result = appendAuditChecked(signed, 'temps', 'ref', 'delete', 'newest');
  assert.equal(result.saved, true);
  assert.equal(result.evicted, 1);
  assert.equal(result.count, MAX_AUDIT_ENTRIES);
  const all = listAuditTrail();
  assert.equal(all.length, MAX_AUDIT_ENTRIES);
  assert.equal(all[0].detail, 'newest');
  assert.ok(!all.some((e) => e.detail === `seed ${MAX_AUDIT_ENTRIES - 1}`));
  const messages = toastStore.getToasts().map((t) => t.message);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Audit history is full/);
  assert.match(messages[0], /backup export/);
  toastStore.clear();
});

test('M14 audit save failure is reported and surfaced, trail unchanged', () => {
  appendAuditChecked(signed, 'temps', 'ref', 'create', 'kept');
  const realSet = local.setItem.bind(local);
  local.setItem = (key: string, value: string) => {
    if (key === AUDIT_KEY) throw new Error('QuotaExceededError');
    realSet(key, value);
  };
  const result = appendAuditChecked(signed, 'temps', 'ref', 'delete', 'lost');
  assert.equal(result.saved, false);
  assert.equal(result.count, 1);
  assert.deepEqual(listAuditTrail().map((e) => e.detail), ['kept']);
  const messages = toastStore.getToasts().map((t) => t.message);
  assert.ok(messages.some((m) => /Audit history could not be saved/.test(m)));
  toastStore.clear();
});

// ---- M14-lite: chiller grid write order ----

const fridge = { id: 'fridge-1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 };

test('M14 grid saves records before audit and reports both persisted', () => {
  const writeOrder: string[] = [];
  const realSet = local.setItem.bind(local);
  local.setItem = (key: string, value: string) => {
    writeOrder.push(key);
    realSet(key, value);
  };
  const result = saveGridEntries([{ unit: fridge, temperature: 3.5 }], '2026-12-27', signed);
  assert.equal(result.persisted, true);
  assert.equal(result.auditPersisted, true);
  assert.equal(result.saved.length, 1);
  assert.equal(result.failed.length, 0);
  assert.ok(writeOrder.indexOf(TEMP_RECORDS_KEY) < writeOrder.indexOf(AUDIT_KEY));
  const records = JSON.parse(local.getItem(TEMP_RECORDS_KEY)!) as { temperature: string }[];
  assert.equal(records[0].temperature, '3.5');
  assert.equal(listAuditTrail().length, 1);
});

test('M14 grid record-save failure writes no audit and claims nothing saved', () => {
  const realSet = local.setItem.bind(local);
  local.setItem = (key: string, value: string) => {
    if (key === TEMP_RECORDS_KEY) throw new Error('QuotaExceededError');
    realSet(key, value);
  };
  const result = saveGridEntries([{ unit: fridge, temperature: 3.5 }], '2026-12-27', signed);
  assert.equal(result.persisted, false);
  assert.deepEqual(result.saved, []);
  assert.deepEqual(result.failed, []);
  assert.equal(listAuditTrail().length, 0);
  assert.equal(local.getItem(TEMP_RECORDS_KEY), null);
  const messages = toastStore.getToasts().map((t) => t.message);
  assert.ok(messages.some((m) => /Temperatures could not be saved/.test(m)));
  toastStore.clear();
});

test('M14 grid audit-save failure keeps the record and reports auditPersisted false', () => {
  const realSet = local.setItem.bind(local);
  local.setItem = (key: string, value: string) => {
    if (key === AUDIT_KEY) throw new Error('QuotaExceededError');
    realSet(key, value);
  };
  const result = saveGridEntries([{ unit: fridge, temperature: 9.1 }], '2026-12-27', signed);
  assert.equal(result.persisted, true);
  assert.equal(result.auditPersisted, false);
  // Out-of-range still routes to corrective action.
  assert.equal(result.failed.length, 1);
  const records = JSON.parse(local.getItem(TEMP_RECORDS_KEY)!) as { temperature: string }[];
  assert.equal(records[0].temperature, '9.1');
  assert.equal(listAuditTrail().length, 0);
  toastStore.clear();
});
