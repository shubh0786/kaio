export const SCHEMA_VERSION = 2;
export const SCHEMA_KEY = 'kaio-schema-version';
export const STORAGE_ERROR_EVENT = 'kaio-storage-error';

export function ensureSchemaVersion(): void {
  try {
    if (!localStorage.getItem(SCHEMA_KEY)) {
      localStorage.setItem(SCHEMA_KEY, String(SCHEMA_VERSION));
    }
  } catch { /* storage unavailable */ }
}

function reportStorageError(err: unknown): void {
  try {
    window.dispatchEvent(new CustomEvent(STORAGE_ERROR_EVENT, {
      detail: err instanceof Error ? err.message : 'Storage full or unavailable',
    }));
  } catch { /* ignore */ }
}

export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    reportStorageError(err);
    return false;
  }
}

export function load<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : fallback;
  } catch { return fallback; }
}

export function save(key: string, data: unknown): boolean {
  return safeSetItem(key, JSON.stringify(data));
}

export function loadStr(key: string, fallback = ''): string {
  return localStorage.getItem(key) || fallback;
}

export function saveStr(key: string, val: string): boolean {
  return safeSetItem(key, val);
}
