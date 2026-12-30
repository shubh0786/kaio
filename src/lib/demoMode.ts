import { format } from 'date-fns';
import { KAIO_SCHEMA_VERSION, isDemoMode, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { buildSetupConfig, saveSetupConfig } from './setupConfig';
import { majesticUnits } from './chompTemplate';
import { clearPinSession, pinSessionSignOff, type SignOff } from './pinAuth';
import { managerPinState } from './staffMode';
import { clearRoleSession, pinLoginEnabled } from './roles';
import { chainAuditEntry, type AuditEntry } from './auditTrail';
import { clearCurrentKaioEntries, listCurrentKaioEntries, physicalStorageKey } from './storageNamespace';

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
 *   It never deletes audit entries — it appends a tombstone instead (M1).
 * - Full reset is gated in the UI behind a backup download + typed
 *   confirmation, and refused outright while a demo snapshot exists:
 *   the pre-reset backup gathers only current (demo) keys, so resetting
 *   in demo would destroy the real-data snapshot with no way back (H5).
 * - Snapshot existence is the source of truth, not the demo flag or
 *   venue name: entering demo is refused whenever a snapshot exists
 *   (never overwrite one, even an orphaned one left by a restore during
 *   demo), and exiting is offered whenever one exists.
 *
 * The snapshot key deliberately does NOT start with `kaio-`/`cafe-`, so
 * backups, restores and the demo clear itself never sweep it up. In beta
 * builds the snapshot (and every key it holds, stored logically) lives
 * under the `beta:` physical prefix, so beta demo can never snapshot,
 * clear or restore live data — and live demo never sees beta's.
 */
export const DEMO_SNAPSHOT_KEY = 'kaioDemoSnapshotV1';
export const DEMO_VENUE_NAME = 'DEMO — Kaio Test Cafe';

interface DemoSnapshot {
  takenAt: string;
  entries: [string, string][];
}

function snapshotKaioKeys(): [string, string][] {
  return listCurrentKaioEntries();
}

function clearKaioKeys(): void {
  clearCurrentKaioEntries();
}

export function hasDemoSnapshot(): boolean {
  try {
    return localStorage.getItem(physicalStorageKey(DEMO_SNAPSHOT_KEY)) !== null;
  } catch {
    return false;
  }
}

/** True when the demo venue is active and a real-data snapshot is held. */
export function isDemoVenueActive(): boolean {
  return isDemoMode() && hasDemoSnapshot();
}

/**
 * True when a real-data snapshot exists but the demo flag is off — e.g.
 * a backup was restored during demo, orphaning the snapshot. The
 * snapshot is still the only copy of the real data: offer Exit (which
 * restores it) and refuse enter-demo / full reset until it is gone.
 */
export function hasOrphanedDemoSnapshot(): boolean {
  return hasDemoSnapshot() && !isDemoMode();
}

function readSnapshot(): DemoSnapshot | null {
  try {
    const raw = localStorage.getItem(physicalStorageKey(DEMO_SNAPSHOT_KEY));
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

  // Chomp-parity Majestic template: 5 named fridges + 3 freezers, in
  // walk order (see chompTemplate.ts).
  const units = majesticUnits();
  save(STORAGE_KEYS.tempUnits, units);
  save(STORAGE_KEYS.unitWalkOrder, units.map((u) => u.id));
  // Yesterday's readings only — today is fully due, guided queue ready.
  save(STORAGE_KEYS.tempRecords, units.map((u) => ({
    unitId: u.id,
    date: yesterday,
    temperature: u.maxTemp < 0 ? '-19.5' : '3.5',
    recorder: 'Demo Staff',
  })));
  save(STORAGE_KEYS.staffList, [
    { id: 'demo-s-1', name: 'Demo Staff', position: 'Owner', startDate: '', email: '', phone: '' },
    { id: 'demo-s-2', name: 'Alex Demo', position: 'Barista', startDate: '', email: '', phone: '' },
    { id: 'demo-s-3', name: 'Sam Demo', position: 'Chef', startDate: '', email: '', phone: '' },
  ]);
  // Demo training assignments + equipment register so those screens and
  // the weekly summary have something real to show (snapshot/restore
  // covers every kaio- key, including these two stores).
  const day = (offset: number) => format(new Date(now.getTime() + offset * 86400000), 'yyyy-MM-dd');
  save('kaio-chomp-training-assignments', [
    { id: 'demo-assign-1', staffId: 'demo-s-2', topic: 'Food allergen management', assignedBy: 'Demo Staff', assignedAt: now.toISOString(), dueDate: day(-2), status: 'pending', sourceTrainingId: '', completedAt: '', completedBy: '', trainingId: '' },
    { id: 'demo-assign-2', staffId: 'demo-s-3', topic: 'Cooling and freezing', assignedBy: 'Demo Staff', assignedAt: now.toISOString(), dueDate: day(3), status: 'pending', sourceTrainingId: '', completedAt: '', completedBy: '', trainingId: '' },
    { id: 'demo-assign-3', staffId: 'demo-s-2', topic: 'Personal hygiene', assignedBy: 'Demo Staff', assignedAt: now.toISOString(), dueDate: day(-1), status: 'done', sourceTrainingId: '', completedAt: now.toISOString(), completedBy: 'Demo Staff', trainingId: 'demo-training-1' },
  ]);
  save(STORAGE_KEYS.trainingRecords, [
    { id: 'demo-training-1', staffId: 'demo-s-2', staffName: 'Alex Demo', topic: 'Personal hygiene', employeeSigned: 'Alex Demo', supervisorSigned: '', date: yesterday, competent: true },
  ]);
  save('kaio-chomp-training-reviews', [
    { trainingId: 'demo-training-1', status: 'pending', verifiedBy: '', verifiedAt: '', reassignedToStaffId: '', note: '' },
  ]);
  save(STORAGE_KEYS.equipment, [
    { id: 'demo-equip-1', name: 'Walk-in chiller', kind: 'Fridge', location: 'Kitchen', status: 'In use', serviceDueDate: day(-5), notes: '', serviceLog: [] },
    { id: 'demo-equip-2', name: 'Probe thermometer', kind: 'Thermometer', location: 'Pass', status: 'In use', serviceDueDate: day(12), notes: 'Calibration due', serviceLog: [{ id: 'demo-svc-1', date: day(-80), by: 'Demo Staff', notes: 'Calibrated against ice water', nextDueDate: day(12) }] },
    { id: 'demo-equip-3', name: 'Deck oven', kind: 'Oven', location: 'Bakery corner', status: 'In use', serviceDueDate: day(90), notes: '', serviceLog: [] },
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
  // Never overwrite an existing snapshot — it is the only copy of the
  // real data, even if the demo flag/venue name no longer says "demo"
  // (orphaned by a restore during demo, venue renamed, ...).
  if (hasDemoSnapshot()) {
    throw new Error(isDemoMode()
      ? 'Demo mode is already on. Exit demo first to restore your real data.'
      : 'A saved snapshot of your real data is still on this device, so demo mode was not started — starting again would overwrite it. Exit demo first to restore your real data. Nothing was changed.');
  }
  const snapshot: DemoSnapshot = { takenAt: now.toISOString(), entries: snapshotKaioKeys() };
  try {
    localStorage.setItem(physicalStorageKey(DEMO_SNAPSHOT_KEY), JSON.stringify(snapshot));
  } catch {
    throw new Error('Could not save a snapshot of your real data (device storage may be full), so demo mode was not started. Nothing was changed.');
  }
  const verified = readSnapshot();
  if (!verified || verified.entries.length !== snapshot.entries.length) {
    try { localStorage.removeItem(physicalStorageKey(DEMO_SNAPSHOT_KEY)); } catch { /* keep trying below */ }
    throw new Error('The snapshot of your real data could not be verified, so demo mode was not started. Nothing was changed.');
  }
  clearKaioKeys();
  // M5: a PIN/role session from the real venue must not carry into demo
  // (and must not still be live when real data is restored on exit).
  clearPinSession();
  clearRoleSession();
  seedDemoVenue(now);
}

/**
 * Exit demo mode: restore the snapshot exactly and delete it.
 * On write failure the snapshot is kept and an Error is thrown.
 */
export function exitDemoMode(): void {
  // Snapshot existence is the source of truth: this works whenever a
  // snapshot is held, even if the venue was renamed or a restore during
  // demo cleared the demo flag.
  const snapshot = readSnapshot();
  if (!snapshot) {
    throw new Error(hasDemoSnapshot()
      ? 'A demo snapshot was found on this device but could not be read, so it was left exactly as it is. Nothing was changed.'
      : 'No demo snapshot found on this device, so there is nothing to restore.');
  }
  try {
    clearKaioKeys();
    for (const [key, value] of snapshot.entries) localStorage.setItem(physicalStorageKey(key), value);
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
  localStorage.removeItem(physicalStorageKey(DEMO_SNAPSHOT_KEY));
  // M5: a PIN session opened in demo must not carry into the real venue
  // (restored PINs could make it valid again for a different dataset).
  clearPinSession();
  // Re-lock on exit: demo runs ungated, so any role session still live
  // here was never proven against the restored real PINs. If the real
  // venue requires a PIN, the next screen is the PIN pad — exiting demo
  // must never land straight in the manager experience. (With no PINs
  // in the restored data there is nothing to lock; loadRoleSession
  // already refuses a session then.)
  if (pinLoginEnabled()) clearRoleSession();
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
  /** False when records were removed but the audit tombstone could not
   *  be saved (storage full) — the UI must warn about that. */
  tombstoneSaved: boolean;
}

export interface ClearTodayOptions {
  /** Set by the UI only after verifyManagerPin() succeeded (M1 gate). */
  managerPinVerified?: boolean;
  /** Sign-off for the tombstone; defaults to the live PIN session. */
  signOff?: SignOff;
}

/**
 * Remove only records dated today (temps, diary, cleaning, corrective
 * actions, snoozes). Setup, units, staff and all earlier records stay
 * exactly as they were. Audit entries are never deleted (M1): when
 * anything is removed, a tombstone entry recording the clear is
 * appended to the trail instead, signed from the live PIN session when
 * one exists. Manager-PIN gate (M1): when a manager PIN is set, the
 * caller must have verified it first; an unreadable manager PIN blocks
 * the clear outright (M5 fail closed). With no manager PIN set there is
 * no credential to check, so the clear proceeds from Settings as before
 * and the tombstone records that. Operates only on current keys, so in
 * demo it clears demo data and cannot touch the real-data snapshot.
 * Returns how many records were removed (audit entries not counted;
 * records whose removal could not be saved are not counted either).
 */
export function clearTodaysRecords(now = new Date(), opts: ClearTodayOptions = {}): ClearTodayResult {
  const pinState = managerPinState();
  if (pinState === 'unreadable') {
    throw new Error('Clear-today was not done: the manager PIN on this device could not be read, so it cannot be checked. Change or remove the manager PIN in Settings, then try again. Nothing was changed.');
  }
  if (pinState === 'set' && !opts.managerPinVerified) {
    throw new Error('Clear-today was not done: enter the manager PIN first. Nothing was changed.');
  }
  const today = format(now, 'yyyy-MM-dd');
  let removed = 0;

  for (const key of DATED_LIST_KEYS) {
    const raw = localStorage.getItem(physicalStorageKey(key));
    if (!raw) continue;
    let list: unknown;
    try { list = JSON.parse(raw); } catch { continue; }
    if (!Array.isArray(list)) continue;
    const kept = list.filter((e) => !(e && typeof e === 'object' && (e as { date?: unknown }).date === today));
    if (kept.length !== list.length && save(key, kept)) {
      removed += list.length - kept.length;
    }
  }

  // Diary is keyed by date.
  const diaryRaw = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.diaryChecks));
  if (diaryRaw) {
    try {
      const diary = JSON.parse(diaryRaw) as Record<string, unknown>;
      if (diary && typeof diary === 'object' && today in diary) {
        delete diary[today];
        if (save(STORAGE_KEYS.diaryChecks, diary)) removed += 1;
      }
    } catch { /* leave unparseable data alone */ }
  }

  // Audit trail: never delete entries (M1). Append a tombstone so the
  // clear itself is on the record, signed from the PIN session when
  // available. Unparseable trail is left alone (tombstoneSaved false).
  let tombstoneSaved = removed === 0;
  if (removed > 0) {
    const signOff = opts.signOff ?? pinSessionSignOff(now.getTime());
    const tombstone = {
      id: `audit-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
      at: now.toISOString(),
      who: signOff?.staffName || localStorage.getItem(physicalStorageKey(STORAGE_KEYS.recorder)) || 'Recorder',
      signed: signOff?.signed ?? false,
      module: 'demo-reset',
      refId: `clear-today-${today}`,
      action: 'delete',
      detail: `Clear-today removed ${removed} record${removed === 1 ? '' : 's'} dated ${today}. Audit entries were kept.` +
        (opts.managerPinVerified ? ' Manager PIN verified.' : ''),
    };
    const auditRaw = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.auditTrail));
    if (!auditRaw) {
      tombstoneSaved = save(
        STORAGE_KEYS.auditTrail,
        chainAuditEntry([], null, tombstone as AuditEntry).records,
      );
    } else {
      try {
        const audit = JSON.parse(auditRaw) as unknown;
        if (Array.isArray(audit)) {
          const existing = audit.filter(
            (e): e is AuditEntry =>
              !!e && typeof e === 'object' && typeof (e as AuditEntry).at === 'string',
          );
          const checkpoint =
            existing.filter((e) => e.kind === 'checkpoint').pop() ?? null;
          // Chain the tombstone; never prepend an unchained entry, and
          // keep the checkpoint anchor (cap eviction included).
          tombstoneSaved = save(
            STORAGE_KEYS.auditTrail,
            chainAuditEntry(existing, checkpoint, tombstone as AuditEntry).records,
          );
        }
      } catch { /* leave unparseable data alone */ }
    }
  }

  // Guided snoozes for today would hide due checks after clearing.
  const snoozeRaw = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.guidedSnooze));
  if (snoozeRaw) {
    try {
      const snooze = JSON.parse(snoozeRaw) as Record<string, string>;
      if (snooze && typeof snooze === 'object') {
        const kept = Object.fromEntries(Object.entries(snooze).filter(([, v]) => v !== today));
        if (Object.keys(kept).length !== Object.keys(snooze).length) save(STORAGE_KEYS.guidedSnooze, kept);
      }
    } catch { /* leave unparseable data alone */ }
  }

  return { removed, tombstoneSaved };
}

/**
 * Full reset: clear every Kaio key. The UI must download a backup and
 * get explicit confirmation before calling this.
 *
 * Refused while a demo snapshot exists (H5): in demo the current keys
 * are demo data, so the pre-reset backup protects the wrong dataset
 * and resetting would permanently destroy the snapshotted real data.
 * Exit demo first (restoring the real data), then reset if still
 * wanted. There is deliberately no option to discard the snapshot
 * here — exitDemoMode is the only path that deletes it, after a
 * verified restore.
 */
export function fullReset(): void {
  if (hasDemoSnapshot()) {
    throw new Error('Full reset was not done: a snapshot of your real data is saved on this device (demo mode). The backup you downloaded contains the current demo data, not your real data. Exit demo first to restore your real data, then reset if you still want to. Nothing was changed.');
  }
  // M5: no PIN/role session survives a full reset.
  clearPinSession();
  clearRoleSession();
  clearKaioKeys();
}
