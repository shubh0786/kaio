import { KAIO_SCHEMA_VERSION, ensureSchemaVersion, reportStorageError } from './storage';
import { RAW_STRING_STORAGE_KEYS, STORAGE_KEYS, isKaioStorageKey } from './storageKeys';
import { sanitizeClosedRanges } from './closedDays';
import { clearPinSession } from './pinAuth';
import { chainAuditEntry, type AuditEntry } from './auditTrail';
import { clearCurrentKaioEntries, listCurrentKaioEntries, physicalStorageKey } from './storageNamespace';
import { localToday, sanitizeTempImport } from '../temp-log/tempSecurity';

/**
 * Safe full-backup gather/restore (security audit 2026-12-26, H1+H2).
 *
 * Gather guarantees:
 * - PIN credentials never leave the device: staff PIN hashes, the manager
 *   PIN hash, the PIN-enabled flag, PIN session/throttle state are all
 *   excluded. PINs must be re-set after restoring on a new device.
 * - Device state (staff mode, demo mode) is excluded — it belongs to this
 *   device, not to the records.
 * - Only known Kaio keys are gathered; unknown `kaio-`/`cafe-` keys found
 *   in storage are left out rather than copied into the file.
 *
 * Restore guarantees:
 * - Only known Kaio keys are written. Unknown `kaio-`/`cafe-` keys and
 *   foreign keys in the file are ignored and counted, never stored.
 * - PIN keys in an old/crafted backup are ignored (with a notice); the
 *   PINs already on this device are preserved across the restore.
 * - The local audit trail is preserved, never replaced by the file's
 *   trail; a restore entry is appended noting how many file-trail entries
 *   were ignored. The file's trail stays in the file as a record, but it
 *   cannot rewrite this device's history.
 * - Local staff-mode/demo-mode state is preserved; the file cannot
 *   silently turn staff mode on or off.
 * - The whole file is validated before anything is touched, so an invalid
 *   backup leaves current data exactly as it was. If writing fails
 *   part-way (e.g. storage full), the previous data is put back.
 * - Crash-prone fields are sanitized on the way in (M15) and any live PIN
 *   session is cleared on restore (M5) so identity never carries across.
 */

/** Plain-language note stamped into every backup file's metadata. */
export const BACKUP_PIN_EXCLUSION_NOTE =
  'PINs are not included in this backup. Staff and manager PINs stay on the ' +
  'device they were set on and must be re-set after restoring on a new device.';

export interface BackupSensitiveSummary {
  /** PIN-credential keys present in the file that will be/were ignored. */
  pinKeysIgnored: string[];
  /** Well-formed kaio-/cafe- keys this version of Kaio does not know. */
  unknownKeysIgnored: string[];
  /** Audit entries in the file (ignored on restore; local trail kept). */
  auditEntriesInFile: number | null;
  /** Staff-mode flag in the file, if present (local state is kept instead). */
  staffModeInFile: boolean | null;
  /** Demo-mode flag in the file, if present (local state is kept instead). */
  demoModeInFile: boolean | null;
}

export interface ValidatedBackup {
  /** [key, exact string to store] pairs, ready to write. */
  entries: [string, string][];
  /** Entries skipped: foreign, unknown, PIN, device-state and audit keys. */
  ignored: number;
  sensitive: BackupSensitiveSummary;
  /** Legacy temp-only file: write only these keys, keep everything else. */
  partial?: boolean;
}

export interface RestoreResult {
  restored: number;
  ignored: number;
  pinKeysIgnored: string[];
  unknownKeysIgnored: string[];
  /** File audit entries ignored (local trail preserved + restore appended). */
  auditEntriesIgnored: number;
  /** User-facing notices about sensitive handling during the restore. */
  notices: string[];
}

export interface BackupCategoryCount {
  label: string;
  keys: number;
  /** Records across those keys (list lengths / object sizes / 1 per flag). */
  records: number;
}

export interface BackupPreview {
  exportedBy: string | null;
  exportedAt: string | null;
  schemaVersion: number | null;
  businessNameInFile: string | null;
  currentBusinessName: string | null;
  entryCount: number;
  ignored: number;
  categories: BackupCategoryCount[];
  sensitive: BackupSensitiveSummary;
  /** Plain-language list of sensitive changes/handling to confirm. */
  sensitiveChanges: string[];
}

const KEY_SHAPE = /^(?:kaio|cafe)-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * True for any key holding PIN credentials or PIN session/throttle state.
 * Pattern-based as well as exact, so legacy/unknown PIN keys (e.g.
 * `kaio-test-role-pins-v1`, `kaio-pin-session-v1`, `pin-throttle-v1:*`)
 * are caught too.
 */
