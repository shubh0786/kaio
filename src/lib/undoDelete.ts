/**
 * Undoable delete core.
 *
 * A delete happens immediately (state + storage are updated straight away,
 * exactly as the old confirm-then-delete handlers did), a snapshot is kept
 * in memory, and the user gets ~8 seconds to undo via a toast action.
 * Undo restores the exact record; expiry finalises the delete (the record
 * is already gone — expiry only drops the snapshot and fires `onExpire`).
 *
 * This module deliberately does NOT import the toast module. The caller
 * injects a `notify` function, or registers one app-wide default with
 * `setDefaultUndoNotifier`. `toastNotifier(toast.info)` adapts the toast
 * API (`toast.info(message, { duration, action: { label, onAction } })`)
 * to the notifier shape, so wiring a screen is:
 *
 *   import { toast } from '../lib/toast';
 *   import { deleteListItemWithUndo, toastNotifier } from '../lib/undoDelete';
 *
 *   const deleteItem = (item: MenuItem) => {
 *     deleteListItemWithUndo({
 *       label: item.name,
 *       id: item.id,
 *       getItems: () => itemsRef.current, // latest list, not a stale closure
 *       persist: (next) => { setItems(next); save(MENU_KEY, next); },
 *       notify: toastNotifier(toast.info),
 *       onDelete: (removed) => appendAudit(signOff, 'menu', removed.id, 'delete', `Deleted ${removed.name}`),
 *       onUndo: (removed) => appendAudit(signOff, 'menu', removed.id, 'create', `Restored ${removed.name} (undo delete)`),
 *     });
 *   };
 *
 * Or register the notifier once at app start and omit `notify` per call:
 *
 *   setDefaultUndoNotifier(toastNotifier(toast.info));
 *
 * Multiple pending undos: each delete is independent — its own snapshot,
 * timer and toast. Deleting a second record while the first undo window
 * is open does not cancel or finalise the first; both can be undone, in
 * either order (list restore is anchored to the deleted record's original
 * neighbours, so interleaved deletes come back in the right order).
 *
 * Audit: `onDelete` fires immediately after the record is removed (the
 * deletion really has happened, so it belongs in the audit trail even if
 * later undone), `onUndo` fires after a successful restore, and
 * `onExpire` fires when the window closes without an undo. The audit
 * trail therefore shows delete → restore as two entries, never a silent
 * rewrite. Screens that already audit deletes keep their existing
 * `appendAudit(..., 'delete', ...)` call inside `onDelete`.
 *
 * Before a truly destructive operation (full reset, backup restore, demo
 * enter/exit, clear-today), call `expireAllPendingDeletes()` so a stale
 * undo cannot resurrect a record into the new data set.
 */

/** How long the undo affordance stays available by default. */
export const UNDO_WINDOW_MS = 8000;

export type PendingDeleteState = 'pending' | 'undone' | 'expired';

/** What the notifier is asked to show. `undo` is safe to call more than once. */
export interface UndoNotice {
  /** e.g. "Fridge 1 deleted" */
  message: string;
  /** Short name of the deleted record, e.g. "Fridge 1". */
  label: string;
  /** How long the undo affordance should stay visible. */
  durationMs: number;
  /** Restore the record. Returns true only if this call restored it. */
  undo: () => boolean;
}

export type UndoNotifier = (notice: UndoNotice) => void;

