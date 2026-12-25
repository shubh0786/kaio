import { KAIO_SCHEMA_VERSION, ensureSchemaVersion, reportStorageError } from './storage';
import { RAW_STRING_STORAGE_KEYS, STORAGE_KEYS, isKaioStorageKey } from './storageKeys';

/**
 * Safe full-backup gather/restore.
 *
 * Restore guarantees:
 * - Only `kaio-`/`cafe-` keys are restored; anything else in the file is
 *   ignored (and counted), never written to this device's storage.
 * - The whole file is validated before anything is touched, so an invalid
 *   backup leaves current data exactly as it was.
 * - Old `kaio-`/`cafe-` keys are cleared first, so records deleted before
 *   the backup was taken don't linger after a restore.
 * - If writing fails part-way (e.g. storage full), the previous data is
 *   put back.
 */

export interface ValidatedBackup {
  /** [key, exact string to store] pairs, ready to write. */
  entries: [string, string][];
  /** Non-Kaio entries skipped by the prefix filter. */
  ignored: number;
}

export interface RestoreResult {
  restored: number;
  ignored: number;
}

const KEY_SHAPE = /^(?:kaio|cafe)-[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Known keys that must hold a JSON list of record objects.
const RECORD_LIST_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.tempUnits,
  STORAGE_KEYS.tempRecords,
  STORAGE_KEYS.tempNotes,
  STORAGE_KEYS.cleaningLog,
  STORAGE_KEYS.maintenanceLog,
  STORAGE_KEYS.staffList,
  STORAGE_KEYS.trainingRecords,
  STORAGE_KEYS.sicknessLog,
  STORAGE_KEYS.suppliers,
  STORAGE_KEYS.deliveries,
  STORAGE_KEYS.complaints,
  STORAGE_KEYS.incidents,
  STORAGE_KEYS.reviews,
  STORAGE_KEYS.menuItems,
  STORAGE_KEYS.outsourcedProducts,
  STORAGE_KEYS.cookingMethods,
  STORAGE_KEYS.weeklyCookingChecks,
  STORAGE_KEYS.coolingMethods,
  STORAGE_KEYS.weeklyCoolingChecks,
  STORAGE_KEYS.calibrations,
  STORAGE_KEYS.diaryMoves,
  STORAGE_KEYS.correctiveActions,
  STORAGE_KEYS.certificates,
  STORAGE_KEYS.closedDays,
  STORAGE_KEYS.staffPins,
  STORAGE_KEYS.auditTrail,
  STORAGE_KEYS.taskConfig,
]);

// Known keys that must hold a JSON object.
const RECORD_OBJECT_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.diaryChecks,
  STORAGE_KEYS.kitchenTasks,
  STORAGE_KEYS.setupConfig,
  STORAGE_KEYS.setupProcesses,
]);

// Plain-string keys that are on/off flags; older backups may hold them as
// JSON numbers (the old exporter parsed "1" into 1).
const FLAG_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.setupComplete,
  STORAGE_KEYS.pinEnabled,
]);

