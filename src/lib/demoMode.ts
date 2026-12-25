import { format } from 'date-fns';
import { KAIO_SCHEMA_VERSION, isDemoMode, save, saveStr } from './storage';
import { STORAGE_KEYS, isKaioStorageKey } from './storageKeys';
import { buildSetupConfig, saveSetupConfig } from './setupConfig';

/**
 * Test / demo mode.
 *
 * Safety model — real data is never destroyed without a way back:
 * - Entering demo first snapshots every `kaio-`/`cafe-` key (exact raw
 *   strings) under a non-Kaio key, verifies the snapshot by reading it
 *   back, and only then clears + seeds the demo venue. If the snapshot
 *   cannot be written (storage full), demo does not start and real data
 *   is untouched.
 * - Exiting demo restores the snapshot exactly (keys added during demo
 *   are removed, keys deleted during demo come back), then deletes the
 *   snapshot. If the restore write fails, the snapshot is kept so the
 *   user can retry.
 * - Clear-today only removes records dated today; everything else stays.
 * - Full reset is gated in the UI behind a backup download + typed
 *   confirmation; this module only performs the clear.
 *
 * The snapshot key deliberately does NOT start with `kaio-`/`cafe-`, so
 * backups, restores and the demo clear itself never sweep it up.
 */
export const DEMO_SNAPSHOT_KEY = 'kaioDemoSnapshotV1';
export const DEMO_VENUE_NAME = 'DEMO — Kaio Test Cafe';

interface DemoSnapshot {
  takenAt: string;
  entries: [string, string][];
}

function snapshotKaioKeys(): [string, string][] {
  const entries: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && isKaioStorageKey(key)) {
      const value = localStorage.getItem(key);
      if (value !== null) entries.push([key, value]);
    }
  }
  return entries;
}

function clearKaioKeys(): void {
  for (const [key] of snapshotKaioKeys()) localStorage.removeItem(key);
}

export function hasDemoSnapshot(): boolean {
  try {
    return localStorage.getItem(DEMO_SNAPSHOT_KEY) !== null;
  } catch {
    return false;
  }
}

/** True when the demo venue is active and a real-data snapshot is held. */
export function isDemoVenueActive(): boolean {
  return isDemoMode() && hasDemoSnapshot();
}

