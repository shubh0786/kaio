import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * D3 (CSS bugs) / D4 (a11y) regression guards, 31 Dec 2026.
 * Source-level checks: these invariants are about which rules exist
 * and win, which a unit test cannot render.
 */
const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

test('D3: badge rules are defined once in index.css', () => {
  const css = read('src/index.css');
  for (const cls of ['badge-success', 'badge-warn', 'badge-danger', 'status-badge']) {
    const base = css.match(new RegExp(`^\\.${cls} \\{`, 'gm')) ?? [];
    assert.equal(base.length, 1, `.${cls} base rule should appear once`);
  }
});

test('D3: kinput error border covers class and aria-invalid, incl. design.css', () => {
  const css = read('src/index.css');
  const design = read('src/components/design.css');
  assert.match(css, /\.kinput\[aria-invalid="true"\]/);
  assert.match(design, /html\[data-design="new"\] \.kinput\.kinput-error/);
  assert.match(design, /html\[data-design="new"\] \.kinput\[aria-invalid="true"\]:focus/);
  // Native checkbox/radio must not inherit text-field chrome / 44px height.
  assert.match(design, /input\[type="checkbox"\][^{]*\{[^}]*min-height:0/);
});

test('D3: dead splash CSS and Vite boilerplate asset are gone', () => {
  const css = read('src/index.css');
  assert.ok(!css.includes('.crown-svg'));
  assert.ok(!css.includes('.splash-particle'));
  assert.equal(existsSync(join(root, 'src/assets/react.svg')), false);
});

test('D3: ThemeTransition uses theme tokens, aria-hidden, reduced motion', () => {
  const tsx = read('src/components/ThemeTransition.tsx');
  assert.ok(!tsx.includes('#5eead4') && !tsx.includes('#14b8a6') && !tsx.includes('#0f1419'));
  assert.match(tsx, /aria-hidden="true"/);
  assert.match(tsx, /data-target=\{target\}/);
  const css = read('src/index.css');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.theme-wipe, \.theme-stage \{ display: none; \}/);
});

test('D4: shared Sheet and InputField generate ids with useId', () => {
  const sheet = read('src/components/Sheet.tsx');
  assert.match(sheet, /useId\(\)/);
  assert.match(sheet, /aria-labelledby=\{title \? titleId : undefined\}/);
  const input = read('src/components/ui/InputField.tsx');
  assert.match(input, /useId\(\)/);
  assert.match(input, /export function TextareaField/);
});

test('D4: switches/checkboxes expose role + aria-checked (Space via native button)', () => {
  assert.match(read('src/components/FourWeekReview.tsx'), /role="switch"\s*\n\s*aria-checked=\{!!form\.answers\[q\.key\]\}/);
  assert.match(read('src/components/PinSettings.tsx'), /role="switch"\s*\n\s*aria-checked=\{enabled\}/);
  assert.equal(count(read('src/components/SuppliersDeliveries.tsx'), 'role="checkbox" aria-checked={checked}'), 2);
  // GuidedFlow row: Space/Enter only when the row itself has focus,
  // so the nested Details button keeps its own Space activation.
  assert.match(read('src/components/GuidedFlow.tsx'), /e\.target !== e\.currentTarget/);
});

test('D4: 44px targets for toggle, pills, tabs, steppers', () => {
  const css = read('src/index.css');
  assert.match(css, /button\.toggle \{ height: 44px; min-height: 44px; min-width: 44px; \}/);
  assert.match(css, /\.ca-pill \{ min-height: 44px;/);
  assert.match(css, /\.filter-tab \{\n {2}min-height: 44px;/);
  assert.match(css, /\.setup-step-btn \{ width: 44px; height: 44px;/);
});
