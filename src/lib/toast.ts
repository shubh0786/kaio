/**
 * Shared toast store — the one place transient feedback ("Saved",
 * "Couldn't save — try again", "Entry deleted · Undo") is raised from,
 * instead of each screen rolling its own local toast state.
 *
 * Framework-light: no React, no DOM. The viewport component
 * (src/components/Toasts.tsx) subscribes and renders; everything else
 * just calls the singleton helper:
 *
 *   import { toast } from '../lib/toast';
 *
 *   toast.success('Fridge checks saved');
 *   toast.error('Could not save. Check your connection and try again.');
 *   toast.info('Demo data loaded');
 *   toast.undo('Entry deleted', () => restoreEntry(entry));
 *   toast.success('Saved', { duration: 6000 });
 *   const id = toast.info('Uploading…', { duration: 0 }); // sticky
 *   toast.dismiss(id);
 *
 * Durations: 4s by default, 8s for undo toasts (time to reach the
 * button). `duration: 0` (or Infinity) makes a toast sticky — it stays
 * until dismissed, cleared, or pushed out by newer toasts. At most
 * `maxToasts` (3) show at once; the oldest is dropped first.
 *
 * Timers and the clock are injectable (`createToastStore({ schedule,
 * now })`) so the logic is testable in Node without real timers —
 * see tests/toast.test.ts.
 */

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
  /** Optional button (e.g. Undo). Fires at most once, then dismisses. */
  action?: ToastAction;
  /** Auto-dismiss delay in ms. 0 means sticky (never auto-dismisses). */
  duration: number;
  createdAt: number;
  /** Epoch ms when the toast auto-dismisses, or null when sticky/paused. */
  expiresAt: number | null;
}

export interface ToastOptions {
  /** Auto-dismiss delay in ms. 0/Infinity = sticky. Defaults per kind. */
  duration?: number;
  action?: ToastAction;
}

/** Schedule `fn` after `ms`; return a function that cancels it. */
export type ToastScheduler = (fn: () => void, ms: number) => () => void;

export interface ToastStoreOptions {
  /** Max toasts visible at once; oldest dropped beyond this. Default 3. */
  maxToasts?: number;
  /** Default auto-dismiss delay in ms. Default 4000. */
  defaultDuration?: number;
  /** Injectable timer (tests). Defaults to setTimeout/clearTimeout. */
  schedule?: ToastScheduler;
  /** Injectable clock (tests). Defaults to Date.now. */
  now?: () => number;
}

