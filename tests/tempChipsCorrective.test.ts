import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTempChip, lastValueChip, smartTempChips } from '../src/lib/tempChips';
import { carouselValues, isInRange } from '../src/lib/chillerGrid';
import {
  ACTION_OPTIONS,
  WHAT_OPTIONS,
  correctiveSuggestions,
  failureKind,
  previousCorrective,
  type CorrectiveAction,
} from '../src/lib/correctiveActions';
import type { Unit } from '../src/temp-log/types';

const fridge: Unit = { id: 'f1', name: 'Fridge 1', minTemp: 0, maxTemp: 5 };
const chiller: Unit = { id: 'c1', name: 'Chiller', minTemp: -2, maxTemp: 2 };
const freezer: Unit = { id: 'z1', name: 'Freezer 1', minTemp: -25, maxTemp: -18 };

/* ---- Move 2: smart decimal chips ---- */

test('fridge chips are decimal, centred on the normal range, limit included', () => {
  assert.deepEqual(smartTempChips(fridge), [-1, 1, 2, 3, 3.5, 4, 4.5, 5, 6]);
});

test('chiller and freezer chips are centred on their normal ranges', () => {
  assert.deepEqual(smartTempChips(chiller), [-3, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3]);
  assert.deepEqual(smartTempChips(freezer), [-26, -23, -21, -20.5, -20, -19.5, -19, -18, -16]);
});

test('every preset offers out-of-range chips on both ends and the safe limit', () => {
  for (const unit of [fridge, chiller, freezer]) {
    const chips = smartTempChips(unit);
    assert.ok(chips.some((n) => n < unit.minTemp), `${unit.name}: low out-of-range chip`);
    assert.ok(chips.some((n) => n > unit.maxTemp), `${unit.name}: high out-of-range chip`);
    assert.ok(chips.includes(unit.maxTemp), `${unit.name}: limit chip`);
    assert.ok(chips.filter((n) => isInRange(n, unit)).length >= 5, `${unit.name}: mostly in range`);
    assert.deepEqual(chips, [...chips].sort((a, b) => a - b), `${unit.name}: sorted`);
    assert.equal(new Set(chips).size, chips.length, `${unit.name}: no duplicates`);
  }
});

test('most chips sit in the normal zone, not up at the limit', () => {
  // Old carousel centred on maxTemp: half the fridge chips were >= 5.
  const chips = smartTempChips(fridge);
  assert.ok(chips.filter((n) => n >= 2 && n <= 4.5).length >= 5);
  assert.equal(chips.filter((n) => n > fridge.maxTemp).length, 1);
});

test('custom ranges get the same shape: decimals near centre, out-of-range both ends', () => {
  const custom: Unit = { id: 'x', name: 'Custom', minTemp: 1, maxTemp: 6 };
  const chips = smartTempChips(custom);
  assert.deepEqual(chips, [0, 2, 3.5, 4, 4.5, 5, 5.5, 6, 7]);
  assert.ok(chips[0] < custom.minTemp && chips[chips.length - 1] > custom.maxTemp);

  const hot: Unit = { id: 'h', name: 'Hot hold', minTemp: 60, maxTemp: 80 };
  const hotChips = smartTempChips(hot);
  assert.ok(hotChips[0] < 60 && hotChips[hotChips.length - 1] > 80);
  assert.ok(hotChips.includes(80));
  assert.equal(new Set(hotChips).size, hotChips.length);
});

test('degenerate range does not crash', () => {
  assert.deepEqual(smartTempChips({ id: 'd', name: 'D', minTemp: 5, maxTemp: 5 }), [5]);
});

test('carouselValues (legacy name) returns the smart chips', () => {
  assert.deepEqual(carouselValues(fridge), smartTempChips(fridge));
});

test('chip labels keep whole degrees whole and show halves', () => {
  assert.equal(formatTempChip(3), '3°');
  assert.equal(formatTempChip(3.5), '3.5°');
  assert.equal(formatTempChip(-20), '-20°');
  assert.equal(formatTempChip(-19.5), '-19.5°');
});

test('lastValueChip matches only values on the chip set', () => {
  assert.equal(lastValueChip(fridge, 3.5), 3.5);
  assert.equal(lastValueChip(fridge, 3.2), null); // exact-typed value: no chip to ring
  assert.equal(lastValueChip(fridge, null), null);
  assert.equal(lastValueChip(fridge, undefined), null);
  assert.equal(lastValueChip(freezer, -20), -20);
});

/* ---- Move 3: corrective suggestions + same-as-previous ---- */

