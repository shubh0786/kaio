import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaStatus,
  capCleaningPhoto,
  CLEANING_AREAS,
  CLEANING_MAP_KEY,
  cleaningArea,
  cleaningMapSummary,
  frequencyIntervalHours,
  lastDoneLabel,
  loadCleaningMap,
  MAX_CLEANING_PHOTO_CHARS,
  recordCleaning,
} from '../src/lib/cleaningMap';
import { installLocalStorageStub } from './localStorageStub';

const NOW = new Date('2026-12-25T16:30:00');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000).toISOString();
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

test('areas: the eight cleaning areas with risk and frequency', () => {
  assert.deepEqual(
    CLEANING_AREAS.map((a) => a.id),
    ['grill-hobs', 'benches', 'fridges', 'floors', 'toilets', 'bins', 'coffee-machine', 'storage'],
  );
  for (const area of CLEANING_AREAS) {
    assert.ok(area.label.length > 0);
    assert.ok(['high', 'medium', 'low'].includes(area.risk));
    assert.ok(['daily', 'weekly'].includes(area.frequency));
  }
  // Food-contact / contamination-prone areas are the high-risk ones.
  assert.deepEqual(
    CLEANING_AREAS.filter((a) => a.risk === 'high').map((a) => a.id),
    ['grill-hobs', 'benches', 'fridges', 'toilets', 'coffee-machine'],
  );
  assert.equal(cleaningArea('bins').label, 'Bins');
  assert.throws(() => cleaningArea('car-park'), /Unknown cleaning area/);
  assert.equal(frequencyIntervalHours('daily'), 24);
  assert.equal(frequencyIntervalHours('weekly'), 168);
});

test('areaStatus: daily heat thresholds (green < 18h, amber to 24h, red after)', () => {
  const benches = cleaningArea('benches'); // daily
  assert.equal(areaStatus(benches, hoursAgo(0), NOW), 'done');
  assert.equal(areaStatus(benches, hoursAgo(17.9), NOW), 'done');
  assert.equal(areaStatus(benches, hoursAgo(18), NOW), 'due');
  assert.equal(areaStatus(benches, hoursAgo(24), NOW), 'due');
  assert.equal(areaStatus(benches, hoursAgo(24.1), NOW), 'overdue');
  assert.equal(areaStatus(benches, hoursAgo(72), NOW), 'overdue');
});

test('areaStatus: weekly heat thresholds (green < 5.25d, amber to 7d, red after)', () => {
  const fridges = cleaningArea('fridges'); // weekly
  assert.equal(areaStatus(fridges, hoursAgo(24 * 5), NOW), 'done');
  assert.equal(areaStatus(fridges, hoursAgo(24 * 6), NOW), 'due');
  assert.equal(areaStatus(fridges, hoursAgo(24 * 7), NOW), 'due');
  assert.equal(areaStatus(fridges, hoursAgo(24 * 7 + 1), NOW), 'overdue');
});

test('areaStatus: never cleaned, garbage and clock skew', () => {
  assert.equal(areaStatus('toilets', undefined, NOW), 'overdue');
  assert.equal(areaStatus('toilets', null, NOW), 'overdue');
  assert.equal(areaStatus('toilets', 'not-a-date', NOW), 'overdue');
  // Future timestamp (clock skew) clamps to just-done, not overdue.
  assert.equal(areaStatus('toilets', hoursAgo(-2), NOW), 'done');
  // Area may be passed by id; now may be an ISO string.
  assert.equal(areaStatus('floors', hoursAgo(1), NOW.toISOString()), 'done');
});

