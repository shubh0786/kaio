/**
 * Beta storage isolation (Phase 0, audit finding 3).
 *
 * Beta and live are served from the same origin, so they share one
 * localStorage/sessionStorage. Every Kaio key in a beta build is stored
 * under a `beta:` physical prefix (`beta:kaio-venue-title`,
 * `beta:cafe-recorder`, `beta:pin-throttle-v1:manager`, …) so beta can
 * never read or write a live café's records, PINs, audit trail, signing
 * key or theme. Live builds use the exact historical keys, unchanged —
 * no migration, no aliasing on the live side.
 *
 * The prefix deliberately does NOT start with `kaio-`/`cafe-`: live
 * backup/demo/reset sweeps match those prefixes, and a `kaio-beta-…`
 * physical key would be swept up as if it were live data. With `beta:`
 * the two namespaces are disjoint under every existing prefix rule, and
 * the namespace-aware sweeps below additionally filter explicitly.
 *
 * Logical vs physical keys: application code, backup files and demo
 * snapshots always carry logical keys (`kaio-venue-title`). The prefix
 * is applied only at the storage boundary — centrally in storage.ts
 * (load/save/loadStr/saveStr), explicitly at the remaining direct
 * localStorage call sites (backup, demo, staff mode, landing theme),
 * and via the beta-only Storage shim below for direct call sites in
 * modules owned by other tracks (PIN session/throttle in pinAuth.ts,
 * device signing key in payloadSign.ts), which must not be edited here.
 * A backup taken in beta therefore restores into beta (or, if the user
 * deliberately restores it in live, into live) with identical file
 * format; a backup file can never smuggle a `beta:`-prefixed key into
 * either namespace because file keys must match the logical shape.
 */

// Replaced at build time by vite.config.ts define (true only for beta
// builds). Declared here (not only in beta-env.d.ts) so the node test
// compile, which does not include beta-env.d.ts, still type-checks; the
// typeof guard below makes the reference safe where no define ran.
declare const __KAIO_BETA__: boolean;

export const BETA_STORAGE_PREFIX = 'beta:';

let betaOverrideForTests: boolean | null = null;

/** Test seam: force beta/live namespace regardless of build define. */
export function setBetaStorageForTests(beta: boolean | null): void {
  betaOverrideForTests = beta;
}

export function isBetaStorage(): boolean {
  if (betaOverrideForTests !== null) return betaOverrideForTests;
  return typeof __KAIO_BETA__ !== 'undefined' && __KAIO_BETA__ === true;
}

/**
 * Physical storage key for a logical Kaio key in this build.
 * Live: identity (historical keys exactly). Beta: `beta:` + logical.
 * Idempotent — an already-physical beta key is returned unchanged, so
 * the central path and the Storage shim can never double-prefix.
 */
export function physicalStorageKey(logicalKey: string): string {
  if (!isBetaStorage()) return logicalKey;
  return logicalKey.startsWith(BETA_STORAGE_PREFIX)
    ? logicalKey
    : BETA_STORAGE_PREFIX + logicalKey;
}

/** Logical key for a physical key found by enumerating storage. */
export function logicalStorageKey(physicalKey: string): string {
  return physicalKey.startsWith(BETA_STORAGE_PREFIX)
    ? physicalKey.slice(BETA_STORAGE_PREFIX.length)
    : physicalKey;
}

/** True when a physical key belongs to this build's namespace. */
export function isCurrentNamespaceKey(physicalKey: string): boolean {
  return isBetaStorage()
    ? physicalKey.startsWith(BETA_STORAGE_PREFIX)
    : !physicalKey.startsWith(BETA_STORAGE_PREFIX);
}

