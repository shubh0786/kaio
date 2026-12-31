import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isInClosedRange,
  isOpeningWeekday,
  isTradingDay,
  isValidDateStr,
  nextTradingDayOnOrAfter,
  parseValidDate,
  sanitizeFoodProcesses,
  sanitizeOpeningDays,
  tradingDatesBetween,
  weekdayForDate,
} from '../src/lib/openingDays';

// 2026-12-25 Fri, 26 Sat, 27 Sun, 28 Mon, 31 Thu; 2027-01-01 Fri.
const MON_SAT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

test('weekdayForDate is timezone-stable and rejects impossible dates', () => {
  assert.equal(weekdayForDate('2026-12-25'), 'Fri');
  assert.equal(weekdayForDate('2026-12-27'), 'Sun');
  assert.equal(weekdayForDate('2024-02-29'), 'Thu'); // leap day is real
  assert.equal(weekdayForDate('2026-02-29'), null); // 2026 is not a leap year
  assert.equal(weekdayForDate('2026-02-30'), null);
  assert.equal(weekdayForDate('2026-13-01'), null);
  assert.equal(weekdayForDate('31/12/2026'), null);
  assert.equal(weekdayForDate(''), null);
});

test('isValidDateStr / parseValidDate never roll invalid dates forward (B5)', () => {
  assert.equal(isValidDateStr('2026-12-31'), true);
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr(20261231), false);
  assert.equal(parseValidDate('2026-02-30'), null);
  assert.equal(parseValidDate('2026-02-30T10:00:00'), null);
  assert.equal(parseValidDate('garbage'), null);
  assert.equal(parseValidDate(''), null);
  assert.equal(parseValidDate(undefined), null);
  const d = parseValidDate('2026-12-31');
  assert.ok(d);
  assert.equal(d.getDate(), 31);
  assert.ok(parseValidDate('2026-12-31T09:30:00.000Z'));
});

test('sanitizeOpeningDays keeps real weekdays once, Monday-first', () => {
  assert.deepEqual(sanitizeOpeningDays(['Sun', 'Mon', 'Mon', 'Funday', 3]), ['Mon', 'Sun']);
  assert.deepEqual(sanitizeOpeningDays('Mon'), []);
  assert.deepEqual(sanitizeOpeningDays(null), []);
});

test('empty opening-days config is legacy always-open, invalid date never trades', () => {
  assert.equal(isOpeningWeekday('2026-12-27', []), true); // Sunday, no config
  assert.equal(isOpeningWeekday('2026-12-27', null), true);
  assert.equal(isOpeningWeekday('2026-12-27', MON_SAT), false);
  assert.equal(isOpeningWeekday('2026-12-26', MON_SAT), true);
  assert.equal(isOpeningWeekday('not-a-date', []), false);
});

test('closed ranges compose with opening weekdays (B2)', () => {
  const closed = [{ from: '2026-12-25', to: '2026-12-28' }];
  // Friday 25th is an opening weekday but inside the Christmas closure.
  assert.equal(isTradingDay('2026-12-25', { openingDays: MON_SAT, closedRanges: closed }), false);
  assert.equal(isTradingDay('2026-12-29', { openingDays: MON_SAT, closedRanges: closed }), true);
  // Sunday 27th is closed both ways; Sunday after reopening is weekday-closed only.
  assert.equal(isTradingDay('2027-01-03', { openingDays: MON_SAT, closedRanges: closed }), false);
  // No weekly config: only the range closes days.
  assert.equal(isTradingDay('2026-12-27', { closedRanges: closed }), false);
  assert.equal(isTradingDay('2027-01-03', { closedRanges: closed }), true);
});

test('invalid or reversed closed ranges cannot close (or crash) a day', () => {
  assert.equal(isInClosedRange('2026-12-25', [{ from: '2026-12-28', to: '2026-12-25' }]), true);
  assert.equal(isInClosedRange('2026-12-25', [{ from: 'junk', to: '2026-12-25' }]), false);
  assert.equal(isInClosedRange('2026-12-25', null), false);
  assert.equal(isInClosedRange('junk', [{ from: '2026-01-01', to: '2027-01-01' }]), false);
});

test('nextTradingDayOnOrAfter skips Sundays and closures', () => {
  const closed = [{ from: '2026-12-25', to: '2026-12-28' }];
  assert.equal(
    nextTradingDayOnOrAfter('2026-12-25', { openingDays: MON_SAT, closedRanges: closed }),
    '2026-12-29',
  );
  assert.equal(nextTradingDayOnOrAfter('2026-12-26', { openingDays: MON_SAT }), '2026-12-26');
  assert.equal(nextTradingDayOnOrAfter('2026-12-27', { openingDays: MON_SAT }), '2026-12-28');
  assert.equal(nextTradingDayOnOrAfter('junk', {}), null);
  assert.equal(
    nextTradingDayOnOrAfter('2026-12-25', { closedRanges: [{ from: '2026-01-01', to: '2028-01-01' }] }, 30),
    null,
  );
});

test('tradingDatesBetween excludes Sundays and closed ranges', () => {
  assert.deepEqual(
    tradingDatesBetween('2026-12-24', '2026-12-29', {
      openingDays: MON_SAT,
      closedRanges: [{ from: '2026-12-25', to: '2026-12-26' }],
    }),
    ['2026-12-24', '2026-12-28', '2026-12-29'],
  );
  assert.deepEqual(tradingDatesBetween('2026-12-29', '2026-12-24'), []);
  assert.deepEqual(tradingDatesBetween('junk', '2026-12-24'), []);
});

test('sanitizeFoodProcesses: explicit booleans win, junk falls back', () => {
  assert.deepEqual(
    sanitizeFoodProcesses({ cooks: false, cools: true, reheats: 'yes' }),
    { cooks: false, cools: true, reheats: false, displays: true },
  );
  assert.deepEqual(
    sanitizeFoodProcesses(null),
    { cooks: true, cools: false, reheats: false, displays: true },
  );
  assert.deepEqual(
    sanitizeFoodProcesses([true, true]),
    { cooks: true, cools: false, reheats: false, displays: true },
  );
});
