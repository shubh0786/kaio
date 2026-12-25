import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  load, save, loadStr, saveStr, isDemoMode, setDemoMode,
  ensureSchemaVersion, getLastStorageError, KAIO_SCHEMA_VERSION,
} from '../src/lib/storage';
import { hasExistingKaioData, STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

test('save/load round-trips JSON values', () => {
  save('kaio-test', { a: 1, list: [1, 2, 3] });
  assert.deepEqual(load('kaio-test', null), { a: 1, list: [1, 2, 3] });
  save('kaio-test', 'plain');
  assert.equal(load('kaio-test', null), 'plain');
});

test('load returns the fallback for missing and corrupt values', () => {
  assert.deepEqual(load('kaio-missing', []), []);
  store.setItem('kaio-corrupt', '{not json');
  assert.deepEqual(load('kaio-corrupt', ['fallback']), ['fallback']);
});

test('loadStr/saveStr round-trip with fallback', () => {
  assert.equal(loadStr('cafe-recorder'), '');
  assert.equal(loadStr('cafe-recorder', 'Unknown'), 'Unknown');
  saveStr('cafe-recorder', 'Shubh');
  assert.equal(loadStr('cafe-recorder'), 'Shubh');
});

test('demo mode defaults off and toggles', () => {
  assert.equal(isDemoMode(), false);
  setDemoMode(true);
  assert.equal(isDemoMode(), true);
  setDemoMode(false);
  assert.equal(isDemoMode(), false);
});

test('hasExistingKaioData is false on a fresh device', () => {
  assert.equal(hasExistingKaioData(), false);
});

test('hasExistingKaioData ignores non-data keys and empty values', () => {
  store.setItem(STORAGE_KEYS.theme, '"dark"');
  store.setItem(STORAGE_KEYS.demoMode, '1');
  store.setItem(STORAGE_KEYS.setupComplete, '1');
  store.setItem(STORAGE_KEYS.tempRecords, '[]');
  store.setItem(STORAGE_KEYS.tempUnits, '{}');
  store.setItem('kaio-something', 'null');
  store.setItem('cafe-something', '""');
  assert.equal(hasExistingKaioData(), false);
});

test('hasExistingKaioData ignores foreign keys with data', () => {
  store.setItem('other-app', '{"real":"data"}');
  assert.equal(hasExistingKaioData(), false);
});

test('hasExistingKaioData detects real Kaio records', () => {
  store.setItem(STORAGE_KEYS.theme, '"dark"');
  store.setItem(STORAGE_KEYS.tempRecords, '[{"unitId":"fridge-1"}]');
  assert.equal(hasExistingKaioData(), true);
});

test('hasExistingKaioData detects legacy cafe- data', () => {
  store.setItem('cafe-staff-list', '[{"id":"1","name":"Shubh"}]');
  assert.equal(hasExistingKaioData(), true);
});

test('save/saveStr report success', () => {
  assert.equal(save('kaio-test', { a: 1 }), true);
  assert.equal(saveStr('cafe-recorder', 'Shubh'), true);
  assert.equal(getLastStorageError(), null);
});

test('a quota failure returns false and records a storage error instead of throwing', () => {
  store.setItem = () => {
    const err = new Error('quota exceeded');
    err.name = 'QuotaExceededError';
    throw err;
  };
  assert.equal(save('kaio-test', { a: 1 }), false);
  const detail = getLastStorageError();
  assert.equal(detail?.key, 'kaio-test');
  assert.equal(detail?.quota, true);

  // A later successful save clears the error.
  installLocalStorageStub();
  assert.equal(save('kaio-test', { a: 1 }), true);
  assert.equal(getLastStorageError(), null);
});

test('ensureSchemaVersion stamps the current schema and leaves newer stamps alone', () => {
  assert.equal(ensureSchemaVersion(), true);
  assert.equal(store.getItem(STORAGE_KEYS.schemaVersion), String(KAIO_SCHEMA_VERSION));

  store.setItem(STORAGE_KEYS.schemaVersion, '999');
  assert.equal(ensureSchemaVersion(), true);
  assert.equal(store.getItem(STORAGE_KEYS.schemaVersion), '999');
});

test('load with a string fallback returns raw plain-string values', () => {
  store.setItem('kaio-venue-title', 'Majestic Tea Bar');
  assert.equal(load('kaio-venue-title', ''), 'Majestic Tea Bar');
  store.setItem('kaio-venue-title', '"Quoted Name"');
  assert.equal(load('kaio-venue-title', ''), 'Quoted Name');
});

test('loadStr tolerates JSON-quoted strings from older save paths', () => {
  store.setItem('cafe-recorder', '"Shubh"');
  assert.equal(loadStr('cafe-recorder'), 'Shubh');
});
