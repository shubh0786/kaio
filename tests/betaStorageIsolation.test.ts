import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';
import {
  BETA_STORAGE_PREFIX,
  installBetaStorageShim,
  isBetaStorage,
  listCurrentKaioEntries,
  logicalStorageKey,
  physicalStorageKey,
  setBetaStorageForTests,
  uninstallBetaStorageShim,
} from '../src/lib/storageNamespace';
import { loadStr, save, saveStr, ensureSchemaVersion } from '../src/lib/storage';
import { STORAGE_KEYS, hasExistingKaioData } from '../src/lib/storageKeys';
import { gatherBackupData, restoreBackup } from '../src/lib/backup';
import { enterDemoMode, exitDemoMode, fullReset, hasDemoSnapshot, DEMO_SNAPSHOT_KEY } from '../src/lib/demoMode';
import { recordPinFailure, resetPinThrottle, startPinSession, clearPinSession, PIN_SESSION_KEY } from '../src/lib/pinAuth';
import { signPayloadText, DEVICE_SIGNING_KEY } from '../src/lib/payloadSign';

let store: Stub;
let sessionStore: Stub;

function rawKeys(s: Stub = store): string[] {
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) keys.push(s.key(i) as string);
  return keys.sort();
}

beforeEach(() => {
  store = installLocalStorageStub();
  sessionStore = new LocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = sessionStore;
  setBetaStorageForTests(null);
});

afterEach(() => {
  setBetaStorageForTests(null);
  uninstallBetaStorageShim(LocalStorageStub.prototype as never);
});

function goBeta() {
  setBetaStorageForTests(true);
  // Direct-storage call sites in pinAuth/payloadSign go through the shim,
  // exactly as Storage.prototype does in a beta browser build.
  assert.equal(installBetaStorageShim(LocalStorageStub.prototype as never), true);
}

test('live keys are exactly the historical keys (no prefix, no migration)', () => {
  setBetaStorageForTests(false);
  assert.equal(isBetaStorage(), false);
  assert.equal(physicalStorageKey('kaio-venue-title'), 'kaio-venue-title');
  assert.equal(physicalStorageKey('cafe-recorder'), 'cafe-recorder');
  saveStr(STORAGE_KEYS.venueTitle, 'Live Cafe');
  save(STORAGE_KEYS.tempRecords, [{ unitId: 'fridge-1' }]);
  ensureSchemaVersion();
  assert.deepEqual(rawKeys(), ['cafe-tl-records', 'kaio-schema-version', 'kaio-venue-title']);
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe');
});

test('beta prefixes every central-storage key and cannot read live data', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  store.setItem('cafe-theme', 'dark');
  goBeta();
  assert.equal(physicalStorageKey('kaio-venue-title'), 'beta:kaio-venue-title');
  assert.equal(physicalStorageKey('beta:kaio-venue-title'), 'beta:kaio-venue-title', 'idempotent');
  // Beta sees an empty device, not the live café.
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), '');
  assert.equal(loadStr(STORAGE_KEYS.theme), '');
  assert.equal(hasExistingKaioData(), false);
  saveStr(STORAGE_KEYS.venueTitle, 'Beta Cafe');
  saveStr(STORAGE_KEYS.theme, 'light');
  saveStr(STORAGE_KEYS.design, 'new');
  save(STORAGE_KEYS.tempRecords, [{ unitId: 'beta-fridge' }]);
  ensureSchemaVersion();
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Beta Cafe');
  // Live values untouched, beta values only under beta: physical keys.
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe');
  assert.equal(store.peek('beta:kaio-venue-title'), 'Beta Cafe');
  assert.equal(store.peek('cafe-theme'), 'dark');
  assert.equal(store.peek('beta:cafe-theme'), 'light');
  assert.equal(store.peek('beta:kaio-design'), 'new');
  assert.ok(!rawKeys().includes('kaio-design'));
  assert.equal(hasExistingKaioData(), true);
  // Website theme key (direct call site in LandingPage) namespaces too.
  assert.equal(physicalStorageKey('kaio-website-theme'), 'beta:kaio-website-theme');
});

test('live sweeps cannot see beta keys and vice versa', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  store.setItem('beta:kaio-venue-title', 'Beta Cafe');
  store.setItem('beta:cafe-tl-records', '[{"unitId":"b"}]');
  setBetaStorageForTests(false);
  assert.deepEqual(listCurrentKaioEntries(), [['kaio-venue-title', 'Live Cafe']]);
  goBeta();
  assert.deepEqual(
    listCurrentKaioEntries().sort(),
    [['cafe-tl-records', '[{"unitId":"b"}]'], ['kaio-venue-title', 'Beta Cafe']],
  );
  assert.equal(logicalStorageKey('beta:kaio-venue-title'), 'kaio-venue-title');
  assert.equal(BETA_STORAGE_PREFIX, 'beta:');
});

test('beta backup gathers only beta data, file keys stay logical', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  store.setItem('cafe-staff-list', '[{"id":"live"}]');
  goBeta();
  saveStr(STORAGE_KEYS.venueTitle, 'Beta Cafe');
  save(STORAGE_KEYS.staffList, [{ id: 'beta' }]);
  const backup = gatherBackupData();
  assert.equal(backup['kaio-venue-title'], 'Beta Cafe');
  assert.deepEqual(backup['cafe-staff-list'], [{ id: 'beta' }]);
  assert.ok(Object.keys(backup).every((k) => !k.startsWith('beta:')));
});