export interface ToastStore {
  /** Raise a toast; returns its id (for dismiss/pause). */
  push: (kind: ToastKind, message: string, options?: ToastOptions) => string;
  success: (message: string, options?: ToastOptions) => string;
  error: (message: string, options?: ToastOptions) => string;
  info: (message: string, options?: ToastOptions) => string;
  /** Success toast with an Undo button; 8s to act unless overridden. */
  undo: (message: string, onUndo: () => void, options?: ToastOptions) => string;
  /** Remove one toast. Unknown ids are a no-op. */
  dismiss: (id: string) => void;
  /** Remove every toast. */
  clear: () => void;
  /**
   * Fire a toast's action (once) and dismiss it. Returns false when the
   * toast is gone or has no action. The toast is dismissed before the
   * callback runs, so a throwing callback can't leave it on screen.
   */
  runAction: (id: string) => boolean;
  /** Hold auto-dismiss (hover/focus). No-op for sticky/unknown toasts. */
  pause: (id: string) => void;
  /** Resume a paused toast with its remaining time. */
  resume: (id: string) => void;
  /**
   * Current toasts, oldest first. The array identity only changes when
   * the contents do, so it is safe as a useSyncExternalStore snapshot.
   */
  getToasts: () => readonly Toast[];
  /** Subscribe to changes; returns an unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
}

export const TOAST_DEFAULT_DURATION = 4000;
export const TOAST_UNDO_DURATION = 8000;
export const TOAST_MAX_STACK = 3;

const defaultSchedule: ToastScheduler = (fn, ms) => {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
};

/** Normalise a caller-supplied duration: 0 = sticky, junk = default. */
function resolveDuration(duration: number | undefined, fallback: number): number {
  if (duration === undefined || Number.isNaN(duration)) return fallback;
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return duration;
}

let storeSeq = 0;

export function createToastStore(options: ToastStoreOptions = {}): ToastStore {
  const maxToasts = Math.max(1, Math.floor(options.maxToasts ?? TOAST_MAX_STACK) || 1);
  const defaultDuration = resolveDuration(options.defaultDuration, TOAST_DEFAULT_DURATION);
  const schedule = options.schedule ?? defaultSchedule;
  const now = options.now ?? Date.now;
  const seq = ++storeSeq;

  let toasts: readonly Toast[] = [];
  let counter = 0;
  const listeners = new Set<() => void>();
  /** id -> cancel function for its pending auto-dismiss timer. */
  const timers = new Map<string, () => void>();
  /** id -> ms left, while paused. */
  const pausedRemaining = new Map<string, number>();

  function notify(): void {
    // Every listener hears about the change even if one throws; the
    // first error is rethrown afterwards so bugs stay visible.
    let firstError: unknown;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        firstError ??= err;
      }
    }
    if (firstError !== undefined) throw firstError;
  }

  function cancelTimer(id: string): void {
    timers.get(id)?.();
    timers.delete(id);
    pausedRemaining.delete(id);
  }

  function armTimer(toast: Toast, ms: number): void {
    timers.set(
      toast.id,
      schedule(() => dismiss(toast.id), ms),
    );
  }

  function replace(next: readonly Toast[]): void {
    toasts = next;
    notify();
  }

  function push(kind: ToastKind, message: string, opts: ToastOptions = {}): string {
    const duration = resolveDuration(opts.duration, defaultDuration);
    const createdAt = now();
    const toast: Toast = {
      id: `toast-${seq}-${++counter}`,
      kind,
      message,
      action: opts.action,
      duration,
      createdAt,
      expiresAt: duration > 0 ? createdAt + duration : null,
    };

    let next = [...toasts, toast];
    // Cap the stack: drop oldest first, cancelling their timers so a
    // dropped toast can never fire a late dismiss.
    while (next.length > maxToasts) {
      cancelTimer(next[0].id);
      next = next.slice(1);
    }
    if (duration > 0) armTimer(toast, duration);
    replace(next);
    return toast.id;
  }

  function dismiss(id: string): void {
    if (!toasts.some((t) => t.id === id)) return;
    cancelTimer(id);
    replace(toasts.filter((t) => t.id !== id));
  }

  function clear(): void {
    if (toasts.length === 0) return;
    for (const t of toasts) cancelTimer(t.id);
    replace([]);
  }

  function runAction(id: string): boolean {
    const toast = toasts.find((t) => t.id === id);
    if (!toast?.action) return false;
    dismiss(id);
    toast.action.onAction();
    return true;
  }

  function pause(id: string): void {
    const toast = toasts.find((t) => t.id === id);
    if (!toast || toast.expiresAt === null || pausedRemaining.has(id)) return;
    pausedRemaining.set(id, Math.max(0, toast.expiresAt - now()));
    timers.get(id)?.();
    timers.delete(id);
    replace(toasts.map((t) => (t.id === id ? { ...t, expiresAt: null } : t)));
  }

  function resume(id: string): void {
    const remaining = pausedRemaining.get(id);
    const toast = toasts.find((t) => t.id === id);
    if (remaining === undefined || !toast) return;
    pausedRemaining.delete(id);
    const resumed = { ...toast, expiresAt: now() + remaining };
    armTimer(resumed, remaining);
    replace(toasts.map((t) => (t.id === id ? resumed : t)));
  }

  return {
    push,
    success: (message, opts) => push('success', message, opts),
    error: (message, opts) => push('error', message, opts),
    info: (message, opts) => push('info', message, opts),
    undo: (message, onUndo, opts = {}) =>
      push('success', message, {
        duration: TOAST_UNDO_DURATION,
        ...opts,
        action: opts.action ?? { label: 'Undo', onAction: onUndo },
      }),
    dismiss,
    clear,
    runAction,
    pause,
    resume,
    getToasts: () => toasts,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The app-wide store the Toasts viewport renders. */
export const toastStore = createToastStore();

/**
 * Raise toasts from anywhere — components, lib code, event handlers.
 * Mount <Toasts /> once (see src/components/Toasts.tsx) to render them.
 */
export const toast = {
  success: toastStore.success,
  error: toastStore.error,
  info: toastStore.info,
  undo: toastStore.undo,
  push: toastStore.push,
  dismiss: toastStore.dismiss,
  clear: toastStore.clear,
};