/** Logical Kaio keys are the `kaio-`/`cafe-` family (see storageKeys). */
export function isLogicalKaioKey(logicalKey: string): boolean {
  return logicalKey.startsWith('kaio-') || logicalKey.startsWith('cafe-');
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Enumerate this namespace's Kaio entries as [logicalKey, rawValue]
 * pairs. The other namespace's keys are invisible here, which is what
 * keeps beta backup/demo/reset from touching live data (and vice
 * versa). Reads go through the raw physical key, so this is correct
 * with or without the Storage shim installed.
 */
export function listCurrentKaioEntries(
  storage: StorageLike = localStorage,
): [string, string][] {
  const entries: [string, string][] = [];
  for (let i = 0; i < storage.length; i++) {
    const physical = storage.key(i);
    if (!physical || !isCurrentNamespaceKey(physical)) continue;
    const logical = logicalStorageKey(physical);
    if (!isLogicalKaioKey(logical)) continue;
    const value = storage.getItem(physical);
    if (value !== null) entries.push([logical, value]);
  }
  return entries;
}

/** Remove every Kaio key in this namespace only. */
export function clearCurrentKaioEntries(
  storage: StorageLike = localStorage,
): void {
  for (const [logical] of listCurrentKaioEntries(storage)) {
    storage.removeItem(physicalStorageKey(logical));
  }
}

/**
 * Keys the Storage shim namespaces when code touches storage directly
 * instead of going through storage.ts: the whole Kaio family plus the
 * two deliberate non-`kaio-` keys (PIN throttle, demo snapshot).
 */
function isShimmedKey(key: string): boolean {
  return (
    isLogicalKaioKey(key) ||
    key.startsWith('pin-throttle-') ||
    key === 'kaioDemoSnapshotV1'
  );
}

interface StoragePrototypeLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const shimmedPrototypes = new WeakSet<object>();
const shimOriginals = new WeakMap<object, StoragePrototypeLike>();

/**
 * Beta-only safety net: wrap Storage.prototype get/set/remove so direct
 * `localStorage`/`sessionStorage` call sites that bypass storage.ts —
 * PIN session + throttle (pinAuth.ts) and the device signing key
 * (payloadSign.ts), both owned by other tracks — are namespaced too.
 * One prototype covers both localStorage and sessionStorage.
 *
 * No-op in live builds (live storage behaviour is byte-for-byte the
 * browser's). Idempotent, and physicalStorageKey() is idempotent, so
 * keys already namespaced by storage.ts/backup/demo pass through
 * unchanged. Enumeration (length/key) is intentionally not wrapped:
 * sweeps use listCurrentKaioEntries(), which filters by namespace.
 *
 * Returns true when the shim is in place. `proto` is injectable for
 * tests (node has no Storage global).
 */
export function installBetaStorageShim(
  proto?: StoragePrototypeLike,
): boolean {
  if (!isBetaStorage()) return false;
  const target =
    proto ??
    (typeof Storage !== 'undefined'
      ? (Storage.prototype as StoragePrototypeLike)
      : undefined);
  if (!target) return false;
  if (shimmedPrototypes.has(target)) return true;
  const original: StoragePrototypeLike = {
    getItem: target.getItem,
    setItem: target.setItem,
    removeItem: target.removeItem,
  };
  try {
    target.getItem = function (this: unknown, key: string) {
      return original.getItem.call(
        this,
        isShimmedKey(key) ? physicalStorageKey(key) : key,
      );
    };
    target.setItem = function (this: unknown, key: string, value: string) {
      original.setItem.call(
        this,
        isShimmedKey(key) ? physicalStorageKey(key) : key,
        value,
      );
    };
    target.removeItem = function (this: unknown, key: string) {
      original.removeItem.call(
        this,
        isShimmedKey(key) ? physicalStorageKey(key) : key,
      );
    };
  } catch {
    // Storage prototype not writable in this browser: central and
    // explicit namespacing still isolate records; only the direct
    // PIN-session/throttle/signing-key call sites would fall back to
    // live keys. Surface nothing here — storage.ts is imported before
    // any UI exists to warn in.
    return false;
  }
  shimmedPrototypes.add(target);
  shimOriginals.set(target, original);
  return true;
}

/** Test seam: restore a prototype wrapped by installBetaStorageShim. */
export function uninstallBetaStorageShim(proto: StoragePrototypeLike): void {
  const original = shimOriginals.get(proto);
  if (!original) return;
  proto.getItem = original.getItem;
  proto.setItem = original.setItem;
  proto.removeItem = original.removeItem;
  shimmedPrototypes.delete(proto);
  shimOriginals.delete(proto);
}
