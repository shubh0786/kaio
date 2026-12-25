/**
 * Per-screen scroll positions for the app shell.
 *
 * Hash routing swaps screens without a page load, so the browser cannot
 * restore scroll for us. The shell saves the position as the user scrolls
 * and restores it when they return to a screen; a first visit starts at
 * the top. Positions live in memory only — a fresh app load starts fresh,
 * matching how a native app relaunch behaves.
 */

const positions = new Map<string, number>();

/** Remember a screen's scroll offset. Non-finite/negative values clamp to 0. */
export function saveScrollPosition(key: string, y: number): void {
  if (!key) return;
  positions.set(key, Number.isFinite(y) ? Math.max(0, y) : 0);
}

/** Saved offset for a screen, or 0 (top) on first visit. */
export function getScrollPosition(key: string): number {
  return positions.get(key) ?? 0;
}

export function hasScrollPosition(key: string): boolean {
  return positions.has(key);
}

export function clearScrollPositions(): void {
  positions.clear();
}