function readSnapshot(): DemoSnapshot | null {
  try {
    const raw = localStorage.getItem(DEMO_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoSnapshot;
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    if (!parsed.entries.every((e) => Array.isArray(e) && e.length === 2 && e.every((v) => typeof v === 'string'))) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Seed the demo venue: sample fridges/staff, everything due right now. */
export function seedDemoVenue(now = new Date()): void {
  const today = format(now, 'yyyy-MM-dd');
  const yesterday = format(new Date(now.getTime() - 86400000), 'yyyy-MM-dd');

  const units = [
    { id: 'demo-fridge-1', name: 'Main Fridge', minTemp: 0, maxTemp: 5 },
    { id: 'demo-fridge-2', name: 'Prep Fridge', minTemp: 0, maxTemp: 5 },
    { id: 'demo-display-1', name: 'Display Cabinet', minTemp: 0, maxTemp: 5 },
    { id: 'demo-freezer-1', name: 'Freezer', minTemp: -25, maxTemp: -18 },
  ];
  save(STORAGE_KEYS.tempUnits, units);
  save(STORAGE_KEYS.unitWalkOrder, units.map((u) => u.id));
  // Yesterday's readings only — today is fully due, guided queue ready.
  save(STORAGE_KEYS.tempRecords, units.map((u) => ({
    unitId: u.id,
    date: yesterday,
    temperature: u.id === 'demo-freezer-1' ? '-19.5' : '3.5',
    recorder: 'Demo Staff',
  })));
  save(STORAGE_KEYS.staffList, [
    { id: 'demo-s-1', name: 'Demo Staff', position: 'Owner', startDate: '', email: '', phone: '' },
    { id: 'demo-s-2', name: 'Alex Demo', position: 'Barista', startDate: '', email: '', phone: '' },
    { id: 'demo-s-3', name: 'Sam Demo', position: 'Chef', startDate: '', email: '', phone: '' },
  ]);
  saveStr(STORAGE_KEYS.venueTitle, DEMO_VENUE_NAME);
  saveStr(STORAGE_KEYS.recorder, 'Demo Staff');
  saveStr(STORAGE_KEYS.setupComplete, '1');
  saveStr(STORAGE_KEYS.demoMode, '1');
  saveStr(STORAGE_KEYS.schemaVersion, String(KAIO_SCHEMA_VERSION));
  // Open every day so the queue is due whenever Shubh tests; generated
  // 35 days ago so cooking/cooling/calibration/review also show as due.
  const generatedAt = new Date(now.getTime() - 35 * 86400000).toISOString();
  saveSetupConfig(buildSetupConfig({
    businessType: 'Cafe',
    openingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    processes: { cooks: true, cools: true, reheats: true, displays: true },
    riskCategory: 'medium',
    units,
  }, generatedAt));
  void today;
}

/**
 * Enter demo mode. Snapshots real data first (verified), then seeds.
 * Throws a user-facing Error without touching real data on failure.
 */
export function enterDemoMode(now = new Date()): void {
  if (isDemoVenueActive()) throw new Error('Demo mode is already on. Exit demo first to restore your real data.');
  const snapshot: DemoSnapshot = { takenAt: now.toISOString(), entries: snapshotKaioKeys() };
  try {
    localStorage.setItem(DEMO_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    throw new Error('Could not save a snapshot of your real data (device storage may be full), so demo mode was not started. Nothing was changed.');
  }
  const verified = readSnapshot();
  if (!verified || verified.entries.length !== snapshot.entries.length) {
    try { localStorage.removeItem(DEMO_SNAPSHOT_KEY); } catch { /* keep trying below */ }
    throw new Error('The snapshot of your real data could not be verified, so demo mode was not started. Nothing was changed.');
  }
  clearKaioKeys();
  seedDemoVenue(now);
}

/**
 * Exit demo mode: restore the snapshot exactly and delete it.
 * On write failure the snapshot is kept and an Error is thrown.
 */
export function exitDemoMode(): void {
  const snapshot = readSnapshot();
  if (!snapshot) throw new Error('No demo snapshot found on this device, so there is nothing to restore.');
  try {
    clearKaioKeys();
    for (const [key, value] of snapshot.entries) localStorage.setItem(key, value);
  } catch {
    throw new Error('Restoring your real data failed (device storage may be full). Your snapshot is still saved — free up space and tap Exit demo again.');
  }
  // Verify exact restore before deleting the only copy.
  const restored = new Map(snapshotKaioKeys());
  const exact = restored.size === snapshot.entries.length
    && snapshot.entries.every(([k, v]) => restored.get(k) === v);
  if (!exact) {
    throw new Error('Your real data could not be verified after restoring. Your snapshot is still saved — tap Exit demo again.');
  }
  localStorage.removeItem(DEMO_SNAPSHOT_KEY);
}

// Record-list keys whose entries carry a `date` (yyyy-MM-dd) field.
const DATED_LIST_KEYS = [
  STORAGE_KEYS.tempRecords,
  STORAGE_KEYS.tempNotes,
  STORAGE_KEYS.cleaningLog,
  STORAGE_KEYS.maintenanceLog,
  STORAGE_KEYS.trainingRecords,
  STORAGE_KEYS.sicknessLog,
  STORAGE_KEYS.deliveries,
  STORAGE_KEYS.complaints,
  STORAGE_KEYS.incidents,
  STORAGE_KEYS.weeklyCookingChecks,
  STORAGE_KEYS.weeklyCoolingChecks,
  STORAGE_KEYS.calibrations,
  STORAGE_KEYS.correctiveActions,
] as const;

export interface ClearTodayResult {
  removed: number;
}

/**
 * Remove only records dated today (temps, diary, cleaning, corrective
 * actions, audit entries, snoozes). Setup, units, staff and all earlier
 * records stay exactly as they were. Returns how many were removed.
 */
export function clearTodaysRecords(now = new Date()): ClearTodayResult {
  const today = format(now, 'yyyy-MM-dd');
  let removed = 0;

  for (const key of DATED_LIST_KEYS) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    let list: unknown;
    try { list = JSON.parse(raw); } catch { continue; }
    if (!Array.isArray(list)) continue;
    const kept = list.filter((e) => !(e && typeof e === 'object' && (e as { date?: unknown }).date === today));
    if (kept.length !== list.length) {
      removed += list.length - kept.length;
      save(key, kept);
    }
  }

  // Diary is keyed by date.
  const diaryRaw = localStorage.getItem(STORAGE_KEYS.diaryChecks);
  if (diaryRaw) {
    try {
      const diary = JSON.parse(diaryRaw) as Record<string, unknown>;
      if (diary && typeof diary === 'object' && today in diary) {
        delete diary[today];
        removed += 1;
        save(STORAGE_KEYS.diaryChecks, diary);
      }
    } catch { /* leave unparseable data alone */ }
  }

  // Audit entries timestamped today.
  const auditRaw = localStorage.getItem(STORAGE_KEYS.auditTrail);
  if (auditRaw) {
    try {
      const audit = JSON.parse(auditRaw) as { at?: string }[];
      if (Array.isArray(audit)) {
        const kept = audit.filter((e) => !(typeof e?.at === 'string' && e.at.slice(0, 10) === today));
        if (kept.length !== audit.length) {
          removed += audit.length - kept.length;
          save(STORAGE_KEYS.auditTrail, kept);
        }
      }
    } catch { /* leave unparseable data alone */ }
  }

  // Guided snoozes for today would hide due checks after clearing.
  const snoozeRaw = localStorage.getItem(STORAGE_KEYS.guidedSnooze);
  if (snoozeRaw) {
    try {
      const snooze = JSON.parse(snoozeRaw) as Record<string, string>;
      if (snooze && typeof snooze === 'object') {
        const kept = Object.fromEntries(Object.entries(snooze).filter(([, v]) => v !== today));
        if (Object.keys(kept).length !== Object.keys(snooze).length) save(STORAGE_KEYS.guidedSnooze, kept);
      }
    } catch { /* leave unparseable data alone */ }
  }

  return { removed };
}

/**
 * Full reset: clear every Kaio key (and any demo snapshot). The UI must
 * download a backup and get explicit confirmation before calling this.
 */
export function fullReset(): void {
  clearKaioKeys();
  try { localStorage.removeItem(DEMO_SNAPSHOT_KEY); } catch { /* already gone */ }
}
