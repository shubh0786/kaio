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
 *
 * Beta only (BETA_TRANSITIONS, never in live builds, and off under
 * prefers-reduced-motion): with multiple toasts the older ones compress
 * into a pile behind the newest — scaled down, nudged down over it,
 * faded, layout pulled up — and the stack expands back to the normal
 * list while it is hovered or contains focus, so every Undo/dismiss
 * button is reachable exactly as before. The newest toast is always
 * fully visible; live regions are untouched.
 */
import { useState, useSyncExternalStore, type CSSProperties, type FocusEvent } from 'react';
import { AlertOctagon, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react';
import { toastStore, type Toast, type ToastKind } from '../lib/toast';
import { BETA_TRANSITIONS, prefersReducedMotion } from '../lib/betaTransitions';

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

function ToastCard({ toast, pileDepth = 0, pile = false, pileExpanded = false }: {
  toast: Toast;
  /** 0 = newest. Only meaningful when `pile` is true (beta, 2+ toasts). */
  pileDepth?: number;
  pile?: boolean;
  pileExpanded?: boolean;
}) {
  const Icon = KIND_ICON[toast.kind];
  const colour = KIND_COLOUR[toast.kind];
  const isError = toast.kind === 'error';

  const resumeOnBlur = (e: FocusEvent<HTMLDivElement>) => {
    // Only resume when focus leaves the toast entirely, not when it
    // moves between the action and dismiss buttons.
    if (!e.currentTarget.contains(e.relatedTarget)) toastStore.resume(toast.id);
  };

  // Beta pile: older toasts (depth 1-2; stack is capped at 3) shrink,
  // slide down over the newer toast below them and fade, with a
  // negative bottom margin pulling the stack's layout height up so it
  // reads as one pile. Expanding (hover/focus-within, tracked by the
  // parent) returns every value to the plain list layout. The newest
  // toast (depth 0) is never transformed or faded.
  // Internal build-time gate so live bundles strip the pile entirely.
  const pileOn = BETA_TRANSITIONS && pile;
  const compressed = pileOn && !pileExpanded && pileDepth > 0;
  const style: CSSProperties = {
    background: 'var(--bg-card)',
    borderColor: 'var(--border)',
    borderLeft: `3px solid ${colour}`,
    boxShadow: 'var(--kaio-shadow-lg)',
    color: 'var(--text)',
    ...(pileOn
      ? {
          position: 'relative' as const,
          // Newest on top, so it fully covers the overlapped part of
          // the older toasts behind it.
          zIndex: 10 - pileDepth,
          transformOrigin: 'bottom center',
          transform: compressed
            ? `translateY(${pileDepth * 14}px) scale(${1 - pileDepth * 0.04})`
            : 'translateY(0) scale(1)',
          opacity: compressed ? 1 - pileDepth * 0.22 : 1,
          marginBottom: compressed ? -30 : 0,
          // kbt-toast already transitions transform/opacity; margin is
          // added here so the layout compression animates with them.
          transition:
            'transform .3s cubic-bezier(.22,1,.36,1), opacity .3s ease, margin-bottom .3s cubic-bezier(.22,1,.36,1)',
          // Entrance fill must not retain opacity/transform after it
          // finishes, or it would override the pile values above.
          animationFillMode: 'backwards' as const,
        }
      : null),
  };

  return (
    <div
      className={`pointer-events-auto flex w-full items-center gap-2.5 rounded-[14px] border py-2 pl-3.5 pr-1.5 motion-safe:animate-[fadeIn_0.25s_ease-out_both]${pileOn ? ' kbt-toast' : ''}`}
      style={style}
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
  // Beta pile expansion: hover and focus-within are tracked separately
  // so moving the mouse away can't collapse the stack while keyboard
  // focus is still on an older toast's Undo/dismiss button (and vice
  // versa). Tracked whenever beta motion is on — even for a single
  // toast — so the state is never stale when a second toast arrives.
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);

  const betaMotion = BETA_TRANSITIONS && !prefersReducedMotion();
  const pile = betaMotion && toasts.length > 1;
  const pileExpanded = hovered || focusWithin;

  return (
    <div
      // In pile mode the container itself takes pointer events so the
      // gaps between toasts hold the hover (no expand/collapse flicker
      // as cards move); otherwise it stays click-through as before.
      className={`${pile ? 'pointer-events-auto' : 'pointer-events-none'} fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] left-1/2 z-[205] flex w-[min(420px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2 md:bottom-6`}
      {...(betaMotion
        ? {
            onMouseEnter: () => setHovered(true),
            // Also expand if the pile forms under a stationary pointer
            // and it then moves within the stack.
            onMouseMove: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
            onFocus: () => setFocusWithin(true),
            onBlur: (e: FocusEvent<HTMLDivElement>) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setFocusWithin(false);
            },
          }
        : null)}
    >
      {toasts.map((t, i) => (
        <ToastCard
          key={t.id}
          toast={t}
          pile={pile}
          // Store order is oldest first, so the last toast is newest.
          pileDepth={toasts.length - 1 - i}
          pileExpanded={pileExpanded}
        />
      ))}
    </div>
  );
}

export default Toasts;