const TEMP_SCREENS = ['landing', 'logging', 'complete', 'records', 'dashboard', 'calendar'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(reason: string): Error {
  return new Error(`Invalid backup file: ${reason} Nothing was changed.`);
}

function serializeEntry(key: string, value: unknown): string {
  if (RAW_STRING_STORAGE_KEYS.has(key)) {
    if (FLAG_KEYS.has(key) || key === STORAGE_KEYS.schemaVersion) {
      const flag = typeof value === 'number' ? String(value) : value;
      const allowed = key === STORAGE_KEYS.schemaVersion ? null : ['0', '1'];
      if (typeof flag !== 'string' || (allowed ? !allowed.includes(flag) : !/^\d+$/.test(flag))) {
        throw invalid(`"${key}" has an unexpected value.`);
      }
      if (key === STORAGE_KEYS.schemaVersion && Number(flag) > KAIO_SCHEMA_VERSION) {
        throw invalid('it was made by a newer version of Kaio. Update Kaio, then restore again.');
      }
      return flag;
    }
    if (typeof value !== 'string') {
      throw invalid(`"${key}" should be text.`);
    }
    if (key === STORAGE_KEYS.theme && value !== 'dark' && value !== 'light') {
      throw invalid(`"${key}" has an unexpected value.`);
    }
    if (key === STORAGE_KEYS.lastBackupAt && value && Number.isNaN(Date.parse(value))) {
      throw invalid(`"${key}" is not a valid date.`);
    }
    return value;
  }

  if (RECORD_LIST_KEYS.has(key)) {
    if (!Array.isArray(value) || !value.every(isPlainObject)) {
      throw invalid(`"${key}" should be a list of records.`);
    }
    return JSON.stringify(value);
  }
  if (key === STORAGE_KEYS.allergens || key === STORAGE_KEYS.openingDays) {
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
      throw invalid(`"${key}" should be a list of names.`);
    }
    return JSON.stringify(value);
  }
  if (key === STORAGE_KEYS.missedTasks) {
    if (value !== null && (!Array.isArray(value) || !value.every(isPlainObject))) {
      throw invalid(`"${key}" should be a list of records.`);
    }
    return JSON.stringify(value);
  }
  if (RECORD_OBJECT_KEYS.has(key)) {
    if (!isPlainObject(value)) {
      throw invalid(`"${key}" should be a set of records.`);
    }
    return JSON.stringify(value);
  }
  if (key === STORAGE_KEYS.tempScreen) {
    if (typeof value !== 'string' || !TEMP_SCREENS.includes(value)) {
      throw invalid(`"${key}" has an unexpected value.`);
    }
    return JSON.stringify(value);
  }

  // Unknown kaio-/cafe- key (e.g. from a newer Kaio): keep JSON values as
  // JSON and plain strings as-is, matching how the old exporter wrote them.
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** Validate a parsed backup file without touching storage. Throws with a clear reason. */
export function validateBackup(data: unknown): ValidatedBackup {
  if (!isPlainObject(data)) {
    throw invalid('it does not contain Kaio backup data.');
  }

  const meta = data._backup;
  if (meta !== undefined) {
    if (!isPlainObject(meta)) throw invalid('its backup details are damaged.');
    if (meta.app !== undefined && meta.app !== 'Kaio') {
      throw invalid('it was not made by Kaio.');
    }
    if (meta.schemaVersion !== undefined) {
      const v = typeof meta.schemaVersion === 'string' ? Number(meta.schemaVersion) : meta.schemaVersion;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
        throw invalid('its schema version is not recognised.');
      }
      if (v > KAIO_SCHEMA_VERSION) {
        throw invalid('it was made by a newer version of Kaio. Update Kaio, then restore again.');
      }
    }
  }

  const entries: [string, string][] = [];
  let ignored = 0;
  for (const [key, value] of Object.entries(data)) {
    if (key === '_backup') continue;
    if (!isKaioStorageKey(key)) {
      ignored++;
      continue;
    }
    if (!KEY_SHAPE.test(key)) {
      throw invalid(`"${key}" is not a recognised Kaio data key.`);
    }
    entries.push([key, serializeEntry(key, value)]);
  }

  if (entries.length === 0) {
    throw invalid('it contains no Kaio data to restore.');
  }
  return { entries, ignored };
}

function snapshotKaioKeys(): [string, string][] {
  const snapshot: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && isKaioStorageKey(key)) {
      const value = localStorage.getItem(key);
      if (value !== null) snapshot.push([key, value]);
    }
  }
  return snapshot;
}

function clearKaioKeys() {
  for (const [key] of snapshotKaioKeys()) localStorage.removeItem(key);
}

/**
 * Restore a parsed backup: validate first, clear old Kaio keys, then write.
 * On any write failure the previous data is restored and an Error with a
 * user-facing message is thrown.
 */
export function restoreBackup(data: unknown): RestoreResult {
  const { entries, ignored } = validateBackup(data);
  const previous = snapshotKaioKeys();

  try {
    clearKaioKeys();
    for (const [key, value] of entries) localStorage.setItem(key, value);
    // Stamp the current schema (covers backups made before it existed).
    localStorage.setItem(STORAGE_KEYS.schemaVersion, String(KAIO_SCHEMA_VERSION));
  } catch (error) {
    reportStorageError(entries[0]?.[0] ?? STORAGE_KEYS.schemaVersion, error);
    try {
      clearKaioKeys();
      for (const [key, value] of previous) localStorage.setItem(key, value);
    } catch {
      throw new Error(
        'Restore failed and your previous data could not be fully put back. ' +
        'Free up space on this device, then restore from your backup file again.',
      );
    }
    throw new Error(
      'Restore failed — this device’s storage may be full. ' +
      'Your previous data has been put back and nothing was changed.',
    );
  }

  return { restored: entries.length, ignored };
}

/** Collect all Kaio data on this device for a backup file. */
export function gatherBackupData(): Record<string, unknown> {
  ensureSchemaVersion();
  const backup: Record<string, unknown> = {};
  for (const [key, raw] of snapshotKaioKeys()) {
    if (RAW_STRING_STORAGE_KEYS.has(key)) {
      backup[key] = raw;
    } else {
      try {
        backup[key] = JSON.parse(raw) as unknown;
      } catch {
        backup[key] = raw;
      }
    }
  }
  return backup;
}
