/* Haptics helper — best-effort tactile feedback.
 * Android/Chrome: navigator.vibrate. iOS Safari has no Vibration API,
 * so every call is a safe no-op there (visual feedback carries it).
 * Respects prefers-reduced-motion as a proxy for "calm UI" preference. */
let lastTick = 0;
function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
    if (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate(pattern);
  } catch { /* never let haptics break a save */ }
}
/** Tiny detent tick while a wheel/stepper moves (throttled). */
export function hapticTick(): void {
  const now = Date.now();
  if (now - lastTick < 40) return;
  lastTick = now;
  buzz(6);
}
export function hapticSelect(): void { buzz(12); }
export function hapticSuccess(): void { buzz([18, 40, 28]); }
export function hapticWarning(): void { buzz([45, 60, 45]); }