test('recordCleaning + loadCleaningMap round-trip under kaio-cleaning-map', () => {
  const stub = installLocalStorageStub();
  assert.deepEqual(loadCleaningMap(), {});

  const result = recordCleaning('grill-hobs', {
    by: '  Shubh  ',
    beforePhoto: PHOTO,
    afterPhoto: PHOTO,
    atISO: NOW.toISOString(),
  });
  assert.equal(result.saved, true);
  assert.deepEqual(result.droppedPhotos, []);
  assert.equal(result.record.by, 'Shubh');
  assert.ok(stub.getItem(CLEANING_MAP_KEY)?.includes('grill-hobs'));

  const loaded = loadCleaningMap();
  assert.equal(loaded['grill-hobs'].lastDoneISO, NOW.toISOString());
  assert.equal(loaded['grill-hobs'].beforePhoto, PHOTO);
  assert.equal(loaded['grill-hobs'].afterPhoto, PHOTO);
  assert.equal(areaStatus('grill-hobs', loaded['grill-hobs'].lastDoneISO, NOW), 'done');

  // Re-recording replaces the record and its (now stale) photos.
  recordCleaning('grill-hobs', { by: 'Ana', atISO: hoursAgo(1) });
  const replaced = loadCleaningMap()['grill-hobs'];
  assert.equal(replaced.by, 'Ana');
  assert.equal(replaced.beforePhoto, undefined);
  assert.equal(replaced.afterPhoto, undefined);
});

test('recordCleaning drops oversized / non-image photos but still records', () => {
  installLocalStorageStub();
  const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_CLEANING_PHOTO_CHARS)}`;
  const result = recordCleaning('toilets', {
    by: 'Ana',
    beforePhoto: oversized,
    afterPhoto: 'https://example.com/after.jpg',
    atISO: NOW.toISOString(),
  });
  assert.equal(result.saved, true);
  assert.deepEqual(result.droppedPhotos, ['before', 'after']);
  assert.equal(loadCleaningMap()['toilets'].beforePhoto, undefined);
  assert.equal(capCleaningPhoto(PHOTO), PHOTO);
  assert.equal(capCleaningPhoto(oversized), undefined);
  assert.equal(capCleaningPhoto('data:text/html;base64,PHNjcmlwdD4='), undefined);
  assert.equal(capCleaningPhoto(undefined), undefined);
  assert.throws(() => recordCleaning('car-park', { by: 'Ana' }), /Unknown cleaning area/);
});

test('loadCleaningMap sanitises corrupt stored data', () => {
  const stub = installLocalStorageStub();
  stub.setItem(CLEANING_MAP_KEY, 'not json');
  assert.deepEqual(loadCleaningMap(), {});
  stub.setItem(CLEANING_MAP_KEY, JSON.stringify(['grill-hobs']));
  assert.deepEqual(loadCleaningMap(), {});
  stub.setItem(
    CLEANING_MAP_KEY,
    JSON.stringify({
      benches: { lastDoneISO: hoursAgo(2), by: 'Ana', afterPhoto: 'javascript:alert(1)' },
      floors: { lastDoneISO: 'garbage', by: 'Ana' },
      'unknown-area': { lastDoneISO: hoursAgo(1), by: 'Ana' },
      bins: 'nope',
    }),
  );
  const loaded = loadCleaningMap();
  assert.deepEqual(Object.keys(loaded), ['benches']);
  assert.equal(loaded['benches'].afterPhoto, undefined);
});

test('cleaningMapSummary counts heat across all areas', () => {
  const state = {
    benches: { areaId: 'benches', lastDoneISO: hoursAgo(1), by: 'Ana' }, // done
    floors: { areaId: 'floors', lastDoneISO: hoursAgo(20), by: 'Ana' }, // due (daily)
    fridges: { areaId: 'fridges', lastDoneISO: hoursAgo(24 * 9), by: 'Ana' }, // overdue (weekly)
    // the other five were never cleaned → overdue
  };
  assert.deepEqual(cleaningMapSummary(state, NOW), { total: 8, done: 1, due: 1, overdue: 6 });
});

test('lastDoneLabel: never / today / yesterday / days ago, with cleaner', () => {
  assert.equal(lastDoneLabel(undefined, NOW), 'Never cleaned');
  const at = (iso: string, by = 'Shubh') => ({ areaId: 'benches', lastDoneISO: iso, by });
  assert.match(lastDoneLabel(at('2026-12-25T09:05:00'), NOW), /^Today .* · Shubh$/);
  assert.match(lastDoneLabel(at('2026-12-24T16:30:00'), NOW), /^Yesterday .* · Shubh$/);
  assert.equal(lastDoneLabel(at('2026-12-22T16:30:00'), NOW), '3 days ago · Shubh');
  assert.match(lastDoneLabel(at('2026-12-25T09:05:00', ''), NOW), /^Today /);
});
