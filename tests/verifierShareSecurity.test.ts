import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSignedVerifierShareUrl,
  decodeVerifierPayload,
  decodeVerifierSummary,
  encodeSignedVerifierSummary,
  encodeVerifierSummary,
  isStaleVerifierSnapshot,
  verifierPayloadFromHash,
  verifyVerifierSummary,
  MAX_VERIFIER_PAYLOAD_CHARS,
  type VerifierShareSummary,
} from '../src/lib/verifierShare';

/**
 * Audit H7/M7: verifier snapshots are self-reported, so decode must reject
 * implausible/forged-shaped values, oversized payloads are refused before
 * decoding, signed snapshots verify, tampering is detected, and legacy
 * unsigned links still open but are flagged unsigned.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayOffset(daysAgo: number): Date {
  const d = new Date(Date.now() - daysAgo * DAY_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
const isoDay = (daysAgo: number): string => dayOffset(daysAgo).toISOString().slice(0, 10);
const displayDay = (daysAgo: number): string => {
  const d = dayOffset(daysAgo);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

function validSummary(overrides: Partial<VerifierShareSummary> = {}): VerifierShareSummary {
  return {
    version: 1,
    business: 'Majestic Tea Bar Whangaparāoa',
    from: isoDay(28),
    to: isoDay(0),
    generatedAt: new Date().toISOString(),
    totalRecords: 124,
    correctiveActions: 3,
    reviewsOverdue: 1,
    auditEntries: 12,
    sections: [
      { label: 'Temperature logs', count: 84, detail: '4 equipment units' },
      { label: 'Cleaning records', count: 40 },
    ],
    missingDays: [displayDay(2)],
    missingDaysTotal: 1,
    closedDaysTotal: 1,
    ...overrides,
  };
}

/* Craft raw wire payloads the way an attacker with the link format would. */
type Wire = Record<string, unknown>;
function payloadToWire(payload: string): Wire {
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Wire;
}
function wireToPayload(wire: Wire): string {
  return Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url');
}
function mutatedPayload(mutate: (wire: Wire) => void): string {
  const wire = payloadToWire(encodeVerifierSummary(validSummary()));
  mutate(wire);
  return wireToPayload(wire);
}

test('valid unsigned summary still decodes (legacy compat)', () => {
  const s = validSummary();
  assert.deepEqual(decodeVerifierSummary(encodeVerifierSummary(s)), s);
});

test('legacy unsigned payload is flagged unsigned, never valid', async () => {
  const decoded = decodeVerifierPayload(encodeVerifierSummary(validSummary()));
  assert.ok(decoded);
  assert.equal(decoded.signed, false);
  assert.equal(decoded.summary.signature, undefined);
  assert.equal(await verifyVerifierSummary(decoded.summary), 'unsigned');
});

test('decode rejects negative, fractional, huge and non-numeric counts', () => {
  for (const bad of [-1, -9999, 1.5, 0.1, 1_000_001, Number.MAX_SAFE_INTEGER, '124', null]) {
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.tot = bad; })), null, `tot=${bad}`);
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.cor = bad; })), null, `cor=${bad}`);
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.ovd = bad; })), null, `ovd=${bad}`);
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.aud = bad; })), null, `aud=${bad}`);
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.closed = bad; })), null, `closed=${bad}`);
    assert.equal(
      decodeVerifierSummary(mutatedPayload((w) => {
        (w.sec as unknown[][])[0][1] = bad;
      })),
      null,
      `section count=${bad}`,
    );
  }
});

test('decode rejects inconsistent totals (total must equal section sum)', () => {
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.tot = 9999; })), null);
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.tot = 0; })), null);
});

test('decode rejects inverted, invalid and absurd dates', () => {
  // from after to
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.f = isoDay(0); w.t = isoDay(28); })),
    null,
  );
  // not real calendar dates / wrong format
  for (const bad of ['2026-02-30', '2026-13-01', '26-12-2026', '2026/12/26', 'yesterday', '']) {
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.f = bad; })), null, bad);
    assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.t = bad; })), null, bad);
  }
  // range longer than five years
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.f = isoDay(366 * 6); })),
    null,
  );
  // generatedAt absurdly in the future
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.g = new Date(Date.now() + 30 * DAY_MS).toISOString();
    })),
    null,
  );
  // generatedAt before the period it claims to summarise
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.g = new Date(Date.now() - 60 * DAY_MS).toISOString();
    })),
    null,
  );
  // period ending long after generation
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.t = new Date(Date.now() + 400 * DAY_MS).toISOString().slice(0, 10);
    })),
    null,
  );
  // generatedAt garbage
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.g = 'not a date'; })), null);
});

test('decode caps string lengths and section count', () => {
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.b = 'x'.repeat(500); })), null);
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.b = '   '; })), null);
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      (w.sec as unknown[][])[0][0] = 'x'.repeat(200);
    })),
    null,
  );
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      (w.sec as unknown[][])[0][2] = 'x'.repeat(500);
    })),
    null,
  );
  // 33 sections (total kept consistent so only the cap can reject it)
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.sec = Array.from({ length: 33 }, (_, i) => [`Section ${i}`, 1]);
      w.tot = 33;
    })),
    null,
  );
  // duplicate section labels
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      (w.sec as unknown[][])[1][0] = 'Temperature logs';
    })),
    null,
  );
  // no sections at all
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.sec = []; w.tot = 0; })),
    null,
  );
});

