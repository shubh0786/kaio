import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStaffCards, filterStaffGroup, staffGroupForItem } from '../src/lib/staffGroups';
import type { GuidedItem } from '../src/lib/guidedFlow';

const unit = { id: 'u1', name: 'Prep Fridge', minTemp: 0, maxTemp: 5 };
const items: GuidedItem[] = [
  { kind: 'temp', id: 'temp-u1', unit, alreadyLogged: null, lastValue: null },
  { kind: 'temp', id: 'temp-u2', unit: { ...unit, id: 'u2', name: 'Freezer' }, alreadyLogged: null, lastValue: null },
  { kind: 'diary', id: 'diary-opening-0', phase: 'opening', index: 0, label: 'Fit for work' },
  { kind: 'diary', id: 'diary-closing-0', phase: 'closing', index: 0, label: 'Food protected' },
  { kind: 'cleaning', id: 'cleaning' },
  { kind: 'due', id: 'due-chomp-facility', dueKind: 'chomp-group', label: 'Facility', detail: '', tab: 'chomp' },
  { kind: 'due', id: 'due-cooking', dueKind: 'cooking', label: 'Cooking', detail: '', tab: 'cooking' },
  { kind: 'due', id: 'due-expiry-1', dueKind: 'expiry', label: 'Cert expired', detail: '', tab: 'verify' },
  { kind: 'review', id: 'review', daysOverdue: 40 },
];

test('staff cards: colour groups with due counts, manager items hidden', () => {
  const cards = buildStaffCards(items);
  assert.deepEqual(cards.map((c) => [c.id, c.due]), [
    ['opening', 1], ['temp-checks', 2], ['facility', 1],
    ['daily-cleaning', 1], ['cooking', 1], ['closing', 1],
  ]);
  assert.ok(cards.every((c) => c.gradient.includes('linear-gradient')));
});

test('group filter runs only that group', () => {
  assert.equal(filterStaffGroup(items, 'temp-checks').length, 2);
  assert.equal(filterStaffGroup(items, 'closing')[0].id, 'diary-closing-0');
  assert.equal(staffGroupForItem(items[7]), null); // expiry = manager
  assert.equal(staffGroupForItem(items[8]), null); // review = manager
  assert.deepEqual(buildStaffCards([]), []);
});
