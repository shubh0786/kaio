import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAX_MENU_PHOTO_CHARS,
  decodeMenuLink,
  encodeMenuHash,
  encodeMenuLink,
  isAllowedMenuPhoto,
  loadMenu,
  saveMenu,
  type MenuItem,
} from '../src/lib/menuAssistant';
import { safeDocumentHref, sanitizeDocuments } from '../src/lib/chompAdmin';
import { installLocalStorageStub } from './localStorageStub';

installLocalStorageStub();

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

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

function encodePayload(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/* M6 — legacy / no-date QR age-unknown */

test('M6: legacy v1 menu link is age-unknown and stale, never fresh', async () => {
  const decoded = await decodeMenuLink(encodeMenuHash([item({})]));
  assert.ok(decoded);
  assert.equal(decoded.verification, 'unverified');
  assert.equal(decoded.generatedAt, null);
  assert.equal(decoded.ageUnknown, true);
  assert.equal(decoded.stale, true);
});

test('M6: unsigned v2 with missing/invalid date is age-unknown', async () => {
  for (const envelope of [
    { v: 2, b: 'Café', i: [{ n: 'Soup', a: [] }] },
    { v: 2, b: 'Café', g: 'not-a-date', i: [{ n: 'Soup', a: [] }] },
  ]) {
    const decoded = await decodeMenuLink(encodePayload(envelope));
    assert.ok(decoded);
    assert.equal(decoded.ageUnknown, true);
    assert.equal(decoded.stale, true);
  }
});

test('M6: dated signed menu is not age-unknown', async () => {
  const encoded = await encodeMenuLink([item({})], {
    businessName: 'Majestic Tea Bar',
    generatedAt: '2026-12-26T00:00:00.000Z',
  });
  assert.ok(encoded);
  const decoded = await decodeMenuLink(encoded.payload, new Date('2026-12-27T00:00:00Z'));
  assert.ok(decoded);
  assert.equal(decoded.ageUnknown, false);
  assert.equal(decoded.stale, false);
});

test('M6/M9: customer UI shows age-unknown + handover warnings', () => {
  const ask = read('src/components/AskKaio.tsx');
  assert.match(ask, /ageUnknown/);
  assert.match(ask, /age is unknown/);
  assert.match(ask, /Confirm allergens with staff/);
  assert.match(ask, /Don’t hand customers your unlocked café tablet/);
  const verifier = read('src/components/VerifierShare.tsx');
  assert.match(verifier, /Don’t hand your verifier your unlocked café tablet/);
});

/* M10 — beta shared-data warning + destructive-action guard wiring */

test('M10: beta warning text and blocked labels live in BetaBadge', () => {
  const badge = read('src/components/BetaBadge.tsx');
  assert.match(badge, /shares this device’s live Kaio data/);
  assert.match(badge, /same records, PINs and audit/);
  assert.match(badge, /Full reset, restore, clear-today and demo are disabled in beta/);
  for (const label of [
    'try demo venue',
    'clear today',
    'full reset',
    'delete everything',
    'restore from backup',
    'restore from file',
    'restore and overwrite',
  ]) {
    assert.ok(badge.includes(`'${label}'`), label);
  }
  // Recovery path must not be blocked.
  assert.match(badge, /startsWith\('exit demo'\)/);
});

test('M10: App wires beta banner + capture-phase guard, beta-only', () => {
  const app = read('src/App.tsx');
  assert.match(app, /isBetaBuild\(\)/);
  assert.match(app, /BETA_SHARED_DATA_WARNING/);
  assert.match(app, /isBetaBlockedActionLabel/);
  assert.match(app, /addEventListener\('click', stopBlocked, true\)/);
  assert.match(app, /Select backup file/);
  assert.match(app, /button\.disabled = true/);
});

/* M8 — no qrserver anywhere in owned QR code */

test('M8: qrCode has no stale qrserver comment/reference', () => {
  assert.ok(!read('src/lib/qrCode.ts').includes('qrserver'));
  assert.ok(!read('src/components/AskKaio.tsx').includes('qrserver'));
  assert.ok(!read('src/components/VerifierShare.tsx').includes('qrserver'));
});

/* L1 — photo allowlist on load/save (restore lands in storage, load sanitises) */

test('L1: only capped inline raster photos are allowed', () => {
  assert.equal(isAllowedMenuPhoto('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isAllowedMenuPhoto('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isAllowedMenuPhoto('https://evil.example/track.gif'), false);
  assert.equal(isAllowedMenuPhoto('javascript:alert(1)'), false);
  assert.equal(isAllowedMenuPhoto('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isAllowedMenuPhoto('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isAllowedMenuPhoto('data:image/jpeg;base64,not base64!'), false);
  assert.equal(
    isAllowedMenuPhoto(`data:image/jpeg;base64,${'A'.repeat(MAX_MENU_PHOTO_CHARS)}`),
    false,
  );
  assert.equal(isAllowedMenuPhoto(undefined), false);
  assert.equal(isAllowedMenuPhoto(123), false);
});

test('L1: loadMenu strips external/oversized photos, keeps inline ones', () => {
  const store = installLocalStorageStub();
  store.setItem(
    'kaio-menu-items',
    JSON.stringify([
      { ...item({ id: 'a' }), photo: 'https://evil.example/x.jpg' },
      { ...item({ id: 'b' }), photo: 'data:image/jpeg;base64,/9j/4AAQ' },
      {
        ...item({ id: 'c' }),
        photo: `data:image/jpeg;base64,${'A'.repeat(MAX_MENU_PHOTO_CHARS)}`,
      },
    ]),
  );
  const loaded = loadMenu();
  assert.equal(loaded[0].photo, undefined);
  assert.equal(loaded[1].photo, 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(loaded[2].photo, undefined);

  saveMenu([item({ photo: 'https://evil.example/x.jpg' })]);
  assert.equal(loadMenu()[0].photo, undefined);
});

/* L3 — document href scheme allowlist */

test('L3: safeDocumentHref allows only https/http/mailto', () => {
  assert.equal(safeDocumentHref('https://drive.example/doc'), 'https://drive.example/doc');
  assert.equal(safeDocumentHref('http://example.nz/doc'), 'http://example.nz/doc');
  assert.equal(safeDocumentHref('mailto:owner@example.nz'), 'mailto:owner@example.nz');
  assert.equal(safeDocumentHref('  https://example.nz/doc  '), 'https://example.nz/doc');
  for (const bad of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.example/doc',
    '/relative/path',
    'https://exa mple.nz',
    'java\tscript:alert(1)',
    'mailto:no-at-sign',
    '',
    42,
    null,
  ]) {
    assert.equal(safeDocumentHref(bad), '', String(bad));
  }
});

test('L3: sanitizeDocuments strips unsafe links on load/save path', () => {
  const docs = sanitizeDocuments([
    { title: 'Plan', link: 'javascript:alert(1)' },
    { title: 'Licence', link: 'https://example.nz/licence' },
  ]);
  assert.equal(docs[0].link, '');
  assert.equal(docs[1].link, 'https://example.nz/licence');
  assert.match(read('src/components/ChompAdmin.tsx'), /safeDocumentHref\(d\.link\)/);
});

/* L5 — meta-CSP present and conservative */

test('L5: index.html carries enforcing meta-CSP allowing fonts/PWA', () => {
  const html = read('index.html');
  const match = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(match, 'CSP meta present');
  const csp = match[1];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.match(csp, /manifest-src 'self'/);
  assert.ok(!csp.includes('Report-Only'));
});
