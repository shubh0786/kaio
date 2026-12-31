import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
import {
  allergenAssessment, allergenAssessmentLabel,
  cookingAttemptQualifies, cookingQualifyingCount, isCookingProven,
  coolingAttemptQualifies, coolingQualifyingCount, isCoolingProven,
  diaryComplete, newestReviewDate, reviewsOverdueCount,
  weeklyCookingCheckStatus, weeklyCoolingCheckStatus,
} from '../src/lib/recordsStatus';
import { computeMissingDays, gatherPack } from '../src/lib/verificationPack';
import { STORAGE_KEYS } from '../src/lib/storageKeys';

const store = installLocalStorageStub();

/* K01/B3 cooking: S39-00006 tiers 75/30s, 70/3min, 65/15min; trials excluded */
test('cooking tiers qualify exactly at MPI thresholds', () => {
  assert.ok(cookingAttemptQualifies({ finalTemp: '75', holdKey: '30s' }));
  assert.ok(cookingAttemptQualifies({ finalTemp: '70', holdKey: '3m' }));
  assert.ok(cookingAttemptQualifies({ finalTemp: '65', holdKey: '15m' }));
  assert.ok(cookingAttemptQualifies({ finalTemp: '80', holdKey: '15m' }));
  // Legacy holds recorded under the old wrong tiers no longer qualify.
  assert.ok(!cookingAttemptQualifies({ finalTemp: '70', holdKey: '1m' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '65', holdKey: '10m' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '72', timeMinutes: '2' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '74.9', holdKey: '30s' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '70', holdKey: '30s' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '65', holdKey: '3m' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '64.9', holdKey: '15m' }));
  assert.ok(!cookingAttemptQualifies({ finalTemp: '75' })); // no hold recorded
  assert.ok(!cookingAttemptQualifies({ holdKey: '30s' })); // no temp
});

test('cooking proven needs 3 qualifying proving records; trials excluded', () => {
  const good = { finalTemp: '75', holdKey: '30s', isProvingRecord: true };
  assert.ok(!isCookingProven([good, good]));
  assert.ok(isCookingProven([good, good, good]));
  // Three attempts that are trials / below tier never prove the method.
  assert.equal(cookingQualifyingCount([
    { ...good, isProvingRecord: false }, { ...good, isProvingRecord: false },
    { finalTemp: '60', holdKey: '30s' },
  ]), 0);
  assert.ok(!isCookingProven([good, good, { ...good, isProvingRecord: false }]));
});

/* K01/B3 cooling: 60->21 <=2h, 21->5 <=4h */
const cool = (over: Record<string, string> = {}) => ({
  startTemp: '62', startTime: '10:00',
  midTemp: '21', midTime: '12:00',
  endTemp: '5', endTime: '16:00',
  ...over,
});

test('cooling checkpoints qualify only within both legs', () => {
  assert.ok(coolingAttemptQualifies(cool()));
  assert.ok(coolingAttemptQualifies(cool({ midTemp: '18', endTemp: '3' })));
  assert.ok(!coolingAttemptQualifies(cool({ midTemp: '21.1' })));
  assert.ok(!coolingAttemptQualifies(cool({ midTime: '12:01' }))); // >2h first leg
  assert.ok(!coolingAttemptQualifies(cool({ endTemp: '5.1' })));
  assert.ok(!coolingAttemptQualifies(cool({ endTime: '16:01' }))); // >4h second leg
  assert.ok(!coolingAttemptQualifies(cool({ startTemp: '59' }))); // 60->21 not shown
  assert.ok(!coolingAttemptQualifies(cool({ midTemp: '', midTime: '' }))); // incomplete
  // Overnight cooling still measures elapsed time.
  assert.ok(coolingAttemptQualifies(cool({ startTime: '23:00', midTime: '01:00', endTime: '05:00' })));
});

test('cooling proven needs 3 CONSECUTIVE qualifying attempts', () => {
  assert.ok(isCoolingProven([cool(), cool(), cool()]));
  // A failure resets the streak: count is the current streak, not a total.
  assert.equal(coolingQualifyingCount([cool(), cool({ midTemp: '25' }), cool()]), 1);
  assert.ok(!isCoolingProven([cool(), cool(), cool({ endTime: '20:00' })]));
});

test('weekly incomplete is never Pass (cooking + cooling)', () => {
  assert.equal(weeklyCookingCheckStatus({ temperature: '75', holdKey: '30s' }), 'pass');
  assert.equal(weeklyCookingCheckStatus({ temperature: '75' }), 'incomplete'); // legacy, no hold
  assert.equal(weeklyCookingCheckStatus({ temperature: '66', holdKey: '30s' }), 'fail');
  assert.equal(weeklyCookingCheckStatus({}), 'incomplete');

  assert.equal(weeklyCoolingCheckStatus(cool()), 'pass');
  assert.equal(weeklyCoolingCheckStatus(cool({ midTemp: '30' })), 'fail');
  // Legacy weekly shape (start/end/duration + manual passed) is incomplete.
  assert.equal(
    weeklyCoolingCheckStatus({ startTemp: '60', endTemp: '5' } as never),
    'incomplete',
  );
});

