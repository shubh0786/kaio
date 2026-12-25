import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  orderStaffCards, recordStreak, shiftGreeting, shiftPhase,
  shiftProgressPct, shiftSubline, sunArcT, STAFF_TABS,
} from '../src/lib/staffShift';
import { buildStaffCards, filterStaffShift } from '../src/lib/staffGroups';
import type { GuidedItem } from '../src/lib/guidedFlow';

const unit = { id: 'u1', name: 'Prep Fridge', minTemp: 0, maxTemp: 5 };
const items: GuidedItem[] = [
  { kind: 'temp', id: 'temp-u1', unit, alreadyLogged: null, lastValue: null },
  { kind: 'diary', id: 'diary-opening-0', phase: 'opening', index: 0, label: 'Fit for work' },
  { kind: 'diary', id: 'diary-closing-0', phase: 'closing', index: 0, label: 'Food protected' },
  { kind: 'due', id: 'due-expiry-1', dueKind: 'expiry', label: 'Cert expired', detail: '', tab: 'verify' },
  { kind: 'review', id: 'review', daysOverdue: 40 },
];

test('smart order: opening first in morning, closing first in evening', () => {
  const cards = buildStaffCards(items);
  assert.equal(orderStaffCards(cards, 8)[0].id, 'opening');
  assert.equal(orderStaffCards(cards, 17)[0].id, 'closing');
  assert.equal(orderStaffCards(cards, 13)[0].id, 'temp-checks');
});

test('start my shift excludes manager-only items', () => {
  assert.deepEqual(
    filterStaffShift(items).map((i) => i.id),
    ['temp-u1', 'diary-opening-0', 'diary-closing-0'],
  );
});

test('greeting, phase, subline, sun arc', () => {
  assert.equal(shiftPhase(8), 'morning');
  assert.equal(shiftPhase(13), 'midday');
  assert.equal(shiftPhase(18), 'evening');
  assert.match(shiftGreeting(8, 'Shubh Singh'), /Mōrena, Shubh/);
  assert.match(shiftSubline('evening', 3), /3 checks to close/);
  assert.match(shiftSubline('morning', 0), /All checks done/);
  assert.equal(sunArcT(6), 0);
  assert.equal(sunArcT(19), 1);
  assert.ok(sunArcT(12) > 0.4 && sunArcT(12) < 0.6);
});

test('streak counts consecutive record days, progress pct', () => {
  const dates = ['2026-12-25', '2026-12-24', '2026-12-23', '2026-12-20'];
  assert.equal(recordStreak(dates, '2026-12-25'), 3);
  assert.equal(recordStreak(dates, '2026-12-26'), 3); // today pending, streak alive
  assert.equal(recordStreak(dates, '2026-12-28'), 0);
  assert.equal(recordStreak([], '2026-12-25'), 0);
  assert.equal(shiftProgressPct(3, 1), 75);
  assert.equal(shiftProgressPct(0, 0), 100);
});

test('staff home has exactly two tabs: Shift first, More checks second', () => {
  assert.deepEqual(STAFF_TABS.map((t) => t.id), ['shift', 'more']);
  assert.deepEqual(STAFF_TABS.map((t) => t.label), ['Shift', 'More checks']);
});