test('decode caps and cross-checks missing/closed days', () => {
  // more listed missing days than the link cap
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.miss = Array.from({ length: 32 }, (_, i) => displayDay(i % 28));
      w.missTot = 32;
    })),
    null,
  );
  // total smaller than the listed days
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.missTot = 0; })), null);
  // total inconsistent with a short list
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.missTot = 5; })), null);
  // missing + closed cannot exceed the days in the period
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.missTot = 29; w.closed = 5; })),
    null,
  );
  // missing day outside the period, malformed, or duplicated
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.miss = [displayDay(90)]; })),
    null,
  );
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => { w.miss = ['<script>alert(1)</script>']; })),
    null,
  );
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.miss = [displayDay(2), displayDay(2)];
      w.missTot = 2;
    })),
    null,
  );
});

test('oversized payloads are rejected before decode (M7)', () => {
  assert.equal(decodeVerifierSummary('A'.repeat(MAX_VERIFIER_PAYLOAD_CHARS + 1)), null);
  assert.equal(decodeVerifierSummary('A'.repeat(500_000)), null);
  assert.equal(
    verifierPayloadFromHash(`#/verifier-view?pack=${'A'.repeat(500_000)}`),
    null,
  );
  // A well-formed but bloated payload (huge business name) is also refused.
  const bloated = mutatedPayload((w) => { w.b = 'x'.repeat(20_000); });
  assert.ok(bloated.length > MAX_VERIFIER_PAYLOAD_CHARS);
  assert.equal(decodeVerifierSummary(bloated), null);
});

test('decode rejects unknown keys, wrong versions and stray signature fields', () => {
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.extra = 'x'; })), null);
  assert.equal(decodeVerifierSummary(mutatedPayload((w) => { w.v = 3; })), null);
  assert.equal(
    decodeVerifierSummary(mutatedPayload((w) => {
      w.sig = 'AAAAAAAAAAAAAAAAAAAAAA';
      w.pk = 'AAAAAAAAAAAAAAAAAAAAAA';
      w.fp = 'AAAA-BBBB';
    })),
    null,
    'v1 payload carrying signature fields',
  );
});

