import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoToNz, nzToIso, formatNzDate } from '../src/lib/nzDate';
test('NZ date display/entry round-trip, never US order', () => {
  assert.equal(isoToNz('2026-12-28'), '28/12/2026');
  assert.equal(nzToIso('28/12/2026'), '2026-12-28');
  assert.equal(nzToIso('5/1/2027'), '2027-01-05');
  assert.equal(nzToIso('12/28/2026'), null);
  assert.equal(nzToIso('31/02/2026'), null);
  assert.equal(formatNzDate('2026-12-28'), '28 Dec 2026');
});