/** Timer injection point so tests can drive expiry deterministically. */
export interface UndoTimers {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

const defaultTimers: UndoTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface PendingDelete {
  readonly id: string;
  readonly label: string;
  readonly state: PendingDeleteState;
  /** Restore the record. False if already undone/expired. */
  undo: () => boolean;
  /** Finalise now (as if the window elapsed). False if already settled. */
  expire: () => boolean;
}

export interface DeleteWithUndoOptions {
  /** Short name of the record, used in the default message. */
  label: string;
  /** Toast message. Defaults to `${label} deleted`. */
  message?: string;
  /** Remove the record from state + storage. Called immediately, once. */
  remove: () => void;
  /** Put the exact record back. Called at most once, only on undo. */
  restore: () => void;
  /** Show the undo affordance. Defaults to the registered default notifier. */
  notify?: UndoNotifier;
  /** Undo window length. Defaults to UNDO_WINDOW_MS. */
  durationMs?: number;
  /** Audit hook: fired right after `remove()` succeeds. */
  onDelete?: () => void;
  /** Audit hook: fired right after `restore()` succeeds. */
  onUndo?: () => void;
  /** Audit hook: fired when the window closes without an undo. */
  onExpire?: () => void;
  timers?: UndoTimers;
}

let defaultNotifier: UndoNotifier | null = null;

/**
 * Register (or clear, with null) the notifier used when a delete does not
 * pass its own `notify`. Call once at app start, e.g.
 * `setDefaultUndoNotifier(toastNotifier(toast.info))`.
 */
export function setDefaultUndoNotifier(notifier: UndoNotifier | null): void {
  defaultNotifier = notifier;
}

/** The toast API shape this adapter targets (see src/lib/toast.ts). */
export interface ToastLike {
  (
    message: string,
    options: {
      duration: number;
      action: { label: string; onAction: () => void };
    },
  ): void;
}

/**
 * Adapt `toast.info(message, { duration, action })` to a notifier:
 * `notify: toastNotifier(toast.info)`. (Equivalently, inline:
 * `notify: (n) => toast.undo(n.message, n.undo, { duration: n.durationMs })`.)
 */
export function toastNotifier(showToast: ToastLike): UndoNotifier {
  return (notice) => {
    showToast(notice.message, {
      duration: notice.durationMs,
      action: { label: 'Undo', onAction: () => { notice.undo(); } },
    });
  };
}

/** All currently-pending deletes, oldest first. */
const pending = new Map<string, PendingDelete>();

export function listPendingDeletes(): PendingDelete[] {
  return [...pending.values()];
}

/**
 * Finalise every pending delete now (firing each `onExpire`). Call before
 * full reset / backup restore / demo switch / clear-today so no stale
 * undo can write a record back into replaced data. Returns how many were
 * finalised.
 */
export function expireAllPendingDeletes(): number {
  const all = listPendingDeletes();
  let expired = 0;
  for (const entry of all) {
    if (entry.expire()) expired += 1;
  }
  return expired;
}

let sequence = 0;

/**
 * Delete immediately with an undo window. Use this directly for non-list
 * records (a removed evidence attachment, a nested attempt, a cascade
 * across two lists — snapshot everything `restore` needs before calling).
 * For the common "one record in one stored list" case, prefer
 * `deleteListItemWithUndo`, which handles snapshot/position for you.
 *
 * If `remove()` throws, nothing is scheduled or notified and the error
 * propagates. If `restore()` throws on undo, the delete stays pending
 * (the window keeps running) and the error propagates, so the user can
 * retry. A throwing notifier never breaks the delete — the record is
 * already gone and the returned handle can still undo programmatically.
 */
export function deleteWithUndo(options: DeleteWithUndoOptions): PendingDelete {
  const durationMs = Math.max(0, options.durationMs ?? UNDO_WINDOW_MS);
  const timers = options.timers ?? defaultTimers;

  options.remove();

  sequence += 1;
  const id = `undo-delete-${sequence}`;
  let state: PendingDeleteState = 'pending';
  let timer: unknown = null;

  const settle = (next: Exclude<PendingDeleteState, 'pending'>) => {
    state = next;
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
    pending.delete(id);
  };

  const entry: PendingDelete = {
    id,
    label: options.label,
    get state() {
      return state;
    },
    undo: () => {
      if (state !== 'pending') return false;
      options.restore(); // throws → stays pending, window keeps running
      settle('undone');
      options.onUndo?.();
      return true;
    },
    expire: () => {
      if (state !== 'pending') return false;
      settle('expired');
      options.onExpire?.();
      return true;
    },
  };

  pending.set(id, entry);
  timer = timers.setTimeout(() => { entry.expire(); }, durationMs);

  try {
    options.onDelete?.();
  } finally {
    const notify = options.notify ?? defaultNotifier;
    if (notify) {
      try {
        notify({
          message: options.message ?? `${options.label} deleted`,
          label: options.label,
          durationMs,
          undo: entry.undo,
        });
      } catch {
        // A broken toast must not break the delete; the handle still works.
      }
    }
  }

  return entry;
}

export interface DeleteListItemOptions<T extends { id: string }> {
  label: string;
  message?: string;
  /** Id of the record to delete. */
  id: string;
  /**
   * The current list. Must return the latest list (a ref or a fresh load),
   * not a render-time closure, so a second delete/undo in the same window
   * composes correctly.
   */
  getItems: () => T[];
  /** Persist the next list: set state and save to storage. */
  persist: (next: T[]) => void;
  notify?: UndoNotifier;
  durationMs?: number;
  /** Audit hooks, handed the exact removed record and its original index. */
  onDelete?: (removed: T, index: number) => void;
  onUndo?: (removed: T, index: number) => void;
  onExpire?: (removed: T, index: number) => void;
  timers?: UndoTimers;
}

/**
 * Delete one record from a stored list, with undo. The record is
 * snapshotted (deep-cloned) before removal and restored exactly — same
 * fields, same id — at its original position, anchored to its original
 * neighbours so interleaved deletes/undos keep the right order even when
 * the list changed during the window. If the id is already back in the
 * list at undo time, restore is a no-op (never duplicates).
 *
 * Returns null (and does nothing: no notify, no audit) if the id is not
 * in the list.
 */
export function deleteListItemWithUndo<T extends { id: string }>(
  options: DeleteListItemOptions<T>,
): PendingDelete | null {
  const items = options.getItems();
  const index = items.findIndex((item) => item.id === options.id);
  if (index === -1) return null;

  const removed = cloneRecord(items[index]);
  const prevId = index > 0 ? items[index - 1].id : null;
  const nextId = index < items.length - 1 ? items[index + 1].id : null;

  return deleteWithUndo({
    label: options.label,
    message: options.message,
    notify: options.notify,
    durationMs: options.durationMs,
    timers: options.timers,
    remove: () => {
      options.persist(options.getItems().filter((item) => item.id !== options.id));
    },
    restore: () => {
      const current = options.getItems();
      if (current.some((item) => item.id === removed.id)) return;
      const nextIndex = nextId === null ? -1 : current.findIndex((item) => item.id === nextId);
      const prevIndex = prevId === null ? -1 : current.findIndex((item) => item.id === prevId);
      let insertAt: number;
      if (nextIndex !== -1) insertAt = nextIndex;
      else if (prevIndex !== -1) insertAt = prevIndex + 1;
      else insertAt = Math.min(index, current.length);
      const next = [...current];
      next.splice(insertAt, 0, cloneRecord(removed));
      options.persist(next);
    },
    onDelete: () => options.onDelete?.(removed, index),
    onUndo: () => options.onUndo?.(removed, index),
    onExpire: () => options.onExpire?.(removed, index),
  });
}

/** Records are JSON-shaped (they live in localStorage), so this is exact. */
function cloneRecord<T>(record: T): T {
  if (typeof structuredClone === 'function') return structuredClone(record);
  return JSON.parse(JSON.stringify(record)) as T;
}
