import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  DEMO_SNAPSHOT_KEY, DEMO_VENUE_NAME, clearTodaysRecords, enterDemoMode,
  exitDemoMode, fullReset, hasDemoSnapshot, hasOrphanedDemoSnapshot, isDemoVenueActive,
} from '../src/lib/demoMode';
import { loadGuidedQueue } from '../src/lib/guidedQueue';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

const NOW = new Date('2026-12-25T20:57:00');

function seedReal() {
  const stub = installLocalStorageStub();
  stub.setItem(STORAGE_KEYS.venueTitle, 'Majestic Cafe');
  stub.setItem(STORAGE_KEYS.recorder, 'Shubh');
  stub.setItem(STORAGE_KEYS.setupComplete, '1');
  stub.setItem(STORAGE_KEYS.tempUnits, JSON.stringify([{ id: 'real-1', name: 'Real Fridge', minTemp: 0, maxTemp: 5 }]));
  stub.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([
    { unitId: 'real-1', date: '2026-12-25', temperature: '3.0', recorder: 'Shubh' },
    { unitId: 'real-1', date: '2026-12-24', temperature: '3.2', recorder: 'Shubh' },
  ]));
  stub.setItem('other-app-key', 'keep-me');
  return stub;
}

function allEntries(stub: ReturnType<typeof installLocalStorageStub>) {
  const out: Record<string, string> = {};
  for (let i = 0; i < stub.length; i++) {
    const k = stub.key(i)!;
    out[k] = stub.getItem(k)!;
  }
  return out;
}

test('enter demo seeds due demo venue; exit restores real data exactly', () => {
  const stub = seedReal();
  const before = allEntries(stub);

  enterDemoMode(NOW);
  assert.equal(isDemoVenueActive(), true);
  assert.equal(stub.getItem(STORAGE_KEYS.venueTitle), DEMO_VENUE_NAME);
  const units = JSON.parse(stub.getItem(STORAGE_KEYS.tempUnits)!);
  assert.equal(units.length, 8);
  // Guided queue ready: today's temps due.
  const { queue } = loadGuidedQueue({ now: NOW });
  assert.ok(queue.items.some((i) => i.kind === 'temp'), 'demo temps due in guided queue');
  // Mutate demo data: add + delete keys.
  stub.setItem(STORAGE_KEYS.tempRecords, '[]');
  stub.setItem('kaio-brand-new', '"x"');
  stub.removeItem(STORAGE_KEYS.recorder);

  exitDemoMode();
  assert.equal(hasDemoSnapshot(), false);
  assert.deepEqual(allEntries(stub), before);
});

test('enter demo twice is refused without touching snapshot', () => {
  const stub = seedReal();
  enterDemoMode(NOW);
  const snapshotBefore = stub.getItem(DEMO_SNAPSHOT_KEY);
  assert.throws(() => enterDemoMode(NOW), /already on/);
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);
  exitDemoMode();
  assert.equal(isDemoVenueActive(), false);
});

test('H5: enter demo with orphaned snapshot is refused, snapshot and current data intact', () => {
  const stub = seedReal();
  const realBefore = allEntries(stub);
  enterDemoMode(NOW);
  const snapshotBefore = stub.getItem(DEMO_SNAPSHOT_KEY);
  // Simulate restore-in-demo orphaning: demo flag cleared, venue renamed.
  stub.removeItem(STORAGE_KEYS.demoMode);
  stub.setItem(STORAGE_KEYS.venueTitle, 'Restored Venue');
  assert.equal(isDemoVenueActive(), false);
  assert.equal(hasDemoSnapshot(), true);
  assert.equal(hasOrphanedDemoSnapshot(), true);
  const currentBefore = allEntries(stub);

  assert.throws(() => enterDemoMode(NOW), /snapshot of your real data/);
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);
  assert.deepEqual(allEntries(stub), currentBefore);

  // Exit still works from the orphaned state and restores real data.
  exitDemoMode();
  assert.deepEqual(allEntries(stub), realBefore);
});

test('H5: exit works after venue rename during demo', () => {
  const stub = seedReal();
  const realBefore = allEntries(stub);
  enterDemoMode(NOW);
  stub.setItem(STORAGE_KEYS.venueTitle, 'Renamed Demo Venue');
  exitDemoMode();
  assert.deepEqual(allEntries(stub), realBefore);
});

test('exit without snapshot throws and changes nothing', () => {
  const stub = seedReal();
  const before = allEntries(stub);
  assert.throws(() => exitDemoMode(), /No demo snapshot/);
  assert.deepEqual(allEntries(stub), before);
});