test('beta restore writes only beta keys; live restore leaves beta keys alone', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  goBeta();
  saveStr(STORAGE_KEYS.venueTitle, 'Beta Before');
  restoreBackup({ 'kaio-venue-title': 'Beta Restored', 'cafe-staff-list': [{ id: 'x' }] });
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe', 'live untouched by beta restore');
  assert.equal(store.peek('beta:kaio-venue-title'), 'Beta Restored');

  setBetaStorageForTests(false);
  restoreBackup({ 'kaio-venue-title': 'Live Restored' });
  assert.equal(store.peek('kaio-venue-title'), 'Live Restored');
  assert.equal(store.peek('beta:kaio-venue-title'), 'Beta Restored', 'beta untouched by live restore');
});

test('beta demo snapshots/seeds/restores beta only; live demo snapshot is separate', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  store.setItem(DEMO_SNAPSHOT_KEY, '{"live":true}');
  goBeta();
  saveStr(STORAGE_KEYS.venueTitle, 'Beta Cafe');
  assert.equal(hasDemoSnapshot(), false, 'live snapshot invisible in beta');
  enterDemoMode(new Date('2026-12-28T09:00:00Z'));
  assert.equal(hasDemoSnapshot(), true);
  assert.ok(rawKeys().includes('beta:' + DEMO_SNAPSHOT_KEY));
  assert.equal(store.peek(DEMO_SNAPSHOT_KEY), '{"live":true}', 'live snapshot untouched');
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe', 'live data untouched by beta demo');
  assert.match(loadStr(STORAGE_KEYS.venueTitle), /DEMO/);
  exitDemoMode();
  assert.equal(loadStr(STORAGE_KEYS.venueTitle), 'Beta Cafe', 'beta data restored exactly');
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe');
  assert.equal(hasDemoSnapshot(), false);
});

test('beta full reset clears beta only', () => {
  store.setItem('kaio-venue-title', 'Live Cafe');
  goBeta();
  saveStr(STORAGE_KEYS.venueTitle, 'Beta Cafe');
  fullReset();
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe');
  assert.equal(store.peek('beta:kaio-venue-title'), null);
});

test('PIN session and throttle are namespaced via the shim (pinAuth untouched)', () => {
  sessionStore.setItem(PIN_SESSION_KEY, '{"live":true}');
  store.setItem('pin-throttle-v1:manager', '{"live":true}');
  goBeta();
  startPinSession('staff-1', 'Beta Staff', 1_700_000_000_000);
  assert.ok(rawKeys(sessionStore).includes('beta:' + PIN_SESSION_KEY));
  assert.equal(sessionStore.peek(PIN_SESSION_KEY), '{"live":true}', 'live session untouched');
  clearPinSession();
  assert.ok(!rawKeys(sessionStore).includes('beta:' + PIN_SESSION_KEY));
  assert.equal(sessionStore.peek(PIN_SESSION_KEY), '{"live":true}');

  recordPinFailure('manager', 1_700_000_000_000);
  assert.ok(rawKeys().includes('beta:pin-throttle-v1:manager'));
  assert.equal(store.peek('pin-throttle-v1:manager'), '{"live":true}');
  resetPinThrottle('manager');
  assert.ok(!rawKeys().includes('beta:pin-throttle-v1:manager'));
});

test('device signing key is namespaced via the shim (payloadSign untouched)', async () => {
  store.setItem(DEVICE_SIGNING_KEY, '{"live":true}');
  goBeta();
  const signed = await signPayloadText('beta-payload');
  assert.ok(signed.signature);
  assert.ok(rawKeys().includes('beta:' + DEVICE_SIGNING_KEY), 'beta signing key under beta: prefix');
  assert.equal(store.peek(DEVICE_SIGNING_KEY), '{"live":true}', 'live signing key untouched');
  // And it never leaks into a beta backup file.
  assert.ok(!(DEVICE_SIGNING_KEY in gatherBackupData()));
});

test('shim is a no-op in live builds', () => {
  setBetaStorageForTests(false);
  assert.equal(installBetaStorageShim(LocalStorageStub.prototype as never), false);
  store.setItem('kaio-venue-title', 'Live Cafe');
  assert.equal(store.peek('kaio-venue-title'), 'Live Cafe');
});

test('routes renamed with legacy alias; competitor name gone; no manualChunks', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
  const route = read('src/lib/route.ts');
  assert.match(route, /chomp: 'daily-records'/);
  assert.match(route, /'chomp-admin': 'admin'/);
  assert.match(route, /replaceState/);
  const nav = read('src/lib/nav.ts');
  assert.match(nav, /id: 'daily-records'/);
  assert.match(nav, /id: 'admin'/);
  assert.ok(!nav.includes("'chomp'"), 'nav has no chomp view id');
  const landing = read('src/components/LandingPage.tsx');
  assert.ok(!/Safe Food Pro|KitchenSorted/i.test(landing), 'no competitor names on live landing');
  assert.match(landing, /NZ\$102/, 'generic price comparison kept');
  const vite = read('vite.config.ts');
  assert.ok(!/manualChunks:\s*\{/.test(vite), 'manualChunks removed (jspdf preload leak)');
  assert.match(vite, /registerType: IS_BETA \? 'autoUpdate' : 'prompt'/);
  assert.match(vite, /BetaLanding-\*\.js/, 'beta screenshots excluded from precache');
});
