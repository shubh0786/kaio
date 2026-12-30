import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Honesty-copy guardrails: marketing/About copy must not overclaim
   tamper protection or verifier readiness, must caveat 4-year retention
   against the sole on-device copy, must disclose Google Fonts, and
   landing counts must be derived from the lists they describe. */

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const beta = read('src/components/BetaLanding.tsx');
const landing = read('src/components/LandingPage.tsx');
const about = read('src/components/AboutPage.tsx');
const backupCard = read('src/components/BackupStatusCard.tsx');
const indexHtml = read('index.html');

test('no tampering-blocked or invented verifier/menu claims', () => {
  for (const src of [beta, landing]) {
    assert.doesNotMatch(src, /tampering is blocked/i);
    assert.doesNotMatch(src, /value=\{98\}|verifier[^<]{0,40}98|score 98/i);
    assert.doesNotMatch(src, /value=\{62\}|62 items/);
  }
  // Signed QR is tamper-evident (altered links fail verification), not blocked.
  assert.match(beta, /tamper-evident: altered links fail verification/);
  // Illustrated verifier screens match the real screenshot (score 33).
  assert.match(beta, /verifier readiness score 33/);
  assert.doesNotMatch(beta, /84%/);
});

test('landing counts are derived from the lists they count', () => {
  const featureCount = (beta.match(/\{ tag: '/g) ?? []).length;
  assert.ok(featureCount > 0);
  assert.match(beta, /value=\{FEATURES\.length\}/);
  assert.match(beta, /all \{FEATURES\.length\} features/);
  assert.doesNotMatch(beta, /\/ 13|all 13 features|value=\{13\}/);

  const modules = landing.match(/const MODULES = \[([\s\S]*?)\];/);
  assert.ok(modules);
  assert.equal((modules[1].match(/'/g) ?? []).length / 2, 12);
  assert.match(landing, /num: <>\{MODULES\.length\}<\/>/);
  assert.doesNotMatch(landing, /13<em>\+<\/em>/);
  // The 92 verifier mock is labelled demo data wherever it appears.
  assert.match(landing, /Verifier score · demo/);
});

test('4-year retention is caveated with the sole-copy backup warning', () => {
  for (const src of [beta, landing, about]) {
    assert.match(src, /sole copy/);
    assert.match(src, /4-year|4 years|at least four years/);
    assert.match(src, /back ?up off-device|export a backup off-device|export backups off-device/i);
  }
  assert.match(backupCard, /sole copy/);
  assert.match(backupCard, /at least 4 years/);
  // No unqualified promise that Kaio keeps records for four years.
  assert.doesNotMatch(landing, /Records stay searchable for the four years/);
  assert.doesNotMatch(landing, /Four years of records, searchable/);
});

test('Google Fonts use is disclosed wherever records-on-device is claimed', () => {
  assert.match(indexHtml, /fonts\.googleapis\.com/); // premise: font is remote
  for (const src of [beta, landing, about]) {
    assert.match(src, /Google Fonts/);
    assert.match(src, /IP address and browser details/);
  }
  assert.doesNotMatch(about, /Nothing is sent to any server/);
  assert.doesNotMatch(landing, /nothing is sent to a server/);
});