test('failureKind classifies too warm / too cold / unknown', () => {
  assert.equal(failureKind(6.5, 0, 5), 'too-warm');
  assert.equal(failureKind(-2, 0, 5), 'too-cold');
  assert.equal(failureKind(3, 0, 5), 'other');
  assert.equal(failureKind(undefined, 0, 5), 'other');
});

test('just over the limit suggests door-left-open first', () => {
  const [first] = correctiveSuggestions(5.5, 0, 5);
  assert.equal(first.whatHappened, 'Door left open');
  assert.equal(first.actionTaken, 'Closed door and rechecked');
  // No unsafe defaults: risk/discarded/follow-up are staff's to answer.
  assert.equal(first.foodAtRisk, null);
  assert.equal(first.foodDiscarded, null);
  assert.equal(first.followUpNeeded, null);
});

test('well over the limit puts moving stock first', () => {
  const [first] = correctiveSuggestions(9, 0, 5);
  assert.equal(first.actionTaken, 'Moved stock to another unit');
  assert.equal(first.foodAtRisk, null);
});

test('too cold suggests adjusting the unit, not door/stock bundles', () => {
  const suggestions = correctiveSuggestions(-27, -25, -18);
  assert.equal(suggestions[0].actionTaken, 'Adjusted unit temperature');
  assert.ok(suggestions.every((s) => s.whatHappened !== 'Door left open'));
});

test('unknown failure still gets generic suggestions', () => {
  assert.ok(correctiveSuggestions().length >= 3);
});

test('every suggestion is a complete, valid detailed-form draft', () => {
  const all = [
    ...correctiveSuggestions(6, 0, 5),
    ...correctiveSuggestions(10, 0, 5),
    ...correctiveSuggestions(-3, 0, 5),
    ...correctiveSuggestions(),
  ];
  for (const s of all) {
    assert.ok(WHAT_OPTIONS.includes(s.whatHappened), s.label);
    assert.ok(ACTION_OPTIONS.includes(s.actionTaken), s.label);
    // Bundles never pre-answer food risk / discarded / follow-up.
    assert.equal(s.foodAtRisk, null, s.label);
    assert.equal(s.foodDiscarded, null, s.label);
    assert.equal(s.followUpNeeded, null, s.label);
  }
});

const ca = (over: Partial<CorrectiveAction>): CorrectiveAction => ({
  id: 'ca-1',
  module: 'temps',
  refId: 'fridge-1-2026-12-25',
  date: '2026-12-25',
  whatHappened: 'Door left open',
  actionTaken: 'Closed door and rechecked',
  foodAtRisk: false,
  foodDiscarded: false,
  handledBy: 'Sam',
  followUpNeeded: true,
  createdAt: '2026-12-25T08:00:00.000Z',
  ...over,
});

test('same-as-previous copies the latest same-module action, not itself', () => {
  const list = [
    ca({ refId: 'fridge-2-2026-12-25', whatHappened: 'Unit fault / needs service', actionTaken: 'Called technician' }),
    ca({}), // this record itself, older in list order is irrelevant
  ];
  const prev = previousCorrective('fridge-1-2026-12-25', 'temps', list, '2026-12-25');
  assert.ok(prev);
  assert.equal(prev.draft.whatHappened, 'Unit fault / needs service');
  assert.equal(prev.draft.actionTaken, 'Called technician');
  assert.equal(prev.sameDay, true);
  assert.match(prev.label, /Called technician/);
  // Who handled it is not part of the copied draft.
  assert.ok(!('handledBy' in prev.draft));
  // Last time's food-risk answer is not copied either.
  assert.equal(prev.draft.foodAtRisk, null);
  assert.equal(prev.draft.foodDiscarded, null);
  assert.equal(prev.draft.followUpNeeded, null);
});

test('same-as-previous prefers same module, falls back to any, null when none', () => {
  const list = [
    ca({ module: 'deliveries', refId: 'd-1', whatHappened: 'Other', actionTaken: 'Monitored and rechecked' }),
    ca({ refId: 'fridge-9-2026-12-24', date: '2026-12-24' }),
  ];
  const prev = previousCorrective('fridge-1-2026-12-25', 'temps', list, '2026-12-25');
  assert.equal(prev?.draft.whatHappened, 'Door left open');
  assert.equal(prev?.sameDay, false);

  assert.equal(previousCorrective('fridge-1-2026-12-25', 'temps', [], '2026-12-25'), null);
  // Only itself in the list: nothing to copy.
  assert.equal(previousCorrective('fridge-1-2026-12-25', 'temps', [ca({})], '2026-12-25'), null);
});
