/**
 * Device-storage meter + persistence helpers (pure / injectable,
 * unit-testable). Kaio's records are the sole copy on this device, so
 * Settings surfaces how full storage is and whether the browser has
 * agreed not to evict it under pressure (navigator.storage.persist).
 *
 * Two different limits matter and the summary takes the worse of them:
 * - Origin quota from navigator.storage.estimate() — often gigabytes,
 *   so its percentage alone can look reassuring while records are
 *   actually about to hit the much smaller localStorage cap.
 * - localStorage itself — roughly 5 MB per origin in most browsers
 *   (it varies; this is a planning budget, not a guarantee).
 */

export type StorageLevel = 'unknown' | 'ok' | 'warning' | 'critical';

export const STORAGE_WARNING_PERCENT = 75;
export const STORAGE_CRITICAL_PERCENT = 90;

/** Typical per-origin localStorage cap; browsers vary around this. */
export const LOCAL_STORAGE_BUDGET_BYTES = 5 * 1024 * 1024;

export interface StorageSummary {
  /** Origin usage from estimate(), or null when unreported. */
  usageBytes: number | null;
  /** Origin quota from estimate(), or null when unreported. */
  quotaBytes: number | null;
  /** usage/quota as a percentage (0-100, 1 decimal), or null. */
  percent: number | null;
  /** Bytes held in localStorage (UTF-16 estimate), or null. */
  localBytes: number | null;
  /** localBytes against the typical localStorage budget, or null. */
  localPercent: number | null;
  level: StorageLevel;
  /** True when staff should be prompted to download a backup now. */
  needsBackupPrompt: boolean;
  /** persist() state: true/false, or null when unsupported/unknown. */
  persisted: boolean | null;
}

function saneBytes(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function percentOf(used: number | null, total: number | null): number | null {
  if (used === null || total === null || total <= 0) return null;
  return Math.min(100, Math.round((used / total) * 1000) / 10);
}

export function summariseStorage(input: {
  usage?: number | null;
  quota?: number | null;
  localBytes?: number | null;
  persisted?: boolean | null;
}): StorageSummary {
  const usageBytes = saneBytes(input.usage);
  const quotaBytes = saneBytes(input.quota);
  const localBytes = saneBytes(input.localBytes);
  const percent = percentOf(usageBytes, quotaBytes);
  const localPercent = percentOf(localBytes, LOCAL_STORAGE_BUDGET_BYTES);

  const worst = Math.max(percent ?? -1, localPercent ?? -1);
  const level: StorageLevel =
    worst < 0
      ? 'unknown'
      : worst >= STORAGE_CRITICAL_PERCENT
        ? 'critical'
        : worst >= STORAGE_WARNING_PERCENT
          ? 'warning'
          : 'ok';

  return {
    usageBytes,
    quotaBytes,
    percent,
    localBytes,
    localPercent,
    level,
    needsBackupPrompt: level === 'warning' || level === 'critical',
    persisted: input.persisted ?? null,
  };
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  const value = saneBytes(bytes);
  if (value === null) return '—';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'] as const;
  let scaled = value / 1024;
  let unit: (typeof units)[number] = units[0];
  for (let i = 1; i < units.length && scaled >= 1024; i += 1) {
    scaled /= 1024;
    unit = units[i];
  }
  const rounded = Math.round(scaled * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${unit}`;
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

/**
 * Approximate localStorage footprint. Browsers store strings as
 * UTF-16, so each character counts as 2 bytes (key + value).
 * Returns null when storage is unavailable or throws (private mode,
 * blocked cookies, etc.) — never throws.
 */
export function localStorageUsageBytes(
  storage?: StorageLike | null,
): number | null {
  let store: StorageLike | null | undefined = storage;
  if (store === undefined) {
    try {
      store = globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  }
  if (!store) return null;
  try {
    let bytes = 0;
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key === null) continue;
      const value = store.getItem(key) ?? '';
      bytes += (key.length + value.length) * 2;
    }
    return bytes;
  } catch {
    return null;
  }
}

export interface StorageManagerLike {
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

function defaultManager(): StorageManagerLike | null {
  try {
    return globalThis.navigator?.storage ?? null;
  } catch {
    return null;
  }
}

/** estimate() wrapper: nulls when unsupported or it throws. */
export async function getStorageEstimate(
  manager: StorageManagerLike | null = defaultManager(),
): Promise<{ usage: number | null; quota: number | null }> {
  if (!manager?.estimate) return { usage: null, quota: null };
  try {
    const estimate = await manager.estimate();
    return {
      usage: saneBytes(estimate?.usage),
      quota: saneBytes(estimate?.quota),
    };
  } catch {
    return { usage: null, quota: null };
  }
}

/** persisted() wrapper: null when unsupported or it throws. */
export async function getPersistedState(
  manager: StorageManagerLike | null = defaultManager(),
): Promise<boolean | null> {
  if (!manager?.persisted) return null;
  try {
    return await manager.persisted();
  } catch {
    return null;
  }
}

export interface PersistRequestResult {
  /** Whether this browser offers navigator.storage.persist at all. */
  supported: boolean;
  /** Final persisted state, or null when unknown. */
  persisted: boolean | null;
  /** True only when this call asked and the browser granted it. */
  granted: boolean;
}

/**
 * Ask the browser to protect this origin's storage from automatic
 * eviction. Already-persisted storage is left alone (no repeat
 * prompt); every failure resolves instead of throwing, so callers
 * can fire-and-forget it on app start.
 */
export async function requestPersistentStorage(
  manager: StorageManagerLike | null = defaultManager(),
): Promise<PersistRequestResult> {
  if (!manager?.persist) {
    return { supported: false, persisted: null, granted: false };
  }
  const already = await getPersistedState(manager);
  if (already === true) {
    return { supported: true, persisted: true, granted: false };
  }
  try {
    const granted = await manager.persist();
    return { supported: true, persisted: granted, granted };
  } catch {
    return { supported: true, persisted: already, granted: false };
  }
}
