/**
 * Beta-only micro-transitions (Shubh-approved trial, 2026-12-26):
 * checkmark draw, number odometer, toast stack, delete collapse,
 * landing dark-mode ink wipe.
 *
 * Gate: BETA_TRANSITIONS is a build-time constant (__KAIO_BETA__).
 * In live builds it is false, so every branch below is
 * dead code and Rollup strips the components + CSS string from the
 * bundle — a live build from this source ships none of it active.
 * Nothing here touches data, storage keys, or record logic.
 * All motion is <=400ms, never blocks input, and is disabled under
 * prefers-reduced-motion (CSS media query + JS checks where timed).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { BETA_TRANSITIONS, prefersReducedMotion } from '../lib/betaTransitions';

const CSS = `
/* kaio-beta-transition styles (beta build only) */
@keyframes kbt-check-circle { to { stroke-dashoffset: 0; } }
@keyframes kbt-check-tick { to { stroke-dashoffset: 0; } }
.kbt-check-circle { stroke-dasharray: 151; stroke-dashoffset: 151; animation: kbt-check-circle .35s ease-out forwards; }
.kbt-check-tick { stroke-dasharray: 36; stroke-dashoffset: 36; animation: kbt-check-tick .25s ease-out .18s forwards; }
.kbt-odometer { display: inline-flex; overflow: hidden; line-height: 1; vertical-align: baseline; }
.kbt-odometer-digit { display: inline-block; height: 1em; overflow: hidden; }
.kbt-odometer-strip { display: flex; flex-direction: column; transition: transform .4s cubic-bezier(.22,1,.36,1); }
.kbt-odometer-strip > span { height: 1em; line-height: 1; }
.kbt-toast { transition: transform .3s cubic-bezier(.22,1,.36,1), opacity .3s ease; }
.kbt-collapse { overflow: hidden; max-height: 640px; transition: max-height .28s cubic-bezier(.22,1,.36,1), opacity .22s ease, margin .28s ease, padding .28s ease; }
.kbt-collapse--gone { max-height: 0 !important; opacity: 0; margin-top: 0 !important; margin-bottom: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; }
.kbt-ink-wipe { position: fixed; inset: 0; z-index: 90; pointer-events: none; transition: clip-path .4s cubic-bezier(.22,1,.36,1); }

@media (prefers-reduced-motion: reduce) {
  .kbt-check-circle, .kbt-check-tick { animation: none; stroke-dashoffset: 0; }
  .kbt-odometer-strip, .kbt-toast, .kbt-collapse, .kbt-ink-wipe { transition: none; }
}
`;

/** Injects transition CSS once, beta builds only. Mount in Root. */
export function BetaTransitionStyles() {
  if (!BETA_TRANSITIONS) return null;
  return <style data-kaio-beta-transition="1">{CSS}</style>;
}

/** Circle closes, then tick draws. Falls back to children in live builds. */
export function BetaDrawCheck({ size = 64, colour = 'currentColor', fallback }: {
  size?: number; colour?: string; fallback?: ReactNode;
}) {
  if (!BETA_TRANSITIONS) return <>{fallback ?? null}</>;
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" fill="none" aria-hidden="true" data-kaio-beta-transition="checkmark-draw">
      <circle className="kbt-check-circle" cx="26" cy="26" r="24" stroke={colour} strokeWidth="3" strokeLinecap="round" transform="rotate(-90 26 26)" />
      <path className="kbt-check-tick" d="M15 27 L23 35 L38 18" stroke={colour} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Digits roll into place. Plain number in live builds / reduced motion. */
export function BetaOdometer({ value, className, style }: {
  value: number; className?: string; style?: React.CSSProperties;
}) {
  const animate = BETA_TRANSITIONS && !prefersReducedMotion();
  const [mounted, setMounted] = useState(!animate);
  useEffect(() => {
    if (!animate) return;
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, [animate]);
  if (!BETA_TRANSITIONS) return <span className={className} style={style}>{value}</span>;
  const shown = mounted ? value : 0;
  const digits = String(Math.max(0, Math.round(value))).split('');
  const shownDigits = String(Math.max(0, Math.round(shown))).padStart(digits.length, '0').split('');
  return (
    <span className={`kbt-odometer ${className ?? ''}`} style={style} role="img" aria-label={String(value)} data-kaio-beta-transition="odometer">
      {digits.map((_, i) => (
        <span key={i} className="kbt-odometer-digit" aria-hidden="true">
          <span className="kbt-odometer-strip" style={{ transform: `translateY(-${Number(shownDigits[i] ?? 0)}em)` }}>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <span key={n}>{n}</span>)}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Ink wipe overlay: dark spreads from the toggle like ink (clip-path). */
export function BetaInkWipe({ x, y, colour, active }: {
  x: number; y: number; colour: string; active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [prevActive, setPrevActive] = useState(active);
  if (active !== prevActive) { setPrevActive(active); setOpen(false); }
  useEffect(() => {
    if (!active) return;
    const raf = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(raf);
  }, [active]);
  if (!BETA_TRANSITIONS || !active) return null;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  return (
    <div
      className="kbt-ink-wipe"
      aria-hidden="true"
      data-kaio-beta-transition="ink-wipe"
      style={{
        background: colour,
        clipPath: `circle(${open ? r : 0}px at ${x}px ${y}px)`,
      }}
    />
  );
}
