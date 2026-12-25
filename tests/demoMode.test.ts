import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  DEMO_SNAPSHOT_KEY, DEMO_VENUE_NAME, clearTodaysRecords, enterDemoMode,
  exitDemoMode, fullReset, hasDemoSnapshot, isDemoVenueActive,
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
  assert.equal(units.length, 4);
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
  seedReal();
  enterDemoMode(NOW);
  assert.throws(() => enterDemoMode(NOW), /already on/);
  exitDemoMode();
  assert.equal(isDemoVenueActive(), false);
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
  assert.equal(removed, 5);
  const temps = JSON.parse(stub.getItem(STORAGE_KEYS.tempRecords)!);
  assert.deepEqual(temps.map((t: { date: string }) => t.date), ['2026-12-24']);
  assert.deepEqual(Object.keys(JSON.parse(stub.getItem(STORAGE_KEYS.diaryChecks)!)), ['2026-12-24']);
  // Setup/units/staff untouched.
  assert.equal(stub.getItem(STORAGE_KEYS.venueTitle), 'Majestic Cafe');
  assert.ok(stub.getItem(STORAGE_KEYS.tempUnits));
});

test('full reset clears Kaio keys and snapshot, keeps other apps', () => {
  const stub = seedReal();
  enterDemoMode(NOW);
  fullReset();
  assert.equal(stub.getItem(DEMO_SNAPSHOT_KEY), null);
  assert.equal(stub.getItem(STORAGE_KEYS.venueTitle), null);
  assert.equal(stub.getItem('other-app-key'), 'keep-me');
});
