import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * E5 guards: real PNG PWA icons (180/192/512 + maskable) generated
 * from the existing mark, referenced by manifest + index.html, and
 * the precache diet — exceljs/jspdf stay lazy dynamic imports and
 * out of the Workbox precache.
 */

const root = join(__dirname, '..', '..');

function pngSize(file: string): { width: number; height: number } {
  const buf = readFileSync(join(root, 'public', file));
  assert.deepEqual(
    [...buf.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    `${file} is a PNG`,
  );
  // IHDR width/height are big-endian uint32 at bytes 16..24.
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('PWA PNG icons exist at 180/192/512 plus maskable variants', () => {
  assert.deepEqual(pngSize('kaio-icon-180.png'), { width: 180, height: 180 });
  assert.deepEqual(pngSize('kaio-icon-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngSize('kaio-icon-512.png'), { width: 512, height: 512 });
  assert.deepEqual(pngSize('kaio-icon-maskable-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngSize('kaio-icon-maskable-512.png'), { width: 512, height: 512 });
});

test('manifest and apple-touch-icon reference the PNG icons', () => {
  const vite = readFileSync(join(root, 'vite.config.ts'), 'utf8');
  for (const name of [
    'kaio-icon-192.png', 'kaio-icon-512.png',
    'kaio-icon-maskable-192.png', 'kaio-icon-maskable-512.png',
  ]) {
    assert.ok(vite.includes(name), `manifest references ${name}`);
  }
  assert.match(vite, /purpose: 'maskable'/);
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /apple-touch-icon" sizes="180x180" href="kaio-icon-180\.png"/);
});

test('precache diet: export libs and install icons are glob-ignored', () => {
  const vite = readFileSync(join(root, 'vite.config.ts'), 'utf8');
  for (const pattern of [
    "'**/exceljs*.js'", "'**/jspdf*.js'",
    "'**/kaio-icon-*.png'", "'**/kaio-icon-maskable-*.png'",
  ]) {
    assert.ok(vite.includes(pattern), `globIgnores includes ${pattern}`);
  }
  // Runtime caching keeps first-use exports working offline afterwards.
  assert.match(vite, /kaio-export-libs/);
});

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(ts|tsx)$/.test(entry)) yield path;
  }
}

test('exceljs/jspdf are only ever dynamic (or type-only) imports in src', () => {
  const offenders: string[] = [];
  for (const file of sourceFiles(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+['"](exceljs|jspdf[^'"]*)['"]/gm)) {
      offenders.push(`${file}: static import of ${match[1]}`);
    }
  }
  assert.deepEqual(offenders, []);
  // And the lazy entry points really do dynamic-import them.
  const exportPdf = readFileSync(join(root, 'src/lib/exportPdf.ts'), 'utf8');
  assert.match(exportPdf, /import\('jspdf'\)/);
});
