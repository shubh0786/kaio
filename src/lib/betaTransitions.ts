/**
 * Beta-only micro-transition gate + helpers (trial, 2026-12-26).
 * BETA_TRANSITIONS is a build-time constant: false in live builds, so
 * transition branches are dead code Rollup strips from live bundles.
 */
import { useEffect, useRef, useState } from 'react';

export const BETA_TRANSITIONS: boolean = __KAIO_BETA__;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Delete-collapse: row folds away (~280ms) before the real delete runs.
 * Live builds / reduced motion delete immediately, exactly as before.
 * Delete logic (state, storage, audit, undo toast) is unchanged.
 */
export function useBetaCollapseDelete() {
  const [collapsingId, setCollapsingId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const requestDelete = (id: string, doDelete: () => void) => {
    if (!BETA_TRANSITIONS || prefersReducedMotion()) { doDelete(); return; }
    setCollapsingId(id);
    timer.current = setTimeout(() => { setCollapsingId(null); doDelete(); }, 290);
  };
  const collapseClass = (id: string) =>
    BETA_TRANSITIONS ? `kbt-collapse${collapsingId === id ? ' kbt-collapse--gone' : ''}` : '';
  return { collapsingId, requestDelete, collapseClass };
}
