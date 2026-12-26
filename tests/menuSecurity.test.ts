import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  askMenu,
  decodeMenuHash,
  decodeMenuLink,
  encodeMenuHash,
  encodeMenuLink,
  MAX_MENU_DECODE_CHARS,
  type MenuItem,
} from '../src/lib/menuAssistant';
import { installLocalStorageStub } from './localStorageStub';

installLocalStorageStub();

function item(overrides: Partial<MenuItem>): MenuItem {
  return {
    id: 'satay',
    name: 'Satay Chicken',
    description: 'Grilled chicken, peanut sauce',
    ingredients: ['chicken', 'peanut'],
    category: 'Lunch',
    allergens: ['peanut'],
    mayContain: [],
    dietary: [],
    approved: true,
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

function decodePayload(payload: string): Record<string, unknown> {
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(base64, 'base64').toString('utf8')) as Record<string, unknown>;
}

function encodePayload(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

test('signed v2 link: roundtrip verifies with venue, date, fingerprint', async () => {
  const encoded = await encodeMenuLink([item({}), item({ id: 'draft', approved: false })], {
    businessName: 'Majestic Tea Bar',
    generatedAt: '2026-12-26T00:00:00.000Z',
  });
  assert.ok(encoded);
  assert.equal(encoded.signed, true);
  assert.match(encoded.fingerprint ?? '', /^[0-9A-F]{4}-[0-9A-F]{4}$/);

  const decoded = await decodeMenuLink(encoded.payload, new Date('2026-12-27T00:00:00Z'));
  assert.ok(decoded);
  assert.equal(decoded.verification, 'verified');
  assert.equal(decoded.businessName, 'Majestic Tea Bar');
  assert.equal(decoded.generatedAt, '2026-12-26T00:00:00.000Z');
  assert.equal(decoded.fingerprint, encoded.fingerprint);
  assert.equal(decoded.stale, false);
  assert.deepEqual(decoded.items.map((i) => i.name), ['Satay Chicken']);
  assert.deepEqual(decoded.items[0].allergens, ['peanut']);

  // The sync legacy decoder must not bypass signature checking.
  assert.equal(decodeMenuHash(encoded.payload), null);
});

test('tampered signed link fails verification and withholds items', async () => {
  const encoded = await encodeMenuLink([item({})], {
    businessName: 'Majestic Tea Bar',
    generatedAt: '2026-12-26T00:00:00.000Z',
  });
  assert.ok(encoded);
  const envelope = decodePayload(encoded.payload);
  // Attacker strips the peanut allergen but keeps signature/key/fingerprint.
  const items = envelope.i as Array<Record<string, unknown>>;
  items[0].a = [];
  const tampered = await decodeMenuLink(encodePayload(envelope));
  assert.ok(tampered);
  assert.equal(tampered.verification, 'failed');
  assert.deepEqual(tampered.items, []);

  // Fingerprint swapped to another code also fails.
  const envelope2 = decodePayload(encoded.payload);
  envelope2.f = '0000-0000';
  const swapped = await decodeMenuLink(encodePayload(envelope2));
  assert.equal(swapped?.verification, 'failed');
  assert.deepEqual(swapped?.items, []);
});

test('legacy unsigned v1 link decodes as unverified (printed QR compat)', async () => {
  const legacy = encodeMenuHash([item({})]);
  assert.ok(legacy);
  const decoded = await decodeMenuLink(legacy);
  assert.ok(decoded);
  assert.equal(decoded.verification, 'unverified');
  assert.equal(decoded.businessName, '');
  assert.equal(decoded.generatedAt, null);
  assert.equal(decoded.fingerprint, null);
  assert.deepEqual(decoded.items.map((i) => i.name), ['Satay Chicken']);
});

test('unsigned v2 envelope (signing unavailable fallback shape) is unverified', async () => {
  const payload = encodePayload({
    v: 2,
    b: 'Some Café',
    g: '2026-12-26T00:00:00.000Z',
    i: [{ i: 'x', n: 'Toast', d: '', g: [], c: 'Breakfast', a: ['gluten'], m: [], t: [] }],
  });
  const decoded = await decodeMenuLink(payload, new Date('2026-12-27T00:00:00Z'));
  assert.equal(decoded?.verification, 'unverified');
  assert.equal(decoded?.businessName, 'Some Café');
  assert.equal(decoded?.items.length, 1);
});

test('stale signed menu is flagged after 30 days', async () => {
  const encoded = await encodeMenuLink([item({})], {
    businessName: 'Majestic Tea Bar',
    generatedAt: '2026-11-01T00:00:00.000Z',
  });
  assert.ok(encoded);
  const decoded = await decodeMenuLink(encoded.payload, new Date('2026-12-26T00:00:00Z'));
  assert.equal(decoded?.verification, 'verified');
  assert.equal(decoded?.stale, true);
});

test('oversized payloads and fields are rejected before rendering (M7)', async () => {
  assert.equal(await decodeMenuLink('A'.repeat(MAX_MENU_DECODE_CHARS + 1)), null);
  assert.equal(decodeMenuHash('A'.repeat(MAX_MENU_DECODE_CHARS + 1)), null);

  const tooMany = encodePayload(
    Array.from({ length: 201 }, (_, i) => ({
      i: `item-${i}`, n: `Item ${i}`, d: '', g: [], c: 'Menu', a: [], m: [], t: [],
    })),
  );
  assert.equal(await decodeMenuLink(tooMany), null);

  const hugeField = encodePayload([
    { i: 'x', n: 'N'.repeat(201), d: '', g: [], c: 'Menu', a: [], m: [], t: [] },
  ]);
  assert.equal(await decodeMenuLink(hugeField), null);

  const hugeIngredients = encodePayload([
    {
      i: 'x', n: 'Toast', d: '', c: 'Menu', a: [], m: [], t: [],
      g: Array.from({ length: 51 }, (_, i) => `ingredient-${i}`),
    },
  ]);
  assert.equal(await decodeMenuLink(hugeIngredients), null);
});

test('link photos are stripped on decode', async () => {
  const payload = encodePayload([
    {
      id: 'x', name: 'Toast', description: '', ingredients: [], category: 'Menu',
      allergens: [], mayContain: [], dietary: [], approved: true,
      photo: 'https://evil.example/track.png',
    },
  ]);
  const decoded = await decodeMenuLink(payload);
  assert.equal(decoded?.items[0].photo, undefined);
});

test('unverified answers carry no "approved menu" trust language', () => {
  const answer = askMenu([item({})], 'Does Satay Chicken contain peanut?', {
    provenance: 'unverified',
  });
  assert.match(answer.answer, /not verified/);
  assert.doesNotMatch(answer.answer, /approved menu/);
  assert.doesNotMatch(answer.warning, /café has approved/);

  const verified = askMenu([item({})], 'Does Satay Chicken contain peanut?', {
    provenance: 'verified',
  });
  assert.match(verified.answer, /signed menu/);
});