/* K02 allergen: name-only is not-assessed, never "none" */
test('allergen not-assessed vs assessed-none vs has-allergens', () => {
  assert.equal(allergenAssessment({ allergens: [] }), 'not-assessed'); // name-only/legacy
  assert.equal(allergenAssessment({}), 'not-assessed');
  assert.equal(allergenAssessment({ allergens: [], allergensAssessed: false }), 'not-assessed');
  assert.equal(allergenAssessment({ allergens: [], allergensAssessed: true }), 'none-assessed');
  assert.equal(allergenAssessment({ allergens: ['Dairy'] }), 'has-allergens');
  assert.equal(allergenAssessment({ allergens: [], mayContain: ['Nuts'] }), 'has-allergens');
  assert.equal(allergenAssessmentLabel({ allergens: [] }), 'Not assessed');
  assert.equal(allergenAssessmentLabel({ allergens: [], allergensAssessed: true }), 'None — assessed');
});

/* K05/B6/B1 diary: all opening + all closing only */
const fullDiary = {
  openingChecks: [true, true, true],
  closingChecks: [true, true, true, true, true],
};

test('diary complete only when all opening and closing checks done', () => {
  assert.ok(diaryComplete(fullDiary));
  assert.ok(!diaryComplete({ openingChecks: [true, false, false], closingChecks: [true, false] }));
  assert.ok(!diaryComplete({ ...fullDiary, closingChecks: [true, true, true, true, false] }));
  assert.ok(!diaryComplete({ ...fullDiary, openingChecks: [true, true] })); // truncated
  assert.ok(!diaryComplete({ openingChecks: [true], closingChecks: [true] })); // crafted
  assert.ok(!diaryComplete(undefined));
  assert.ok(!diaryComplete({ openingChecks: 'yes', closingChecks: null }));
});

test('missing days: partial diary does not clear the day, complete does', () => {
  const missing = computeMissingDays({
    from: '2026-12-20', to: '2026-12-21', today: '2026-12-27',
    closedRanges: [], unitIds: [], tempRecords: [], diaryExpected: true,
    diary: {
      '2026-12-20': { openingChecks: [true, true, true], closingChecks: [true, false, false, false, false] },
      '2026-12-21': fullDiary,
    },
  });
  assert.deepEqual(missing, ['2026-12-20']);
});

/* K05/B6/B1 review: newest by date, overdue count 0/1 */
test('review uses newest by date regardless of stored order', () => {
  const reviews = [
    { periodEnd: '2026-12-20' },
    { periodEnd: '2026-10-01' }, // old, last-ish in list must not win
    { date: '2026-11-15' },
  ];
  assert.equal(newestReviewDate(reviews), '2026-12-20');
  assert.equal(reviewsOverdueCount(reviews, '2026-12-27'), 0);
  assert.equal(reviewsOverdueCount(reviews, '2027-02-01'), 1); // not 3
  assert.equal(reviewsOverdueCount([], '2027-02-01'), 0);
  assert.equal(newestReviewDate([{ periodEnd: 20261227 } as never]), undefined);
});

test('pack counts: complete diary days, not-assessed allergens, proven methods', () => {
  store.setItem(STORAGE_KEYS.diaryChecks, JSON.stringify({
    '2026-12-20': fullDiary,
    '2026-12-21': { openingChecks: [true, false, false], closingChecks: [false, false, false, false, false] },
  }));
  store.setItem(STORAGE_KEYS.menuItems, JSON.stringify([
    { id: 'a', name: 'Name only muffin', category: '', allergens: [], notes: '' },
    { id: 'b', name: 'Assessed salad', category: '', allergens: [], allergensAssessed: true, notes: '' },
    { id: 'c', name: 'Cheese scone', category: '', allergens: ['Dairy'], notes: '' },
  ]));
  const good = { finalTemp: '75', holdKey: '30s', isProvingRecord: true, date: '2026-12-20' };
  store.setItem(STORAGE_KEYS.cookingMethods, JSON.stringify([
    { id: 'm1', dishName: 'Sausage roll', method: 'Bake', attempts: [good, good, good], provenDate: '2026-12-20' },
    // Stored provenDate but only trials: must report Not proven.
    { id: 'm2', dishName: 'Pie', method: 'Bake', attempts: [{ ...good, isProvingRecord: false }], provenDate: '2026-12-20' },
  ]));
  store.setItem(STORAGE_KEYS.weeklyCookingChecks, JSON.stringify([
    { id: 'w1', dishId: 'm1', date: '2026-12-21', temperature: '75' }, // incomplete, never Pass
  ]));
  store.setItem(STORAGE_KEYS.coolingMethods, JSON.stringify([
    { id: 'c1', dishName: 'Soup', method: 'Blast chill', attempts: [cool(), cool(), cool()], provenDate: '2026-12-20' },
  ]));
  store.setItem(STORAGE_KEYS.reviews, JSON.stringify([
    { periodEnd: '2026-12-20' }, { periodEnd: '2026-09-01' },
  ]));

  const pack = gatherPack('2026-12-20', '2026-12-21');
  const section = (id: string) => pack.sections.find((x) => x.id === id)!;
  assert.equal(section('diary').count, 1); // complete days only
  assert.match(section('allergens').detail ?? '', /1 not assessed/);
  assert.match(section('cooking').detail ?? '', /1 proven methods/);
  assert.match(section('cooling').detail ?? '', /1 proven methods/);

  const allergenRows = pack.details.find((t) => t.id === 'allergens')!.rows;
  assert.ok(allergenRows.some((r) => r[0] === 'Name only muffin' && r[2] === 'Not assessed'));
  assert.ok(allergenRows.some((r) => r[0] === 'Assessed salad' && r[2] === 'Reviewed — none'));

  const cookingRows = pack.details.find((t) => t.id === 'cooking')!.rows;
  assert.ok(cookingRows.some((r) => r[0] === 'Sausage roll' && r[3] === 'Proven' && r[5] === '0/0/1'));
  assert.ok(cookingRows.some((r) => r[0] === 'Pie' && r[3] === 'Not proven'));
});
