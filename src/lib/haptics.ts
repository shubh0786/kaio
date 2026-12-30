/* Haptics + tick sound helper — iOS-alarm-picker feedback, best effort.
 *
 * Sound: WebAudio click, created/resumed on first user gesture (browsers
 * block audio before that). This is the tick you hear spinning the iPhone
 * Clock alarm wheel. Respects the device silent switch on iOS where the
 * platform routes WebAudio through the ringer channel.
 * Vibration: Android/Chrome navigator.vibrate. iOS Safari has NO
 * Vibration API and Apple blocks per-number web haptics, so on iPhone
 * the tick sound + visual band pulse carry the feedback; a future
 * Capacitor build can swap buzz() for real Taptic with no UI change.
 * Respects prefers-reduced-motion as a "calm UI" proxy for vibration. */

let ctx: AudioContext | null = null;
let unlocked = false;

function audio(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    try { (navigator as unknown as { audioSession?: { type: string } }).audioSession && ((navigator as unknown as { audioSession: { type: string } }).audioSession.type = 'playback'); } catch { /* ignore */ }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

/** Call from any pointerdown/tap handler so later ticks can sound. */
export function unlockTickSound(): void {
  if (unlocked) { audio(); return; }
  unlocked = true;
  audio();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockTickSound, { passive: true });
  window.addEventListener('touchstart', unlockTickSound, { passive: true });
}

/** Short filtered click — the alarm-wheel detent tick. */
function click(freq = 3200, gain = 0.06, dur = 0.018): void {
  const ac = audio(); if (!ac || ac.state !== 'running') return;
  try {
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 6;
    osc.type = 'square'; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(bp); bp.connect(g); g.connect(ac.destination);
    osc.start(t); osc.stop(t + dur + 0.005);
  } catch { /* never let sound break a save */ }
}

let switchEl: HTMLLabelElement | null = null;
/* iOS Safari has no Vibration API, but toggling a native switch input
 * fires the system haptic (iOS 17.4+). Best-effort web haptic. */
function iosSwitchHaptic(): void {
  try {
    if (typeof document === 'undefined') return;
    if (!switchEl) {
      switchEl = document.createElement('label');
      switchEl.setAttribute('aria-hidden', 'true');
      switchEl.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      switchEl.appendChild(input);
      document.body.appendChild(switchEl);
    }
    switchEl.click();
  } catch { /* no-op */ }
}

function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator)) { iosSwitchHaptic(); return; }
    if (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate(pattern);
  } catch { /* never let haptics break a save */ }
}

let lastTick = 0;
/** Detent tick while a wheel moves: sound + vibration (throttled). */
export function hapticTick(): void {
  const now = Date.now();
  if (now - lastTick < 35) return;
  lastTick = now;
  click(3400, 0.09, 0.015);
  buzz(6);
}
export function hapticSelect(): void { click(2600, 0.07, 0.02); buzz(12); }
export function hapticSuccess(): void {
  click(2100, 0.08, 0.03);
  setTimeout(() => click(2900, 0.08, 0.04), 70);
  buzz([18, 40, 28]);
}
export function hapticWarning(): void {
  click(900, 0.09, 0.05);
  setTimeout(() => click(900, 0.09, 0.05), 110);
  buzz([45, 60, 45]);
}
