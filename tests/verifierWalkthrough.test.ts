import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterWalkthrough, walkthroughCounts, walkthroughStatus,
} from '../src/lib/verifierWalkthrough';
import type { PackDetailTable, PackSection } from '../src/lib/verificationPack';

const sections: PackSection[] = [
  { id: 'temps', label: 'Temperature logs', count: 2, detail: '2 equipment units' },
  { id: 'cleaning', label: 'Cleaning records', count: 0 },
  { id: 'corrective', label: 'Corrective actions', count: 1 },
  { id: 'allergens', label: 'Allergen records', count: 3, detail: 'menu items · 1 not assessed' },
];

const details: PackDetailTable[] = [
  {
    id: 'temps', title: 'Temperature logs',
    head: ['Date', 'Unit', 'Recorded', 'Status', 'Recorder'],
    rows: [
      ['28 Dec 2026', 'Fridge 1', '3.5°C', 'In range', 'Aroha'],
      ['28 Dec 2026', 'Freezer', '-12°C', 'OUT OF RANGE', 'Ben'],
    ],
    total: 2,
  },
  {
    id: 'corrective', title: 'Corrective actions',
    head: ['Date', 'Action taken'],
    rows: [['28 Dec 2026', 'Moved food to chiller']],
    total: 1,
  },
];

test('walkthroughStatus: present, empty and attention are distinct', () => {
  assert.equal(walkthroughStatus(sections[0], details[0]).status, 'attention'); // OUT OF RANGE row
  assert.equal(walkthroughStatus(sections[1], null).status, 'empty');
  assert.equal(walkthroughStatus(sections[2], details[1]).status, 'attention');
  const allergens = walkthroughStatus(sections[3], null);
  assert.equal(allergens.status, 'attention');
  assert.match(allergens.reasons.join(' '), /not assessed/);
  const clean = walkthroughStatus(
    { id: 'diary', label: 'Daily diary', count: 4, detail: 'complete days of 4 recorded' },
    { id: 'diary', title: 'Daily diary', head: ['Date'], rows: [['28 Dec 2026']], total: 1 },
  );
  assert.equal(clean.status, 'present');
  assert.deepEqual(clean.reasons, []);
});

test('filterWalkthrough chips: all / with-records / empty / attention', () => {
  assert.equal(filterWalkthrough(sections, details, '', 'all').length, 4);
  assert.deepEqual(
    filterWalkthrough(sections, details, '', 'with-records').map((e) => e.section.id),
    ['temps', 'corrective', 'allergens'],
  );
  assert.deepEqual(
    filterWalkthrough(sections, details, '', 'empty').map((e) => e.section.id),
    ['cleaning'],
  );
  assert.deepEqual(
    filterWalkthrough(sections, details, '', 'attention').map((e) => e.section.id),
    ['temps', 'corrective', 'allergens'],
  );
});

test('search matches a section (all rows) or narrows to matching rows', () => {
  const bySection = filterWalkthrough(sections, details, 'temperature', 'all');
  assert.deepEqual(bySection.map((e) => e.section.id), ['temps']);
  assert.equal(bySection[0].matchedRows.length, 2);

  const byRecorder = filterWalkthrough(sections, details, 'aroha', 'all');
  assert.deepEqual(byRecorder.map((e) => e.section.id), ['temps']);
  assert.deepEqual(byRecorder[0].matchedRows, [details[0].rows[0]]);

  // Multi-token search: every token must match the same row/section.
  const flagged = filterWalkthrough(sections, details, 'freezer out', 'all');
  assert.deepEqual(flagged[0].matchedRows, [details[0].rows[1]]);
  assert.equal(filterWalkthrough(sections, details, 'freezer aroha', 'all').length, 0);
  assert.equal(filterWalkthrough(sections, details, 'no-such-thing', 'all').length, 0);
});

test('search and chip combine; counts agree with filters', () => {
  assert.equal(filterWalkthrough(sections, details, 'cleaning', 'with-records').length, 0);
  assert.equal(filterWalkthrough(sections, details, 'cleaning', 'empty').length, 1);
  assert.deepEqual(walkthroughCounts(sections, details), {
    all: 4, withRecords: 3, empty: 1, attention: 3,
  });
});
