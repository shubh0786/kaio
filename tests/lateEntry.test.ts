import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LATE_GRACE_MINUTES,
  LATE_REASONS,
  composeLateReason,
  formatImmutableTimestamp,
  isLateEntry,
  lateReasonRequired,
  parseLateReason,
  validateLateEntry,
  withLateAuditDetail,
} from '../src/lib/lateEntry';

// Local-time ISO strings (no Z) so day-boundary cases hold in any timezone.
const due = '2026-12-25T08:00:00';

test('entries within the grace period are not late', () => {
  assert.equal(DEFAULT_LATE_GRACE_MINUTES, 120);
  assert.equal(isLateEntry(due, '2026-12-25T08:00:00'), false);
  assert.equal(isLateEntry(due, '2026-12-25T09:59:00'), false);
  // Exactly at the grace limit is still on time; a minute past it is late.
  assert.equal(isLateEntry(due, '2026-12-25T10:00:00'), false);
  assert.equal(isLateEntry(due, '2026-12-25T10:01:00'), true);
  assert.equal(isLateEntry(due, '2026-12-25T15:30:00'), true);
});

test('grace period is configurable', () => {
  assert.equal(isLateEntry(due, '2026-12-25T08:45:00', 30), true);
  assert.equal(isLateEntry(due, '2026-12-25T08:45:00', 60), false);
  assert.equal(isLateEntry(due, '2026-12-25T08:00:01', 0), true);
  // A nonsensical grace falls back to the default rather than flagging all.
  assert.equal(isLateEntry(due, '2026-12-25T09:00:00', Number.NaN), false);
});

test('entries for an earlier day are late however small the gap', () => {
  assert.equal(isLateEntry('2026-12-25T23:30:00', '2026-12-26T00:30:00'), true);
  assert.equal(isLateEntry(due, '2026-12-27T08:05:00'), true);
});

test('date-only recordedFor: same day is on time, earlier day is late', () => {
  assert.equal(isLateEntry('2026-12-25', '2026-12-25T23:59:00'), false);
  assert.equal(isLateEntry('2026-12-24', '2026-12-25T00:05:00'), true);
  assert.equal(isLateEntry('2026-12-26', '2026-12-25T09:00:00'), false);
});

test('future and unparseable entries are not late', () => {
  assert.equal(isLateEntry(due, '2026-12-25T07:00:00'), false);
  assert.equal(isLateEntry('', '2026-12-25T09:00:00'), false);
  assert.equal(isLateEntry(due, 'not-a-date'), false);
  assert.equal(isLateEntry('2026-02-31', '2026-12-25T09:00:00'), false);
});

test('lateReasonRequired mirrors isLateEntry', () => {
  assert.equal(lateReasonRequired(due, '2026-12-25T09:00:00'), false);
  assert.equal(lateReasonRequired(due, '2026-12-25T11:00:00'), true);
  assert.equal(lateReasonRequired('2026-12-24', '2026-12-25T09:00:00'), true);
  assert.equal(lateReasonRequired(due, '2026-12-25T08:45:00', 30), true);
});

test('LATE_REASONS presets', () => {
  assert.deepEqual(
    LATE_REASONS.map((r) => [r.value, r.label]),
    [
      ['busy-service', 'Busy service'],
      ['forgot', 'Forgot'],
      ['equipment-issue', 'Equipment issue'],
      ['closed', 'Closed'],
      ['other', 'Other'],
    ],
  );
});

test('composeLateReason / parseLateReason round-trip', () => {
  assert.equal(composeLateReason('busy-service', ''), 'Busy service');
  assert.equal(
    composeLateReason('equipment-issue', 'probe battery flat'),
    'Equipment issue — probe battery flat',
  );
  assert.equal(composeLateReason('', 'power cut all morning'), 'power cut all morning');
  assert.equal(composeLateReason('nope', 'free text'), 'free text');
  assert.equal(composeLateReason('', ''), '');

  assert.deepEqual(parseLateReason('Busy service'), { preset: 'busy-service', detail: '' });
  assert.deepEqual(parseLateReason('Equipment issue — probe battery flat'), {
    preset: 'equipment-issue',
    detail: 'probe battery flat',
  });
  assert.deepEqual(parseLateReason('power cut all morning'), {
    preset: '',
    detail: 'power cut all morning',
  });
  assert.deepEqual(parseLateReason(''), { preset: '', detail: '' });
  assert.deepEqual(parseLateReason(undefined), { preset: '', detail: '' });

  // A trailing space mid-typing survives the round-trip (controlled input).
  const typing = composeLateReason('forgot', 'busy lunch ');
  assert.equal(parseLateReason(typing).detail, 'busy lunch ');
});

test('validateLateEntry', () => {
  assert.match(validateLateEntry('') ?? '', /reason/);
  assert.match(validateLateEntry('   ') ?? '', /reason/);
  assert.match(validateLateEntry(null) ?? '', /reason/);
  assert.match(validateLateEntry(undefined) ?? '', /reason/);

  assert.equal(validateLateEntry('Busy service'), null);
  assert.equal(validateLateEntry('Forgot — busy lunch rush'), null);
  assert.equal(validateLateEntry('power cut all morning'), null);

  // "Other" on its own explains nothing; it needs the detail.
  assert.match(validateLateEntry('Other') ?? '', /describe/);
  assert.equal(validateLateEntry('Other — delivery blocked the chiller'), null);

  assert.match(validateLateEntry('x') ?? '', /fuller/);
});

test('formatImmutableTimestamp', () => {
  const formatted = formatImmutableTimestamp('2026-12-25T09:05:00');
  assert.match(formatted, /25 Dec 2026/);
  assert.match(formatted, /9:05/);

  // Date-only values show no invented midnight time.
  const dateOnly = formatImmutableTimestamp('2026-12-24');
  assert.match(dateOnly, /24 Dec 2026/);
  assert.doesNotMatch(dateOnly, /:/);

  assert.equal(formatImmutableTimestamp('not-a-date'), 'not-a-date');
  assert.equal(formatImmutableTimestamp(''), '');
});

test('withLateAuditDetail appends the reason for the audit trail', () => {
  assert.equal(
    withLateAuditDetail('Fridge 3.5°C', 'Busy service'),
    'Fridge 3.5°C — Late entry: Busy service',
  );
  assert.equal(withLateAuditDetail('', 'Forgot'), 'Late entry: Forgot');
  // No reason (on-time entry) leaves the detail exactly as it was.
  assert.equal(withLateAuditDetail('Fridge 3.5°C', ''), 'Fridge 3.5°C');
  assert.equal(withLateAuditDetail('Fridge 3.5°C', undefined), 'Fridge 3.5°C');
  assert.equal(withLateAuditDetail('Fridge 3.5°C', '  Forgot  '), 'Fridge 3.5°C — Late entry: Forgot');
});
