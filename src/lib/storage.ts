import { STORAGE_KEYS } from './storageKeys';
import { installBetaStorageShim, physicalStorageKey } from './storageNamespace';

// Beta builds namespace every key under `beta:` (see storageNamespace.ts)
// so beta can never read/write live café data on the shared origin. The
// shim covers direct localStorage/sessionStorage call sites in modules
// owned by other tracks (PIN session/throttle, device signing key);
// everything through load/save below is namespaced explicitly. No-op in
// live builds, where keys stay exactly as they have always been.
installBetaStorageShim();

/**
 * Version of the on-device data schema, stamped under
 * `kaio-schema-version` so future migrations (and backup files) can tell
 * what shape the stored data is in. Bump when a stored shape changes in a
 * way older code could not read.
 */
export const KAIO_SCHEMA_VERSION = 1;

/**
 * Fired on `window` whenever a save fails (detail: StorageErrorDetail) and
 * again with `detail: null` when a later save succeeds, so the app shell can
 * show/clear a warning banner. All writes go through save/saveStr below, so
 * quota and other storage failures surface in one place instead of throwing
 * (or being swallowed) at each call site.
 */
export const STORAGE_ERROR_EVENT = 'kaio-storage-error';

export interface StorageErrorDetail {
  key: string;
  quota: boolean;
  message: string;
}

let lastStorageError: StorageErrorDetail | null = null;

export function getLastStorageError(): StorageErrorDetail | null {
  return lastStorageError;
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === 'string' && /quota/i.test(e.message))
  );
}

/** Record + broadcast a storage failure. Returns the detail shown to the user. */
export function reportStorageError(key: string, error: unknown): StorageErrorDetail {
  const quota = isQuotaError(error);
  const detail: StorageErrorDetail = {
    key,
    quota,
    message: quota
      ? 'This device’s storage is full, so your latest change could not be saved. Download a backup of your saved records, then free up space and try again.'
      : /unreadable/i.test(error instanceof Error ? error.message : '')
        ? 'Some saved data could not be read. Kaio preserved the original on this device for recovery and did not overwrite it. Download a backup before making changes.'
        : 'Your latest change could not be saved on this device. Download a backup of your saved records, then try again.',
  };
  lastStorageError = detail;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<StorageErrorDetail | null>(STORAGE_ERROR_EVENT, { detail }));
  }
  return detail;
}

function clearStorageError() {
  if (!lastStorageError) return;
  lastStorageError = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<StorageErrorDetail | null>(STORAGE_ERROR_EVENT, { detail: null }));
  }
}

/** Single write path for every Kaio key. Never throws; false means not saved. */
function writeRaw(key: string, value: string): boolean {
  try {
    localStorage.setItem(physicalStorageKey(key), value);
    clearStorageError();
    return true;
  } catch (error) {
    reportStorageError(key, error);
    return false;
  }
}

/**
 * Stamp `kaio-schema-version` if it is missing or older than the current
 * schema. A newer stamp is left alone (data written by a newer Kaio).
 * Returns false if the stamp could not be written (warning already raised).
 */
export function ensureSchemaVersion(): boolean {
  let current: string | null = null;
  try {
    current = localStorage.getItem(physicalStorageKey(STORAGE_KEYS.schemaVersion));
  } catch (error) {
    reportStorageError(STORAGE_KEYS.schemaVersion, error);
    return false;
  }
  const parsed = current === null ? NaN : Number(current);
  if (Number.isInteger(parsed) && parsed >= KAIO_SCHEMA_VERSION) return true;
  return writeRaw(STORAGE_KEYS.schemaVersion, String(KAIO_SCHEMA_VERSION));
}

export const UNREADABLE_RECOVERY_SUFFIX = ':unreadable-recovery';

/**
 * Preserve a value Kaio could not interpret before any later save can
 * replace it (K12). The first unreadable value wins; repeated loads do
 * not churn recovery copies. Recovery keys are deliberately not backup
 * keys, so a crafted backup cannot plant/overwrite them.
 */
export function preserveUnreadableValue(key: string, raw: string): boolean {
  if (!raw || key.endsWith(UNREADABLE_RECOVERY_SUFFIX)) return false;
  try {
    const recoveryKey = physicalStorageKey(`${key}${UNREADABLE_RECOVERY_SUFFIX}`);
    if (localStorage.getItem(recoveryKey) === raw) return true;
    if (localStorage.getItem(recoveryKey)) return true;
    localStorage.setItem(recoveryKey, raw);
    reportStorageError(key, new Error('unreadable stored data preserved for recovery'));
    return true;
  } catch (error) {
    reportStorageError(key, error);
    return false;
  }
}

