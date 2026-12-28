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

export function load<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(physicalStorageKey(key));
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
    if (Array.isArray(fallback)) return (Array.isArray(parsed) ? parsed : fallback) as T;
    if (fallback !== null && typeof fallback === 'object') {
      const ok = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
      return (ok ? parsed : fallback) as T;
    }
    if (typeof fallback === 'number' || typeof fallback === 'boolean') {
      return (typeof parsed === typeof fallback ? parsed : fallback) as T;
    }
    return parsed as T;
  } catch { return fallback; }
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
