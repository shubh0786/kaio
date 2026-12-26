import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessShareLink,
  buildVerifierShareUrl,
  decodeVerifierSummary,
  encodeVerifierSummary,
  summarisePack,
  verifierSummaryFromHash,
  MAX_MISSING_DAYS_IN_LINK,
  type VerifierShareSummary,
} from '../src/lib/verifierShare';
import { qrEncode } from '../src/lib/qrCode';
import type { VerificationPack } from '../src/lib/verificationPack';

function pack(overrides: Partial<VerificationPack> = {}): VerificationPack {
  return {
    business: 'Majestic Tea Bar Whangaparāoa',
    from: '2026-11-28',
    to: '2026-12-26',
    sections: [
      { id: 'temps', label: 'Temperature logs', count: 84, detail: '4 equipment units' },
      { id: 'cleaning', label: 'Cleaning records', count: 40 },
    ],
    details: [],
    missingDays: ['1 Dec 2026', '2 Dec 2026'],
    closedDays: ['25 Dec 2026'],
    auditEntries: [],
    correctiveActions: 3,
    reviewsOverdue: 1,
    totalRecords: 124,
    ...overrides,
  };
}

const summary = (): VerifierShareSummary =>
  summarisePack(pack(), new Date('2026-12-26T01:00:00.000Z'));

test('summarisePack carries summary counts only, with true missing total', () => {
  const many = Array.from({ length: 60 }, (_, i) => `${i + 1} Nov 2026`);
  const s = summarisePack(pack({ missingDays: many }));
  assert.equal(s.missingDays.length, MAX_MISSING_DAYS_IN_LINK);
  assert.equal(s.missingDaysTotal, 60);
  assert.equal(s.closedDaysTotal, 1);
  assert.equal(s.totalRecords, 124);
  assert.deepEqual(s.sections[0], {
    label: 'Temperature logs',
    count: 84,
    detail: '4 equipment units',
  });
});

test('encode/decode round-trips, including macrons', () => {
  const s = summary();
  assert.deepEqual(decodeVerifierSummary(encodeVerifierSummary(s)), s);
});

test('share URL parses back from the hash', () => {
  const s = summary();
  const url = buildVerifierShareUrl(s, 'https://example.test/kaio/');
  assert.ok(url.startsWith('https://example.test/kaio/#/verifier-view?pack='));
  assert.deepEqual(verifierSummaryFromHash(new URL(url).hash), s);
});

test('malformed payloads decode to null, never throw', () => {
  for (const bad of ['', '!!!', 'aGVsbG8', 'eyJ2IjoyfQ', '%E0%A4%A']) {
    assert.equal(decodeVerifierSummary(bad), null, bad);
  }
  assert.equal(verifierSummaryFromHash('#/verifier-view'), null);
  assert.equal(verifierSummaryFromHash('#/app/verify'), null);
});

test('typical summary fits a scannable offline QR', () => {
  const url = buildVerifierShareUrl(summary(), 'https://shubh0786.github.io/kaio/');
  const assessment = assessShareLink(url);
  assert.equal(assessment.qr, 'ok', `url was ${assessment.chars} chars`);
  const qr = qrEncode(url);
  assert.ok(qr, 'QR encoder accepted the share URL');
  assert.equal(qr.modules.length, qr.size);
});

test('oversized links get an honest too-long caveat', () => {
  const assessment = assessShareLink(`https://x.test/#/${'a'.repeat(3000)}`);
  assert.equal(assessment.qr, 'too-long');
  assert.match(assessment.caveat, /too long for a reliable QR/);
  assert.match(assessment.caveat, /Copy the link/);
});

test('qrEncode returns null beyond local capacity', () => {
  assert.equal(qrEncode('x'.repeat(5000)), null);
  assert.ok(qrEncode('https://example.test/#/verifier-view?pack=abc'));
});