export function load<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    const s = localStorage.getItem(physicalStorageKey(key));
    raw = s;
    if (!s) return fallback;
    if (typeof fallback === 'string') {
      // Plain-string keys (e.g. business name) are stored raw, not JSON.
      // Accept both so a raw value is never lost to a JSON parse failure.
      try {
        const parsed: unknown = JSON.parse(s);
        return (typeof parsed === 'string' ? parsed : s) as T;
      } catch {
        return s as T;
      }
    }
    const parsed: unknown = JSON.parse(s);
    // Shape-check against the fallback (M15): a corrupt/crafted value of
    // the wrong shape (e.g. an object where a record list belongs) must
    // not reach screens that call .filter/.map on it. A null fallback
    // means "any shape" and is returned as-is.
    if (Array.isArray(fallback)) { if (!Array.isArray(parsed)) preserveUnreadableValue(key, s); return (Array.isArray(parsed) ? parsed : fallback) as T; }
    if (fallback !== null && typeof fallback === 'object') {
      const ok = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
      if (!ok) preserveUnreadableValue(key, s);
      return (ok ? parsed : fallback) as T;
    }
    if (typeof fallback === 'number' || typeof fallback === 'boolean') {
      if (typeof parsed !== typeof fallback) preserveUnreadableValue(key, s); return (typeof parsed === typeof fallback ? parsed : fallback) as T;
    }
    return parsed as T;
  } catch {
    if (raw && typeof fallback !== 'string') preserveUnreadableValue(key, raw);
    return fallback;
  }
}

/** Save JSON data. Returns false (and raises the storage warning) on failure. */
export function save(key: string, data: unknown): boolean {
  let serialized: string;
  try {
    serialized = JSON.stringify(data) ?? 'null';
  } catch (error) {
    reportStorageError(key, error);
    return false;
  }
  return writeRaw(key, serialized);
}

export function loadStr(key: string, fallback = ''): string {
  try {
    const raw = localStorage.getItem(physicalStorageKey(key));
    if (!raw) return fallback;
    // Tolerate a JSON-quoted string left by an older save/restore path.
    if (raw.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === 'string') return parsed;
      } catch { /* fall through to the raw value */ }
    }
    return raw;
  } catch {
    return fallback;
  }
}

/** Save a plain string. Returns false (and raises the storage warning) on failure. */
export function saveStr(key: string, val: string): boolean {
  return writeRaw(key, val);
}

/** Demo mode gates all seed/sample data. Off in production. */
export function isDemoMode(): boolean {
  return loadStr(STORAGE_KEYS.demoMode) === '1';
}

export function setDemoMode(on: boolean) {
  saveStr(STORAGE_KEYS.demoMode, on ? '1' : '0');
}

/* ---- setup re-run merge (K06): preserve existing IDs ---- */

export interface ExistingStaff { id: string; name: string; [k: string]: unknown }

/**
 * Merge wizard answers into existing staff WITHOUT changing identities:
 * existing people keep their id and every other field (PINs, training and
 * assignments reference the id); a renamed row keeps its id; genuinely
 * new names are appended with ids that cannot collide with existing ones;
 * nobody is deleted by re-running setup.
 */
export interface StaffDraft { id: string | null; name: string }

export function mergeSetupStaff(
  existing: ExistingStaff[], drafts: (string | StaffDraft)[],
): ExistingStaff[] {
  const clean: StaffDraft[] = drafts
    .map((d) => (typeof d === 'string' ? { id: null, name: d.trim() } : { id: d.id, name: d.name.trim() }))
    .filter((d) => d.name);
  const renameById = new Map(clean.filter((d) => d.id).map((d) => [d.id as string, d.name]));
  const merged = existing.map((person) => {
    const renamed = renameById.get(person.id);
    return renamed && renamed !== person.name ? { ...person, name: renamed } : person;
  });
  const used = new Set(merged.map((person) => person.id));
  for (const { id: draftId, name } of clean.filter((d) => !d.id || !used.has(d.id))) {
    if (merged.some((person) => person.name === name)) continue;
    let n = merged.length;
    let id = draftId && !used.has(draftId) ? draftId : `s-${n}`;
    while (used.has(id)) { n += 1; id = `s-${n}`; }
    used.add(id);
    merged.push({ id, name, position: '', startDate: '', email: '', phone: '' });
  }
  return merged;
}

/**
 * Merge wizard equipment counts into existing units, preserving every
 * existing unit's id/name/range (temperature history references the id).
 * Asking for more equipment appends fresh units with unique ids; asking
 * for fewer never deletes a unit or its history.
 */
export interface SetupUnit { id: string; name: string; minTemp: number; maxTemp: number }

export function mergeSetupUnits<T extends SetupUnit>(existing: T[], generated: SetupUnit[]): (T | SetupUnit)[] {
  if (!existing.length) return generated;
  const wanted = generated.length;
  if (wanted <= existing.length) return existing;
  const merged: (T | SetupUnit)[] = [...existing];
  const used = new Set(merged.map((u) => u.id));
  let fridgeCount = merged.filter((u) => u.maxTemp > 0).length;
  while (merged.length < wanted) {
    fridgeCount += 1;
    let id = `f-${fridgeCount}`;
    while (used.has(id)) { fridgeCount += 1; id = `f-${fridgeCount}`; }
    used.add(id);
    merged.push({ id, name: `Fridge ${fridgeCount}`, minTemp: 0, maxTemp: 5 });
  }
  return merged;
}