export function isPinCredentialKey(key: string): boolean {
  return (
    key === STORAGE_KEYS.staffPins ||
    key === STORAGE_KEYS.managerPin ||
    key === STORAGE_KEYS.pinEnabled ||
    key === STORAGE_KEYS.pinSessionMinutes ||
    key.startsWith('pin-throttle-') ||
    /(?:^|-)pins?(?:-|$)/.test(key) ||
    // Device signing/private keys and any future credential keys get the
    // same treatment: never gathered, ignored in a file, preserved locally
    // across restore (e.g. kaio-device-signing-key-v1).
    /(?:^|-)(?:signing|private|secret|credential)s?(?:-|$)/.test(key)
  );
}

/** Device-state keys: preserved locally across restore, never gathered. */
const DEVICE_STATE_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.staffMode,
  STORAGE_KEYS.demoMode,
]);

/** Keys whose local value survives a restore untouched (audit handled apart). */
function isPreservedLocalKey(key: string): boolean {
  return isPinCredentialKey(key) || DEVICE_STATE_KEYS.has(key);
}

// Known keys that must hold a JSON list of record objects. Includes the
// Chomp-record / Chomp-admin / manager-ops / quiz / Ask-Kaio keys that
// live outside STORAGE_KEYS, so legit backups keep all their records.
const RECORD_LIST_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.tempUnits,
  STORAGE_KEYS.tempRecords,
  STORAGE_KEYS.tempNotes,
  STORAGE_KEYS.cleaningLog,
  STORAGE_KEYS.maintenanceLog,
  STORAGE_KEYS.staffList,
  STORAGE_KEYS.trainingRecords,
  STORAGE_KEYS.quizRecords,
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
  STORAGE_KEYS.taskConfig,
  STORAGE_KEYS.opsRoster,
  STORAGE_KEYS.opsPrep,
  STORAGE_KEYS.opsPrepTemplates,
  STORAGE_KEYS.opsStock,
  STORAGE_KEYS.opsLabels,
  STORAGE_KEYS.opsWaste,
  // Chomp-parity record modules (src/lib/chompRecords.ts).
  'kaio-chomp-receiving-sending-v1',
  'kaio-supplier-orders-v1',
  'kaio-chomp-diary-topics-v1',
  'kaio-chomp-pest-checks-v1',
  'kaio-chomp-maintenance-v1',
  'kaio-chomp-food-recalls-v1',
  'kaio-chomp-hot-holding-v1',
  'kaio-chomp-reheating-v1',
  'kaio-chomp-cooling-3stage-v1',
  'kaio-chomp-meat-poultry-weekly-v1',
  'kaio-chomp-calibration-v1',
  // Chomp admin lists (src/lib/chompAdmin.ts).
  'kaio-chomp-supplier-extras',
  'kaio-chomp-receivers',
  'kaio-chomp-documents',
  'kaio-chomp-closed-weekly',
  'kaio-chomp-team-access',
  'kaio-chomp-training-reviews',
  'kaio-chomp-training-assignments',
  'kaio-chomp-task-templates',
  'kaio-ask-unanswered',
  STORAGE_KEYS.equipment,
]);

// Known keys that must hold a JSON object.
const RECORD_OBJECT_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.diaryChecks,
  STORAGE_KEYS.kitchenTasks,
  STORAGE_KEYS.setupConfig,
  STORAGE_KEYS.setupProcesses,
  STORAGE_KEYS.guidedSnooze,
  'kaio-escalation-acks',
  'kaio-cleaning-map',
  'kaio-reminders-v1',
]);

// Known keys that must hold a JSON list of strings.
const STRING_LIST_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.allergens,
  STORAGE_KEYS.openingDays,
  STORAGE_KEYS.unitWalkOrder,
]);

// Plain-string keys stored raw (RAW_STRING_STORAGE_KEYS) plus Ask Kaio's
// language preference, which is also a raw string.
const ASK_LANGUAGE_KEY = 'kaio-ask-language';
const ASK_LANGUAGES = ['en', 'mi', 'es', 'hi'];

// Plain-string on/off flags; older backups may hold them as JSON numbers
// (the old exporter parsed "1" into 1). PIN/demo/staff flags are handled
// as sensitive/device state before this point and never reach here.
const FLAG_KEYS: ReadonlySet<string> = new Set([STORAGE_KEYS.setupComplete]);

const TEMP_SCREENS = ['landing', 'logging', 'complete', 'records', 'dashboard', 'calendar'];

/**
 * Every key a backup may carry. Anything `kaio-`/`cafe-` outside this set
 * (and outside the sensitive/device/audit handling) is unknown: ignored
 * and counted on restore, excluded on gather — never stored as arbitrary
 * JSON. New storage keys must be added here (with a shape above) to be
 * backed up.
 */