test('clear today removes only today-dated records', () => {
  const stub = seedReal();
  stub.setItem(STORAGE_KEYS.diaryChecks, JSON.stringify({
    '2026-12-25': { openingChecks: [true], closingChecks: [] },
    '2026-12-24': { openingChecks: [true], closingChecks: [true] },
  }));
  stub.setItem(STORAGE_KEYS.cleaningLog, JSON.stringify([
    { date: '2026-12-25', task: 'Benches' },
    { date: '2026-12-24', task: 'Floors' },
  ]));
  stub.setItem(STORAGE_KEYS.correctiveActions, JSON.stringify([
    { id: 'ca-1', date: '2026-12-25' },
  ]));
  stub.setItem(STORAGE_KEYS.auditTrail, JSON.stringify([
    { at: '2026-12-25T09:00:00.000Z', kind: 'temperature' },
    { at: '2026-12-24T09:00:00.000Z', kind: 'temperature' },
  ]));

  const { removed } = clearTodaysRecords(NOW);
  // Audit entries are not removed or counted (M1).
  assert.equal(removed, 4);
  const temps = JSON.parse(stub.getItem(STORAGE_KEYS.tempRecords)!);
  assert.deepEqual(temps.map((t: { date: string }) => t.date), ['2026-12-24']);
  assert.deepEqual(Object.keys(JSON.parse(stub.getItem(STORAGE_KEYS.diaryChecks)!)), ['2026-12-24']);
  // Both audit entries kept, tombstone prepended recording the clear.
  const audit = JSON.parse(stub.getItem(STORAGE_KEYS.auditTrail)!);
  assert.equal(audit.length, 4); // tombstone + 2 kept + chain checkpoint
  assert.equal(audit[3].kind, 'checkpoint');
  assert.equal(audit[0].seq, 1); // tombstone is hash-chained
  assert.equal(audit[0].refId, 'clear-today-2026-12-25');
  assert.match(audit[0].detail, /removed 4 records dated 2026-12-25/);
  assert.deepEqual(audit.slice(1, 3).map((e: { at: string }) => e.at), [
    '2026-12-25T09:00:00.000Z',
    '2026-12-24T09:00:00.000Z',
  ]);
  // Setup/units/staff untouched.
  assert.equal(stub.getItem(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.ok(stub.getItem(STORAGE_KEYS.tempUnits));
});

test('H5: clear today in demo clears demo data only, snapshot intact', () => {
  const stub = seedReal();
  const realBefore = allEntries(stub);
  enterDemoMode(NOW);
  const snapshotBefore = stub.getItem(DEMO_SNAPSHOT_KEY);
  stub.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([
    { unitId: 'demo-1', date: '2026-12-25', temperature: '3.5', recorder: 'Demo Staff' },
  ]));

  const { removed } = clearTodaysRecords(NOW);
  assert.equal(removed, 1);
  assert.deepEqual(JSON.parse(stub.getItem(STORAGE_KEYS.tempRecords)!), []);
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);

  exitDemoMode();
  assert.deepEqual(allEntries(stub), realBefore);
});

test('full reset outside demo clears Kaio keys, keeps other apps', () => {
  const stub = seedReal();
  fullReset();
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), null);
  assert.equal(stub.getItem(STORAGE_KEYS.venueTitle), null);
  assert.equal(stub.getItem(STORAGE_KEYS.tempRecords), null);
  assert.equal(stub.getItem('other-app-key'), 'keep-me');
});

test('H5: full reset in demo is refused, snapshot preserved, real data restorable', () => {
  const stub = seedReal();
  const realBefore = allEntries(stub);
  enterDemoMode(NOW);
  const snapshotBefore = stub.getItem(DEMO_SNAPSHOT_KEY);
  const demoBefore = allEntries(stub);

  assert.throws(() => fullReset(), /Full reset was not done/);
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);
  assert.deepEqual(allEntries(stub), demoBefore);

  exitDemoMode();
  assert.deepEqual(allEntries(stub), realBefore);
});

test('H5: full reset with orphaned snapshot is refused too', () => {
  const stub = seedReal();
  enterDemoMode(NOW);
  const snapshotBefore = stub.getItem(DEMO_SNAPSHOT_KEY);
  stub.removeItem(STORAGE_KEYS.demoMode);
  assert.throws(() => fullReset(), /Full reset was not done/);
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);
});
