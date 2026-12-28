import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalJson,
  payloadFingerprint,
  signPayloadText,
  verifyPayloadText,
} from '../src/lib/payloadSign';
import { installLocalStorageStub } from './localStorageStub';

installLocalStorageStub();

test('canonicalJson: deterministic regardless of key order, nested too', () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } }),
    canonicalJson({ a: { c: 'x', d: [3, { y: 2, z: 1 }] }, b: 1 }),
  );
  assert.equal(canonicalJson({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(canonicalJson([undefined, Number.NaN]), '[null,null]');
  assert.equal(canonicalJson('héllo'), '"héllo"');
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => canonicalJson(circular), TypeError);
});

test('sign + verify roundtrip; tampered text fails', async () => {
  const text = canonicalJson({ v: 2, b: 'Majestic', i: [{ n: 'Satay', a: ['peanut'] }] });
  const { signature, publicKey, fingerprint } = await signPayloadText(text);
  assert.match(signature, /^[A-Za-z0-9_-]+$/);
  assert.match(publicKey, /^[A-Za-z0-9_-]+$/);
  assert.match(fingerprint, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(await verifyPayloadText(text, signature, publicKey), true);
  // Allergen removed after signing -> must not verify.
  const tampered = canonicalJson({ v: 2, b: 'Majestic', i: [{ n: 'Satay', a: [] }] });
  assert.equal(await verifyPayloadText(tampered, signature, publicKey), false);
  assert.equal(await verifyPayloadText(text, signature.slice(0, -2) + 'AA', publicKey), false);
  assert.equal(await verifyPayloadText(text, 'not-a-signature', publicKey), false);
  assert.equal(await verifyPayloadText(text, signature, 'not-a-key'), false);
});

test('device key is stable across calls; fingerprint is stable', async () => {
  const first = await signPayloadText('one');
  const second = await signPayloadText('two');
  assert.equal(first.publicKey, second.publicKey);
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(await payloadFingerprint(first.publicKey), first.fingerprint);
  assert.equal(await payloadFingerprint(first.publicKey), await payloadFingerprint(first.publicKey));
  // Private key persisted under the documented key (backup must exclude it).
  assert.ok(localStorage.getItem('kaio-device-signing-key-v1'));
});

test('fingerprint is 64-bit; legacy 32-bit form is recognised as legacy', async () => {
  const { legacyPayloadFingerprint, matchPayloadFingerprint } =
    await import('../src/lib/payloadSign');
  const { publicKey, fingerprint } = await signPayloadText('x');
  assert.match(fingerprint, /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
  const legacy = await legacyPayloadFingerprint(publicKey);
  assert.match(legacy, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.ok(fingerprint.startsWith(legacy)); // same digest, longer slice
  assert.equal(await matchPayloadFingerprint(fingerprint, publicKey), 'current');
  assert.equal(await matchPayloadFingerprint(legacy, publicKey), 'legacy');
  assert.equal(await matchPayloadFingerprint('AAAA-BBBB-CCCC-DDDD', publicKey), 'mismatch');
});