const KNOWN_BACKUP_KEYS: ReadonlySet<string> = new Set([
  ...Object.values(STORAGE_KEYS),
  ...RECORD_LIST_KEYS,
  ...RECORD_OBJECT_KEYS,
  ...STRING_LIST_KEYS,
  ASK_LANGUAGE_KEY,
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(reason: string): Error {
  return new Error(`Invalid backup file: ${reason} Nothing was changed.`);
}

/**
 * L12 (re-audit 2026-12-27): hard cap on import/backup file size, checked
 * BEFORE the file is read or parsed so a huge/crafted file cannot exhaust
 * memory on the café tablet. Kaio data lives in localStorage (single-digit
 * MB on most devices, photos included), so 32 MiB is generous headroom for
 * a legitimate backup while still bounding the parse.
 */
export const MAX_BACKUP_FILE_BYTES = 32 * 1024 * 1024;

/**
 * Throw (user-facing message) if `file` exceeds the import size cap.
 * Callers MUST call this with the picked File before FileReader/JSON.parse.
 */
export function assertBackupFileSize(
  file: { size: number },
  maxBytes: number = MAX_BACKUP_FILE_BYTES,
): void {
  if (!file || typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size < 0) {
    throw invalid('it could not be read.');
  }
  if (file.size > maxBytes) {
    throw invalid(
      `it is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB; ` +
        `the limit is ${Math.round(maxBytes / (1024 * 1024))} MB). ` +
        'Choose a Kaio backup file.',
    );
  }
}

/**
 * Parse backup JSON text with the size cap enforced before JSON.parse
 * (defence in depth for callers that already hold the text).
 */
export function parseBackupJsonText(raw: string): unknown {
  if (typeof raw !== 'string') throw invalid('it could not be read.');
  assertBackupFileSize({ size: new TextEncoder().encode(raw).length });
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw invalid('it is not a valid Kaio backup JSON.');
  }
}

/** Parse an on/off flag from a backup ('1'/1/'0'/0); null if unrecognised. */
function parseFlag(value: unknown): boolean | null {
  if (value === '1' || value === 1) return true;
  if (value === '0' || value === 0) return false;
  return null;
}

/* ---- M15 crash-subset sanitizers (re-audit 2026-12-27) ----
 * Restore validation used to accept any "list of plain objects", so a
 * crafted/corrupt backup could store e.g. `allergens: "Milk"` or a numeric
 * `date` and crash the allergen register / guided queue at next open —
 * with site-data clear (total loss) as the only recovery. The sanitizers
 * below coerce/drop only the crash-prone fields of the known crash subset
 * (menu/allergen lists, dated lists feeding the guided queue, closed
 * days, diary). Every other field — photos included — is preserved
 * exactly as stored, and legitimate old records pass through unchanged.
 */

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const stringOrEmpty = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Keep string date-ish fields; drop non-string ones (record is kept). */
const DATE_FIELDS = [
  'date', 'periodStart', 'periodEnd', 'createdAt', 'expiryDate',
  'signedAt', 'enteredAt', 'lastUpdated', 'purchaseDate', 'dueDate',
] as const;

function sanitizeDatedRecord(rec: Record<string, unknown>): Record<string, unknown> {
  const out = { ...rec };
  for (const field of DATE_FIELDS) {
    if (field in out && typeof out[field] !== 'string') delete out[field];
  }
  return out;
}

/** Lists whose records feed date logic (guided queue, pack, alerts). */
const DATED_LIST_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.tempRecords,
  STORAGE_KEYS.cleaningLog,
  STORAGE_KEYS.maintenanceLog,
  STORAGE_KEYS.trainingRecords,
  STORAGE_KEYS.quizRecords,
  STORAGE_KEYS.sicknessLog,
  STORAGE_KEYS.deliveries,
  STORAGE_KEYS.complaints,
  STORAGE_KEYS.incidents,
  STORAGE_KEYS.reviews,
  STORAGE_KEYS.weeklyCookingChecks,
  STORAGE_KEYS.weeklyCoolingChecks,
  STORAGE_KEYS.calibrations,
  STORAGE_KEYS.diaryMoves,
  STORAGE_KEYS.correctiveActions,
]);

