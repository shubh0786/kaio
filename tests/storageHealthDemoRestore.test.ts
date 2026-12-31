import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadStorageSummary, storageHealth, summariseStorage, LOCAL_STORAGE_BUDGET_BYTES,
} from '../src/lib/storageMeter';
import { restoreBackup } from '../src/lib/backup';
import {
  DEMO_SNAPSHOT_KEY, enterDemoMode, exitDemoMode, hasDemoSnapshot, isDemoVenueActive,
} from '../src/lib/demoMode';
import { STORAGE_KEYS } from '../src/lib/storageKeys';
import { installLocalStorageStub, LocalStorageStub, type LocalStorageStub as Stub } from './localStorageStub';

/**
 * E6: storage-health verdicts for BackupStatusCard, plus the
 * demo/restore interaction gap — restoring a backup while demo mode
 * is on must not destroy the snapshot of the real data.
 */

let local: Stub;
beforeEach(() => {
  local = installLocalStorageStub();
  (globalThis as { sessionStorage: unknown }).sessionStorage = new LocalStorageStub();
});

test('storageHealth: ok / warning / critical / unknown verdicts', () => {
  const ok = storageHealth(summariseStorage({ usage: 10, quota: 1000, localBytes: 1024, persisted: true }));
  assert.equal(ok.label, 'Storage healthy');
  assert.equal(ok.needsBackupPrompt, false);
  assert.match(ok.message, /Protected/);

  const warning = storageHealth(summariseStorage({
    usage: 10, quota: 1000, localBytes: LOCAL_STORAGE_BUDGET_BYTES * 0.8, persisted: false,
  }));
  assert.equal(warning.label, 'Storage filling up');
  assert.equal(warning.needsBackupPrompt, true);
  assert.equal(warning.worstPercent, 80, 'localStorage pressure wins over a roomy origin quota');

  const critical = storageHealth(summariseStorage({ usage: 990, quota: 1000, localBytes: 0 }));
  assert.equal(critical.label, 'Storage nearly full');
  assert.match(critical.message, /backup now/i);

  const unknown = storageHealth(summariseStorage({ localBytes: null, persisted: null }));
  assert.equal(unknown.label, 'Storage not reported');
  assert.equal(unknown.worstPercent, null);
  assert.equal(unknown.needsBackupPrompt, false);
  assert.match(unknown.message, /cannot be confirmed/);
});

test('loadStorageSummary combines estimate, persisted and local bytes; never throws', async () => {
  local.setItem('kaio-a', '12345');
  const summary = await loadStorageSummary(
    { estimate: async () => ({ usage: 500, quota: 1000 }), persisted: async () => true },
    local,
  );
  assert.equal(summary.percent, 50);
  assert.equal(summary.persisted, true);
  assert.ok((summary.localBytes ?? 0) > 0);

  const unsupported = await loadStorageSummary(null, null);
  assert.equal(unsupported.level, 'unknown');
});

test('restore during demo preserves the real-data snapshot; exit restores real data', () => {
  local.setItem(STORAGE_KEYS.venueTitle, 'Real Cafe');
  local.setItem(STORAGE_KEYS.tempRecords, JSON.stringify([
    { unitId: 'real-1', date: '2026-12-25', temperature: '3.0', recorder: 'Shubh' },
  ]));
  enterDemoMode(new Date('2026-12-25T20:57:00'));
  assert.equal(isDemoVenueActive(), true);
  const snapshotBefore = local.getItem(DEMO_SNAPSHOT_KEY);
  assert.ok(snapshotBefore);

  // Restoring a backup file while demo is on replaces demo data, but
  // the snapshot (and demo flag) survive, so exit still returns the
  // untouched real records — restore must never eat the only copy.
  restoreBackup({
    _backup: { app: 'Kaio' },
    'kaio-venue-title': 'Restored Cafe',
    'cafe-tl-records': [{ unitId: 'fridge-1', date: '2026-12-20', temperature: '4.0' }],
  });
  assert.equal(local.getItem(STORAGE_KEYS.venueTitle), 'Restored Cafe');
  assert.equal(local.getItem(DEMO_SNAPSHOT_KEY), snapshotBefore);
  assert.equal(hasDemoSnapshot(), true);
  assert.equal(isDemoVenueActive(), true, 'demo state is device state, preserved by restore');

  exitDemoMode();
  assert.equal(local.getItem(STORAGE_KEYS.venueTitle), 'Real Cafe');
  assert.deepEqual(JSON.parse(local.getItem(STORAGE_KEYS.tempRecords)!), [
    { unitId: 'real-1', date: '2026-12-25', temperature: '3.0', recorder: 'Shubh' },
  ]);
  assert.equal(hasDemoSnapshot(), false);
});

test('gathered backup never contains the demo snapshot', async () => {
  const { gatherBackupData } = await import('../src/lib/backup');
  local.setItem(STORAGE_KEYS.venueTitle, 'Real Cafe');
  enterDemoMode(new Date('2026-12-25T20:57:00'));
  const backup = gatherBackupData();
  assert.ok(!(DEMO_SNAPSHOT_KEY in backup));
  assert.ok(!(STORAGE_KEYS.demoMode in backup));
  exitDemoMode();
});