test('signed round-trip verifies as valid with fingerprint', async () => {
  const s = validSummary();
  const payload = await encodeSignedVerifierSummary(s);
  const decoded = decodeVerifierPayload(payload);
  assert.ok(decoded);
  assert.equal(decoded.signed, true);
  assert.ok(decoded.summary.signature);
  assert.match(decoded.summary.signature.fingerprint, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  const rest = { ...decoded.summary, signature: undefined };
  delete rest.signature;
  // New signed links carry a 14-day expiry even if the summary lacked one.
  assert.ok(rest.expiresAt);
  assert.equal(
    Date.parse(rest.expiresAt as string) - Date.parse(s.generatedAt),
    14 * DAY_MS,
  );
  delete rest.expiresAt;
  assert.deepEqual(rest, s);
  assert.equal(decoded.expired, false);
  assert.equal(decoded.legacyNoExpiry, false);
  assert.equal(await verifyVerifierSummary(decoded.summary), 'valid');
});

test('signed share URL parses back from the hash and verifies', async () => {
  const url = await buildSignedVerifierShareUrl(
    validSummary(),
    'https://example.test/kaio/',
  );
  assert.ok(url.startsWith('https://example.test/kaio/#/verifier-view?pack='));
  const decoded = verifierPayloadFromHash(new URL(url).hash);
  assert.ok(decoded);
  assert.equal(decoded.signed, true);
  assert.equal(await verifyVerifierSummary(decoded.summary), 'valid');
});

test('tampering with a signed summary fails verification', async () => {
  const payload = await encodeSignedVerifierSummary(validSummary());

  // Inflate the numbers in the wire, keeping the original signature.
  const wire = payloadToWire(payload);
  wire.cor = 0;
  wire.ovd = 0;
  wire.miss = [];
  wire.missTot = 0;
  const tampered = decodeVerifierPayload(wireToPayload(wire));
  assert.ok(tampered, 'tampered payload still decodes structurally');
  assert.equal(await verifyVerifierSummary(tampered.summary), 'invalid');

  // Rename the business.
  const renamed = payloadToWire(payload);
  renamed.b = 'Perfect Compliance Café';
  const renamedDecoded = decodeVerifierPayload(wireToPayload(renamed));
  assert.ok(renamedDecoded);
  assert.equal(await verifyVerifierSummary(renamedDecoded.summary), 'invalid');

  // Backdate/refresh the generation time.
  const redated = payloadToWire(payload);
  redated.g = new Date(Date.now() - DAY_MS).toISOString();
  const redatedDecoded = decodeVerifierPayload(wireToPayload(redated));
  assert.ok(redatedDecoded);
  assert.equal(await verifyVerifierSummary(redatedDecoded.summary), 'invalid');

  // Swap in a different fingerprint than the public key's.
  const refingerprinted = payloadToWire(payload);
  refingerprinted.fp =
    refingerprinted.fp === 'AAAA-BBBB-CCCC-DDDD' ? 'CCCC-DDDD-AAAA-BBBB' : 'AAAA-BBBB-CCCC-DDDD';
  const refpDecoded = decodeVerifierPayload(wireToPayload(refingerprinted));
  assert.ok(refpDecoded);
  assert.equal(await verifyVerifierSummary(refpDecoded.summary), 'invalid');

  // Corrupt the signature itself.
  const corrupted = payloadToWire(payload);
  const sig = corrupted.sig as string;
  corrupted.sig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
  const corruptedDecoded = decodeVerifierPayload(wireToPayload(corrupted));
  assert.ok(corruptedDecoded);
  assert.equal(await verifyVerifierSummary(corruptedDecoded.summary), 'invalid');

  // Strip the signature fields and downgrade to v1: opens, but unsigned.
  const stripped = payloadToWire(payload);
  stripped.v = 1;
  delete stripped.sig;
  delete stripped.pk;
  delete stripped.fp;
  const strippedDecoded = decodeVerifierPayload(wireToPayload(stripped));
  assert.ok(strippedDecoded);
  assert.equal(strippedDecoded.signed, false);
  assert.equal(await verifyVerifierSummary(strippedDecoded.summary), 'unsigned');
});

test('signed payload missing a signature field is rejected at decode', async () => {
  const payload = await encodeSignedVerifierSummary(validSummary());
  for (const field of ['sig', 'pk', 'fp']) {
    const wire = payloadToWire(payload);
    delete wire[field];
    assert.equal(decodeVerifierSummary(wireToPayload(wire)), null, field);
  }
});

test('encodeSignedVerifierSummary refuses to sign an invalid summary', async () => {
  await assert.rejects(() =>
    encodeSignedVerifierSummary(validSummary({ totalRecords: -5 })),
  );
  await assert.rejects(() =>
    encodeSignedVerifierSummary(validSummary({ business: 'x'.repeat(500) })),
  );
});

test('stale snapshots are detectable for the age warning', () => {
  const fresh = validSummary();
  assert.equal(isStaleVerifierSnapshot(fresh), false);
  const old = validSummary({
    from: isoDay(48),
    to: isoDay(20),
    generatedAt: new Date(Date.now() - 20 * DAY_MS).toISOString(),
    missingDays: [displayDay(22)],
  });
  // An old-but-genuine snapshot still decodes; the view warns on its age.
  const decoded = decodeVerifierSummary(encodeVerifierSummary(old));
  assert.ok(decoded);
  assert.equal(isStaleVerifierSnapshot(decoded), true);
});

/* ---- Phase 0 expiry + legacy links ---- */
test('expired signed link decodes labelled expired; extending expiry breaks signature', async () => {
  const generatedAt = new Date(Date.now() - 20 * DAY_MS).toISOString();
  const payload = await encodeSignedVerifierSummary(validSummary({ generatedAt }));
  const decoded = decodeVerifierPayload(payload);
  assert.ok(decoded);
  assert.equal(decoded.signed, true);
  assert.equal(decoded.expired, true);
  assert.equal(decoded.legacyNoExpiry, false);
  assert.equal(await verifyVerifierSummary(decoded.summary), 'expired');

  const wire = payloadToWire(payload);
  wire.exp = new Date(Date.now() + 14 * DAY_MS).toISOString(); // attacker extends
  const tampered = decodeVerifierPayload(wireToPayload(wire));
  assert.ok(tampered);
  assert.equal(await verifyVerifierSummary(tampered.summary), 'invalid');
});

test('legacy v2 signed link (no expiry, 32-bit fingerprint) still verifies, labelled legacy', async () => {
  const { canonicalJson, signPayloadText, legacyPayloadFingerprint } =
    await import('../src/lib/payloadSign');
  const wire = payloadToWire(encodeVerifierSummary(validSummary()));
  wire.v = 2;
  delete wire.exp;
  const { signature, publicKey } = await signPayloadText(canonicalJson(wire));
  wire.sig = signature;
  wire.pk = publicKey;
  wire.fp = await legacyPayloadFingerprint(publicKey);
  assert.match(wire.fp as string, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  const decoded = decodeVerifierPayload(wireToPayload(wire));
  assert.ok(decoded);
  assert.equal(decoded.signed, true);
  assert.equal(decoded.expired, false);
  assert.equal(decoded.legacyNoExpiry, true);
  assert.equal(await verifyVerifierSummary(decoded.summary), 'valid');
});

test('legacy unsigned link is labelled legacy with no expiry', () => {
  const decoded = decodeVerifierPayload(encodeVerifierSummary(validSummary()));
  assert.ok(decoded);
  assert.equal(decoded.legacyNoExpiry, true);
  assert.equal(decoded.expired, false);
});