function sanitizeRecordList(key: string, value: Record<string, unknown>[]): unknown[] {
  if (key === STORAGE_KEYS.closedDays) return sanitizeClosedRanges(value);
  if (key === STORAGE_KEYS.menuItems) {
    return value.map((rec, i) => ({
      ...sanitizeDatedRecord(rec),
      id: typeof rec.id === 'string' && rec.id ? rec.id : `restored-menu-${i}`,
      name: stringOrEmpty(rec.name),
      category: stringOrEmpty(rec.category),
      notes: stringOrEmpty(rec.notes),
      allergens: stringList(rec.allergens),
    }));
  }
  if (key === STORAGE_KEYS.outsourcedProducts) {
    return value.map((rec, i) => ({
      ...sanitizeDatedRecord(rec),
      id: typeof rec.id === 'string' && rec.id ? rec.id : `restored-outsourced-${i}`,
      name: stringOrEmpty(rec.name),
      supplier: stringOrEmpty(rec.supplier),
      ingredients: stringOrEmpty(rec.ingredients),
      notes: stringOrEmpty(rec.notes),
      allergens: stringList(rec.allergens),
      mayContain: stringList(rec.mayContain),
      specSheetAvailable: rec.specSheetAvailable === true,
      lastUpdated: stringOrEmpty(rec.lastUpdated),
    }));
  }
  if (key === STORAGE_KEYS.tempUnits) {
    // A unit without a string id or finite target range crashes/misleads
    // the guided queue and pack; drop only those unusable units.
    return value
      .filter(
        (rec) =>
          typeof rec.id === 'string' && rec.id &&
          typeof rec.minTemp === 'number' && Number.isFinite(rec.minTemp) &&
          typeof rec.maxTemp === 'number' && Number.isFinite(rec.maxTemp),
      )
      .map((rec) => ({ ...rec, name: stringOrEmpty(rec.name) }));
  }
  if (key === STORAGE_KEYS.certificates) {
    // Pack sorts by expiryDate and alerts parse it: both need strings.
    return value
      .filter((rec) => typeof rec.name === 'string' && typeof rec.expiryDate === 'string')
      .map((rec) => sanitizeDatedRecord(rec));
  }
  if (key === STORAGE_KEYS.calibrations) {
    // Photo evidence must be a capped JPEG data URL (the only shape the
    // compressor stores); anything else from a crafted file is dropped,
    // never rendered or kept bloating localStorage.
    return value.map((rec) => {
      const clean = sanitizeDatedRecord(rec);
      const photo = clean.photoDataUrl;
      if (typeof photo !== 'string' ||
          !photo.startsWith('data:image/jpeg;base64,') || photo.length > 200_000) {
        delete clean.photoDataUrl;
      }
      return clean;
    });
  }
  if (DATED_LIST_KEYS.has(key)) return value.map(sanitizeDatedRecord);
  return value;
}

function sanitizeRecordObject(key: string, value: Record<string, unknown>): unknown {
  if (key === STORAGE_KEYS.diaryChecks) {
    const out: Record<string, unknown> = {};
    for (const [day, entry] of Object.entries(value)) {
      if (!isPlainObject(entry)) continue;
      const clean: Record<string, unknown> = { ...entry };
      for (const field of ['openingChecks', 'closingChecks'] as const) {
        if (field in clean) {
          clean[field] = Array.isArray(clean[field])
            ? (clean[field] as unknown[]).map((v) => v === true)
            : [];
        }
      }
      for (const field of ['notes', 'pestNotes', 'recorder'] as const) {
        if (field in clean && typeof clean[field] !== 'string') delete clean[field];
      }
      out[day] = clean;
    }
    return out;
  }
  if (key === STORAGE_KEYS.guidedSnooze) {
    const out: Record<string, string> = {};
    for (const [id, day] of Object.entries(value)) {
      if (typeof day === 'string') out[id] = day;
    }
    return out;
  }
  return value;
}

function serializeEntry(key: string, value: unknown): string {
  if (key === ASK_LANGUAGE_KEY) {
    if (typeof value !== 'string' || !ASK_LANGUAGES.includes(value)) {
      throw invalid(`"${key}" has an unexpected value.`);
    }
    return value;
  }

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
    if (Array.isArray(value) && value.length > 100_000) {
      throw invalid(`"${key}" contains too many records.`);
    }
    if (!Array.isArray(value) || !value.every(isPlainObject)) {
      throw invalid(`"${key}" should be a list of records.`);
    }
    return JSON.stringify(sanitizeRecordList(key, value));
  }
  if (STRING_LIST_KEYS.has(key)) {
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
    return JSON.stringify(sanitizeRecordObject(key, value));
  }
  if (key === STORAGE_KEYS.tempScreen) {
    if (typeof value !== 'string' || !TEMP_SCREENS.includes(value)) {
      throw invalid(`"${key}" has an unexpected value.`);
    }
    return JSON.stringify(value);
  }

  // Allowlisted but unclassified — refuse rather than store arbitrary JSON.
  throw invalid(`"${key}" is not a recognised Kaio data key.`);
}

