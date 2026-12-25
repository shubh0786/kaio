/**
 * Toast viewport — renders whatever is raised via `toast` from
 * src/lib/toast.ts. Mount it exactly once, as high in the tree as
 * possible (Root, alongside the route Suspense), so toasts raised from
 * full-screen overlays still show:
 *
 *   import { Toasts } from './components/Toasts';
 *   ...
 *   <>
 *     <Suspense fallback={<RouteLoader />}>…</Suspense>
 *     <Toasts />
 *   </>
 *
 * Placement: bottom-centre, clear of the bottom nav (56px items +
 * safe-area) on phones and 24px from the bottom on md+ where there is
 * no bottom bar. z-index 205 sits above sheets (50/51), full-screen
 * screens (100, their modals 110–130) and the proven-methods overlay
 * (200), but below the manager-PIN dialog (210) and the theme
 * transition (9998) — a toast never covers a security prompt.
 *
 * Accessibility: the message itself is the live region (role="status" /
 * aria-live="polite"; role="alert" / aria-live="assertive" for errors),
 * with the action/dismiss buttons outside it so they stay reachable
 * without being read as part of the announcement. Hovering or focusing
 * a toast pauses its auto-dismiss, so an Undo button can't vanish
 * while someone is reaching for it. Entrance animation is
 * motion-safe only.
 */
import { useSyncExternalStore, type FocusEvent } from 'react';
import { AlertOctagon, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react';
import { toastStore, type Toast, type ToastKind } from '../lib/toast';

const KIND_ICON: Record<ToastKind, LucideIcon> = {
  success: CheckCircle2,
  error: AlertOctagon,
  info: Info,
};

/** Icon + accent colour per kind, from the existing theme tokens. */
const KIND_COLOUR: Record<ToastKind, string> = {
  success: 'var(--kaio-success-text)',
  error: 'var(--kaio-danger-text)',
  info: 'var(--kaio-info-text)',
};

const EMPTY: readonly Toast[] = [];

function ToastCard({ toast }: { toast: Toast }) {
  const Icon = KIND_ICON[toast.kind];
  const colour = KIND_COLOUR[toast.kind];
  const isError = toast.kind === 'error';

  const resumeOnBlur = (e: FocusEvent<HTMLDivElement>) => {
    // Only resume when focus leaves the toast entirely, not when it
    // moves between the action and dismiss buttons.
    if (!e.currentTarget.contains(e.relatedTarget)) toastStore.resume(toast.id);
  };

  return (
    <div
      className="pointer-events-auto flex w-full items-center gap-2.5 rounded-[14px] border py-2 pl-3.5 pr-1.5 motion-safe:animate-[fadeIn_0.25s_ease-out_both]"
      style={{
        background: 'var(--bg-card)',
        borderColor: 'var(--border)',
        borderLeft: `3px solid ${colour}`,
        boxShadow: 'var(--kaio-shadow-lg)',
        color: 'var(--text)',
      }}
      onMouseEnter={() => toastStore.pause(toast.id)}
      onMouseLeave={() => toastStore.resume(toast.id)}
      onFocus={() => toastStore.pause(toast.id)}
      onBlur={resumeOnBlur}
    >
      <Icon size={20} aria-hidden style={{ color: colour, flexShrink: 0 }} />
      <p
        role={isError ? 'alert' : 'status'}
        aria-live={isError ? 'assertive' : 'polite'}
        aria-atomic="true"
        className="min-w-0 flex-1 text-sm font-medium leading-snug"
      >
        {toast.message}
      </p>
      {toast.action && (
        <button
          type="button"
          onClick={() => toastStore.runAction(toast.id)}
          className="min-h-[44px] shrink-0 rounded-lg px-3 text-sm font-bold"
          style={{ color: 'var(--kaio-primary-text)' }}
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => toastStore.dismiss(toast.id)}
        aria-label="Dismiss"
        className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg"
        style={{ color: 'var(--text-muted)' }}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

export function Toasts() {
  const toasts = useSyncExternalStore(
    toastStore.subscribe,
    toastStore.getToasts,
    () => EMPTY,
  );

  return (
    <div
      className="pointer-events-none fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] left-1/2 z-[205] flex w-[min(420px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2 md:bottom-6"
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}

export default Toasts;