/** Validate a parsed backup file without touching storage. Throws with a clear reason. */
export function validateBackup(data: unknown): ValidatedBackup {
  if (!isPlainObject(data)) {
    throw invalid('it does not contain Kaio backup data.');
  }

  const meta = data._backup;
  if (meta !== undefined) {
    if (!isPlainObject(meta)) throw invalid('its backup details are damaged.');
    if (meta.app !== 'Kaio') {
      throw invalid('it was not made by Kaio.');
    }
    if (meta.exportedAt !== undefined &&
        (typeof meta.exportedAt !== 'string' || Number.isNaN(Date.parse(meta.exportedAt)))) {
      throw invalid('its backup details are damaged.');
    }
    if (meta.exportedBy !== undefined &&
        (typeof meta.exportedBy !== 'string' || meta.exportedBy.length > 200)) {
      throw invalid('its backup details are damaged.');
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
  const sensitive: BackupSensitiveSummary = {
    pinKeysIgnored: [],
    unknownKeysIgnored: [],
    auditEntriesInFile: null,
    staffModeInFile: null,
    demoModeInFile: null,
  };
  let ignored = 0;
  for (const [key, value] of Object.entries(data)) {
    if (key === '_backup') continue;
    // PIN credentials are ignored whatever shape they arrive in — an old
    // backup containing them still restores its records.
    if (isPinCredentialKey(key)) {
      sensitive.pinKeysIgnored.push(key);
      ignored++;
      continue;
    }
    if (!isKaioStorageKey(key)) {
      ignored++;
      continue;
    }
    if (!KEY_SHAPE.test(key)) {
      throw invalid(`"${key}" is not a recognised Kaio data key.`);
    }
    if (key === STORAGE_KEYS.auditTrail) {
      if (!Array.isArray(value) || !value.every(isPlainObject)) {
        throw invalid(`"${key}" should be a list of records.`);
      }
      // Checkpoint record is chain metadata, not an audit entry.
      sensitive.auditEntriesInFile = value.filter(
        (e) => (e as { kind?: unknown }).kind !== 'checkpoint',
      ).length;
      ignored++;
      continue;
    }
    if (key === STORAGE_KEYS.staffMode) {
      sensitive.staffModeInFile = parseFlag(value);
      ignored++;
      continue;
    }
    if (key === STORAGE_KEYS.demoMode) {
      sensitive.demoModeInFile = parseFlag(value);
      ignored++;
      continue;
    }
    if (!KNOWN_BACKUP_KEYS.has(key)) {
      sensitive.unknownKeysIgnored.push(key);
      ignored++;
      continue;
    }
    entries.push([key, serializeEntry(key, value)]);
  }

  // Legacy temp-only backup ({units, records, notes} from the removed
  // temperature-only duplicate): strictly sanitised, signatures stripped,
  // and restored PARTIALLY — only the temperature keys are replaced,
  // everything else on the device is kept.
  const legacyTempKeys = ['units', 'records', 'notes'].filter((k) => k in data);
  if (entries.length === 0 && legacyTempKeys.length > 0) {
    const result = sanitizeTempImport(data, [], {
      today: localToday(), nowISO: new Date().toISOString(), allowHistory: true,
    });
    if (!result.ok) throw invalid(result.error);
    const partialEntries: [string, string][] = [];
    if (result.data.units !== undefined) partialEntries.push([STORAGE_KEYS.tempUnits, JSON.stringify(result.data.units)]);
    if (result.data.records !== undefined) partialEntries.push([STORAGE_KEYS.tempRecords, JSON.stringify(result.data.records)]);
    if (result.data.notes !== undefined) partialEntries.push([STORAGE_KEYS.tempNotes, JSON.stringify(result.data.notes)]);
    if (partialEntries.length === 0) throw invalid('it contains no Kaio data to restore.');
    return { entries: partialEntries, ignored, sensitive, partial: true };
  }

  if (entries.length === 0) {
    throw invalid('it contains no Kaio data to restore.');
  }
  // Size caps on what would actually be written (defence in depth behind
  // the file-size cap): no single entry or total may exceed the backup cap.
  let totalBytes = 0;
  for (const [key, value] of entries) {
    const bytes = new TextEncoder().encode(value).length;
    if (bytes > MAX_BACKUP_FILE_BYTES / 2) {
      throw invalid(`"${key}" is too large to restore.`);
    }
    totalBytes += bytes;
    if (totalBytes > MAX_BACKUP_FILE_BYTES) {
      throw invalid('it is too large to restore on this device.');
    }
  }
  return { entries, ignored, sensitive };
}

/* ---- restore preview (pure: file + current-device context in, summary out) ---- */

const CATEGORY_BY_KEY: [string, ReadonlySet<string> | ((key: string) => boolean)][] = [
  ['Temperatures', new Set([STORAGE_KEYS.tempUnits, STORAGE_KEYS.tempRecords, STORAGE_KEYS.tempNotes, STORAGE_KEYS.tempScreen, STORAGE_KEYS.unitWalkOrder])],
  ['Diary, cleaning & maintenance', new Set([STORAGE_KEYS.diaryChecks, STORAGE_KEYS.cleaningLog, STORAGE_KEYS.maintenanceLog, STORAGE_KEYS.equipment, STORAGE_KEYS.diaryMoves, STORAGE_KEYS.kitchenTasks, STORAGE_KEYS.missedTasks, STORAGE_KEYS.taskConfig, STORAGE_KEYS.guidedSnooze, 'kaio-cleaning-map', 'kaio-escalation-acks'])],
  ['Staff, training & sickness', new Set([STORAGE_KEYS.staffList, STORAGE_KEYS.trainingRecords, STORAGE_KEYS.quizRecords, STORAGE_KEYS.sicknessLog, 'kaio-chomp-team-access', 'kaio-chomp-training-reviews', 'kaio-chomp-training-assignments'])],
  ['Suppliers, deliveries & customers', new Set([STORAGE_KEYS.suppliers, STORAGE_KEYS.deliveries, STORAGE_KEYS.complaints, STORAGE_KEYS.incidents, 'kaio-chomp-supplier-extras', 'kaio-chomp-receivers', 'kaio-supplier-orders-v1'])],
  ['Menu, allergens & cooking', new Set([STORAGE_KEYS.menuItems, STORAGE_KEYS.allergens, STORAGE_KEYS.outsourcedProducts, STORAGE_KEYS.cookingMethods, STORAGE_KEYS.weeklyCookingChecks, STORAGE_KEYS.coolingMethods, STORAGE_KEYS.weeklyCoolingChecks, 'kaio-ask-unanswered', ASK_LANGUAGE_KEY])],
  ['Compliance records', (key) => key.startsWith('kaio-chomp-') || [STORAGE_KEYS.calibrations, STORAGE_KEYS.correctiveActions, STORAGE_KEYS.certificates, STORAGE_KEYS.closedDays, STORAGE_KEYS.reviews].includes(key as never)],
  ['Manager ops', new Set([STORAGE_KEYS.opsRoster, STORAGE_KEYS.opsPrep, STORAGE_KEYS.opsPrepTemplates, STORAGE_KEYS.opsStock, STORAGE_KEYS.opsLabels, STORAGE_KEYS.opsWaste])],
  ['Business & settings', new Set([STORAGE_KEYS.recorder, STORAGE_KEYS.theme, STORAGE_KEYS.homeMode, STORAGE_KEYS.venueTitle, STORAGE_KEYS.setupComplete, STORAGE_KEYS.lastBackupAt, STORAGE_KEYS.schemaVersion, STORAGE_KEYS.businessType, STORAGE_KEYS.openingDays, STORAGE_KEYS.setupProcesses, STORAGE_KEYS.riskCategory, STORAGE_KEYS.setupConfig, 'kaio-reminders-v1'])],
];

function categoryOf(key: string): string {
  for (const [label, match] of CATEGORY_BY_KEY) {
    if (typeof match === 'function' ? match(key) : match.has(key)) return label;
  }
  return 'Other records';
}

function recordCount(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (isPlainObject(value)) return Object.keys(value).length;
  return 1;
}

export interface BackupPreviewContext {
  /** Business name currently on this device, if any. */
  currentBusinessName?: string | null;
  /** Whether staff mode is currently on on this device. */
  currentStaffMode?: boolean;
}

/**
 * Summarise a backup file for the restore confirmation: provenance,
 * business name in the file vs on this device, per-category counts, and
 * the sensitive handling (PINs, audit trail, staff mode) that will apply.
 * Pure — reads no storage; pass the current-device context in.
 * Throws (like validateBackup) if the file is not a valid backup.
 */
export function previewBackup(data: unknown, current: BackupPreviewContext = {}): BackupPreview {
  const { entries, ignored, sensitive, partial } = validateBackup(data);
  const file = data as Record<string, unknown>;
  const meta = isPlainObject(file._backup) ? file._backup : {};
  const exportedBy = typeof meta.exportedBy === 'string' && meta.exportedBy ? meta.exportedBy : null;
  const exportedAt = typeof meta.exportedAt === 'string' && meta.exportedAt ? meta.exportedAt : null;
  const schemaRaw = typeof meta.schemaVersion === 'string' ? Number(meta.schemaVersion) : meta.schemaVersion;
  const schemaVersion = typeof schemaRaw === 'number' && Number.isInteger(schemaRaw) ? schemaRaw : null;
  const businessNameInFile =
    typeof file[STORAGE_KEYS.venueTitle] === 'string' && file[STORAGE_KEYS.venueTitle]
      ? (file[STORAGE_KEYS.venueTitle] as string)
      : null;
  const currentBusinessName = current.currentBusinessName?.trim() ? current.currentBusinessName : null;

  const byCategory = new Map<string, BackupCategoryCount>();
  for (const [key, serialized] of entries) {
    const label = categoryOf(key);
    const bucket = byCategory.get(label) ?? { label, keys: 0, records: 0 };
    bucket.keys++;
    let value: unknown = file[key];
    if (value === undefined) {
      try { value = JSON.parse(serialized) as unknown; } catch { value = serialized; }
    }
    bucket.records += recordCount(value);
    byCategory.set(label, bucket);
  }
  const categories = CATEGORY_BY_KEY.map(([label]) => byCategory.get(label)).filter(
    (c): c is BackupCategoryCount => c !== undefined,
  );
  const other = byCategory.get('Other records');
  if (other) categories.push(other);

  const sensitiveChanges: string[] = [];
  if (partial) {
    sensitiveChanges.push(
      'This is an old temperature-only backup: only temperature units, records and notes ' +
      'will be replaced (imported records are unsigned); all other data on this device is kept.',
    );
  }
  if (sensitive.pinKeysIgnored.length > 0) {
    sensitiveChanges.push(
      `This file contains PIN/credential data (${sensitive.pinKeysIgnored.length} PIN/credential ` +
        `entr${sensitive.pinKeysIgnored.length === 1 ? 'y' : 'ies'}). It will be ignored — ` +
        'the PINs already set on this device stay unchanged.',
    );
  } else {
    sensitiveChanges.push('PINs are not in this file and will not change — PINs on this device stay as they are.');
  }
  if (sensitive.auditEntriesInFile !== null) {
    sensitiveChanges.push(
      `The file's audit history (${sensitive.auditEntriesInFile} ` +
        `entr${sensitive.auditEntriesInFile === 1 ? 'y' : 'ies'}) will not replace this device's ` +
        'audit trail. The local trail is kept and a restore entry is added to it.',
    );
  } else {
    sensitiveChanges.push("This device's audit trail is kept, and a restore entry is added to it.");
  }
  if (sensitive.staffModeInFile !== null) {
    const fileState = sensitive.staffModeInFile ? 'on' : 'off';
    const localState = current.currentStaffMode ? 'on' : 'off';
    sensitiveChanges.push(
      sensitive.staffModeInFile === Boolean(current.currentStaffMode)
        ? `Staff mode is ${fileState} in the file and ${localState} on this device — it stays ${localState}.`
        : `Staff mode is ${fileState} in the file but ${localState} on this device — restoring will NOT ` +
            `change it; staff mode stays ${localState}.`,
    );
  }
  if (sensitive.demoModeInFile !== null) {
    sensitiveChanges.push('The file\'s demo-mode flag will be ignored — this device\'s demo state stays unchanged.');
  }
  if (sensitive.unknownKeysIgnored.length > 0) {
    sensitiveChanges.push(
      `${sensitive.unknownKeysIgnored.length} unrecognised data ` +
        `entr${sensitive.unknownKeysIgnored.length === 1 ? 'y' : 'ies'} in the file will be ignored ` +
        '(possibly from a newer version of Kaio).',
    );
  }
  if (businessNameInFile && currentBusinessName && businessNameInFile !== currentBusinessName) {
    sensitiveChanges.push(
      `Business name will change from “${currentBusinessName}” to “${businessNameInFile}”.`,
    );
  }

  return {
    exportedBy,
    exportedAt,
    schemaVersion,
    businessNameInFile,
    currentBusinessName,
    entryCount: entries.length,
    ignored,
    categories,
    sensitive,
    sensitiveChanges,
  };
}

/**
 * This namespace's Kaio entries as [logicalKey, rawValue]. Beta backup /
 * restore therefore only ever sees beta data, live only live data, and
 * the backup file itself always carries logical keys.
 */
function snapshotKaioKeys(): [string, string][] {
  return listCurrentKaioEntries();
}

function clearKaioKeys() {
  clearCurrentKaioEntries();
}

/**
 * Local audit trail with a restore entry appended (newest first, matching
 * auditTrail.ts), chained onto the existing trail so the restore itself
 * is tamper-evident and the checkpoint/eviction anchor is preserved.
 * Entries that are not plain objects are dropped; an unparseable trail
 * starts fresh with the restore entry.
 */
function auditTrailWithRestoreEntry(
  previousRaw: string | null,
  detail: string,
  who: string,
): string {
  let existing: AuditEntry[] = [];
  if (previousRaw) {
    try {
      const parsed: unknown = JSON.parse(previousRaw);
      if (Array.isArray(parsed)) {
        existing = parsed.filter(
          (e): e is AuditEntry =>
            isPlainObject(e) && typeof (e as { at?: unknown }).at === 'string',
        );
      }
    } catch {
      existing = [];
    }
  }
  const checkpoint =
    existing.filter((e) => e.kind === 'checkpoint').pop() ?? null;
  const draft: AuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    who: who || 'Recorder',
    signed: false,
    module: 'backup',
    refId: 'restore',
    action: 'create',
    detail,
  };
  return JSON.stringify(chainAuditEntry(existing, checkpoint, draft).records);
}

export interface RestoreOptions {
  /** Name recorded as who performed the restore in the audit entry. */
  restoredBy?: string;
}

/**
 * Restore a parsed backup: validate first, clear old Kaio keys, then write.
 * Local PINs, staff/demo mode and the audit trail are preserved (see the
 * module comment). On any write failure the previous data is restored and
 * an Error with a user-facing message is thrown.
 */
export function restoreBackup(data: unknown, options: RestoreOptions = {}): RestoreResult {
  const { entries, ignored, sensitive, partial } = validateBackup(data);
  let previous: [string, string][];
  try {
    previous = snapshotKaioKeys();
  } catch {
    throw new Error('Restore was not done: this device’s storage could not be read, so no snapshot could be taken. Nothing was changed.');
  }
  const previousByKey = new Map(previous);
  const preserved = previous.filter(([key]) => isPreservedLocalKey(key));

  const meta = isPlainObject((data as Record<string, unknown>)._backup)
    ? ((data as Record<string, unknown>)._backup as Record<string, unknown>)
    : {};
  const provenance = [
    typeof meta.exportedBy === 'string' && meta.exportedBy ? `exported by ${meta.exportedBy}` : null,
    typeof meta.exportedAt === 'string' && meta.exportedAt ? `at ${meta.exportedAt}` : null,
  ].filter(Boolean).join(' ');
  const auditEntriesIgnored = sensitive.auditEntriesInFile ?? 0;
  const auditDetail =
    `Restored a backup${provenance ? ` (${provenance})` : ''}: ${entries.length} data entries restored. ` +
    (sensitive.pinKeysIgnored.length > 0
      ? `${sensitive.pinKeysIgnored.length} PIN entr${sensitive.pinKeysIgnored.length === 1 ? 'y' : 'ies'} ` +
        'in the file ignored; local PINs kept. '
      : 'Local PINs kept. ') +
    (sensitive.auditEntriesInFile !== null
      ? `File audit history (${auditEntriesIgnored} entries) ignored; local audit trail kept.`
      : 'Local audit trail kept.');
  const auditValue = auditTrailWithRestoreEntry(
    previousByKey.get(STORAGE_KEYS.auditTrail) ?? null,
    auditDetail,
    options.restoredBy ?? '',
  );

  try {
    // Partial (legacy temp-only) restore never clears other data.
    if (!partial) clearKaioKeys();
    for (const [key, value] of entries) localStorage.setItem(physicalStorageKey(key), value);
    if (!partial) {
      // Local PINs / staff mode / demo mode survive the restore untouched.
      for (const [key, value] of preserved) localStorage.setItem(physicalStorageKey(key), value);
    }
    localStorage.setItem(physicalStorageKey(STORAGE_KEYS.auditTrail), auditValue);
    // Stamp the current schema (covers backups made before it existed).
    localStorage.setItem(physicalStorageKey(STORAGE_KEYS.schemaVersion), String(KAIO_SCHEMA_VERSION));
    // Verify the write landed exactly before declaring success; any
    // mismatch rolls back to the pre-restore snapshot below.
    for (const [key, value] of entries) {
      if (localStorage.getItem(physicalStorageKey(key)) !== value) {
        throw new Error('Restore verification failed.');
      }
    }
    if (localStorage.getItem(physicalStorageKey(STORAGE_KEYS.auditTrail)) !== auditValue) {
      throw new Error('Restore verification failed.');
    }
  } catch (error) {
    reportStorageError(entries[0]?.[0] ?? STORAGE_KEYS.schemaVersion, error);
    try {
      clearKaioKeys();
      for (const [key, value] of previous) localStorage.setItem(physicalStorageKey(key), value);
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

  // M5: a PIN session opened before the restore must not carry identity
  // across it (local PINs are preserved, so it would otherwise stay
  // deterministically valid against the restored data). Sign out; the
  // next signed record needs a fresh PIN entry.
  clearPinSession();

  const notices: string[] = [
    'You have been signed out of PIN sign-off — enter a PIN again to sign records.',
  ];
  if (sensitive.pinKeysIgnored.length > 0) {
    notices.push(
      'PIN/credential data in the backup file was ignored — the PINs on this device are unchanged. ' +
        'Re-set PINs in Settings if this is a new device.',
    );
  }
  if (sensitive.auditEntriesInFile !== null) {
    notices.push("This device's audit trail was kept; the file's audit history was not imported.");
  }
  if (sensitive.staffModeInFile !== null) {
    notices.push('Staff mode on this device was left unchanged.');
  }
  if (sensitive.unknownKeysIgnored.length > 0) {
    notices.push(
      `${sensitive.unknownKeysIgnored.length} unrecognised entr` +
        `${sensitive.unknownKeysIgnored.length === 1 ? 'y was' : 'ies were'} ignored.`,
    );
  }

  return {
    restored: entries.length,
    ignored,
    pinKeysIgnored: sensitive.pinKeysIgnored,
    unknownKeysIgnored: sensitive.unknownKeysIgnored,
    auditEntriesIgnored,
    notices,
  };
}

/**
 * Collect Kaio data on this device for a backup file. PIN credentials and
 * device state (staff/demo mode) are never included; unknown keys are
 * left out. The audit trail is included as a record in the file —
 * including its chain checkpoint record and head entry hash, the anchor
 * a later chain rewrite cannot match — but a restore never imports it
 * over a device's local trail.
 */
export function gatherBackupData(): Record<string, unknown> {
  ensureSchemaVersion();
  const backup: Record<string, unknown> = {};
  for (const [key, raw] of snapshotKaioKeys()) {
    if (isPinCredentialKey(key) || DEVICE_STATE_KEYS.has(key)) continue;
    if (!KNOWN_BACKUP_KEYS.has(key)) continue;
    if (RAW_STRING_STORAGE_KEYS.has(key) || key === ASK_LANGUAGE_KEY) {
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
