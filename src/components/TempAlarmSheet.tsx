import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Minus, Plus, X } from 'lucide-react';
import type { Unit } from '../temp-log/types';
import { isInRange } from '../lib/chillerGrid';
import { hapticSelect, hapticSuccess, hapticTick, hapticWarning, unlockTickSound } from '../lib/haptics';

/* Temperature entry like the iPhone Clock "Add Alarm" picker (Shubh's
 * screenshot, 30 Dec): dark sheet, X circle left, orange check right,
 * compact degree + decimal wheels, full-width centre pill highlighting
 * the selected numbers white/sharp while every other number fades,
 * squashes on a cylinder curve and blurs. °C sits where AM/PM sits.
 *
 * The wheel is a custom pointer-drag control, NOT native scroll: iOS
 * Safari scroll-snap inside a re-rendering sheet fought momentum, never
 * stuck to a detent, and scrolled the page behind. Here touch-action is
 * none, the background is scroll-locked, drag has velocity + friction,
 * and it always springs exactly onto a number with a tick per detent. */

const ITEM_H = 44;
const VISIBLE = 7;
const WHEEL_H = ITEM_H * VISIBLE;
const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function Wheel({ values, index, onIndex, onInteract, label, format, width }: {
  values: number[]; index: number; onIndex: (i: number) => void;
  /** Deliberate selection gesture (tap a row, arrow keys, scroll wheel). */
  onInteract?: () => void;
  label: string; format: (v: number) => string; width: number;
}) {
  const [pos, setPos] = useState(index); // continuous position, in rows
  const posRef = useRef(index);
  const emitted = useRef(index);
  const raf = useRef<number | null>(null);
  const drag = useRef<{ id: number; y: number; pos: number; t: number; vel: number; moved: boolean } | null>(null);

  const set = useCallback((p: number) => { posRef.current = p; setPos(p); }, []);
  const emit = useCallback((p: number) => {
    const i = clamp(Math.round(p), 0, values.length - 1);
    if (i !== emitted.current) { emitted.current = i; hapticTick(); onIndex(i); }
  }, [onIndex, values.length]);

  const stop = () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = null; };

  /* Spring exactly onto a detent — the "stick". */
  const snapTo = useCallback((target: number, velocity = 0) => {
    stop();
    const goal = clamp(Math.round(target), 0, values.length - 1);
    let p = posRef.current;
    let v = velocity; // rows per second
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000); last = now;
      // Critically-damped-ish spring: fast settle, tiny overshoot like iOS.
      const k = 190, c = 24;
      v += ((goal - p) * k - v * c) * dt;
      p += v * dt;
      set(p); emit(p);
      if (Math.abs(goal - p) > 0.001 || Math.abs(v) > 0.02) raf.current = requestAnimationFrame(step);
      else { set(goal); emit(goal); raf.current = null; }
    };
    raf.current = requestAnimationFrame(step);
  }, [emit, set, values.length]);

  /* External index change (not our own drag): glide there. */
  useEffect(() => {
    if (index !== emitted.current && !drag.current) { emitted.current = index; snapTo(index); }
  }, [index, snapTo]);
  useEffect(() => stop, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    unlockTickSound(); stop();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, y: e.clientY, pos: posRef.current, t: performance.now(), vel: 0, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) > 3) d.moved = true;
    let p = d.pos - dy / ITEM_H;
    // Rubber-band past the ends, like iOS.
    const max = values.length - 1;
    if (p < 0) p = p * 0.32;
    if (p > max) p = max + (p - max) * 0.32;
    const now = performance.now();
    const dt = Math.max(1, now - d.t) / 1000;
    d.vel = 0.75 * d.vel + 0.25 * (-(e.movementY ?? 0) / ITEM_H / dt || d.vel);
    d.t = now;
    set(p); emit(p);
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.moved) {
      onInteract?.();
      // Tap a visible row to glide to it.
      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      const row = Math.round(posRef.current + (e.clientY - rect.top - WHEEL_H / 2) / ITEM_H);
      hapticSelect(); snapTo(row); return;
    }
    // Flick: project with friction, then stick to nearest detent.
    const projected = posRef.current + clamp(d.vel, -14, 14) * 0.16;
    snapTo(projected, clamp(d.vel, -10, 10));
  };

  const centre = Math.round(pos);
  const rows: number[] = [];
  for (let i = centre - 4; i <= centre + 4; i++) if (i >= 0 && i < values.length) rows.push(i);

  return (
    <div role="slider" aria-label={label} aria-valuemin={values[0]} aria-valuemax={values[values.length - 1]}
      aria-valuenow={values[clamp(centre, 0, values.length - 1)]} aria-valuetext={format(values[clamp(centre, 0, values.length - 1)])}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); onInteract?.(); snapTo(centre + 1); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); onInteract?.(); snapTo(centre - 1); }
      }}
      onWheel={(e) => { onInteract?.(); stop(); const p = clamp(posRef.current + Math.sign(e.deltaY), 0, values.length - 1); snapTo(p); }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={endDrag} onPointerCancel={endDrag}
      className="relative shrink-0 select-none focus-visible:outline-2"
      style={{ height: WHEEL_H, width, touchAction: 'none', cursor: 'grab',
               WebkitTapHighlightColor: 'transparent', perspective: 520 }}>
      {rows.map((i) => {
        const off = i - pos;
        const a = Math.abs(off);
        const selected = a < 0.5;
        return (
          <div key={values[i]} aria-hidden="true"
            className="absolute left-0 right-0 grid place-items-center tabular-nums pointer-events-none"
            style={{ height: ITEM_H, top: WHEEL_H / 2 - ITEM_H / 2,
                     fontSize: 30, lineHeight: 1, letterSpacing: '-0.01em',
                     fontWeight: selected ? 600 : 500,
                     color: selected ? 'var(--kaio-wheel-selected)' : 'var(--kaio-wheel-dim)',
                     opacity: selected ? 1 : Math.max(0.16, 0.8 - a * 0.19),
                     filter: selected ? 'none' : `blur(${Math.min(1.7, a * 0.45)}px)`,
                     transform: `translateY(${off * ITEM_H}px) rotateX(${clamp(off, -3, 3) * -24}deg) scaleY(${1 - Math.min(a, 3) * 0.09})`,
                     transformOrigin: 'center center', willChange: 'transform, opacity, filter' }}>
            {format(values[i])}
          </div>
        );
      })}
    </div>
  );
}

export default function TempAlarmSheet({ unit, initial, onSave, onClose }: {
  unit: Unit;
  /**
   * A reading staff already entered this session, or null to start UNSET.
   * Null is the normal guided entry: the wheel rests mid-range for
   * mechanics only, nothing is selected, and Save stays disabled until
   * staff actually spin/tap/step to the reading they just took — there is
   * no prefilled safe value to save with one tap.
   */
  initial: number | null;
  onSave: (temp: number) => void; onClose: () => void;
}) {
  const lo = Math.max(-40, Math.floor(unit.minTemp) - 6);
  const hi = Math.min(60, Math.ceil(unit.maxTemp) + 8);
  // -0 sentinel (-0.001) so -0.1..-0.9 are reachable on the wheel.
  const degrees = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
    .flatMap((d) => (d === 0 ? [-0.001, 0] : [d]));
  const decimals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  const [touched, setTouched] = useState(initial !== null);
  const resting = round1(unit.minTemp + (unit.maxTemp - unit.minTemp) / 2);
  const start = round1(clamp(initial ?? resting, lo, hi + 0.9));
  const [degIdx, setDegIdx] = useState(() => {
    const t = Math.trunc(start);
    const want = start < 0 && t === 0 ? -0.001 : t;
    return Math.max(0, degrees.indexOf(want));
  });
  const [decIdx, setDecIdx] = useState(() => Math.round((Math.abs(start) % 1) * 10) % 10);

  const deg = degrees[degIdx];
  const value = round1(deg < 0 ? deg - decIdx / 10 : deg + decIdx / 10);
  const ok = isInRange(value, unit);

  /* Lock the page behind the sheet: fixed body at current scroll offset,
   * restored on close. This is the "screen not fixed" fix. */
  useEffect(() => {
    const y = window.scrollY;
    const b = document.body.style;
    const prev = { position: b.position, top: b.top, left: b.left, right: b.right, overflow: b.overflow };
    b.position = 'fixed'; b.top = `-${y}px`; b.left = '0'; b.right = '0'; b.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      Object.assign(b, prev);
      window.scrollTo(0, y);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const step = (dir: 1 | -1) => {
    unlockTickSound(); hapticTick(); setTouched(true);
    const next = round1(clamp(value + dir / 10, lo - 0.9, hi + 0.9));
    const t = Math.trunc(next);
    const want = next < 0 && t === 0 ? -0.001 : t;
    const di = degrees.indexOf(want);
    if (di >= 0) setDegIdx(di);
    setDecIdx(Math.round((Math.abs(next) % 1) * 10) % 10);
  };
  const save = () => {
    if (!touched) return; // unset: nothing staff entered to save
    unlockTickSound(); if (ok) hapticSuccess(); else hapticWarning(); onSave(value);
  };
  const pickDeg = (i: number) => { setTouched(true); setDegIdx(i); };
  const pickDec = (i: number) => { setTouched(true); setDecIdx(i); };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-stretch sm:items-center justify-center dark" role="dialog"
      aria-modal="true" aria-label={`Set ${unit.name} temperature`}
      style={{ overscrollBehavior: 'none', touchAction: 'none' }}
      onPointerDown={unlockTickSound}
      onTouchMove={(e) => e.preventDefault()}>
      <button type="button" aria-label="Close temperature sheet" onClick={onClose}
        className="absolute inset-0" style={{ background: 'rgba(0,0,0,.55)' }} />
      <div className="relative w-full sm:max-w-[430px] sm:rounded-[32px] overflow-y-auto kaio-sheet-in flex flex-col justify-center"
        style={{ background: '#1c1c1e', color: '#fff',
                 boxShadow: '0 -12px 48px rgba(0,0,0,.4)',
                 paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}>
        {/* Alarm header: X circle, title, orange check — as the screenshot */}
        <div className="flex items-center justify-between px-4 pt-4">
          <button type="button" onClick={onClose} aria-label="Cancel"
            className="w-12 h-12 rounded-full grid place-items-center focus-visible:outline-2 active:scale-95 transition-transform"
            style={{ background: '#3a3a3c', color: '#fff' }}>
            <X size={22} strokeWidth={2.4} aria-hidden="true" />
          </button>
          <p className="text-[18px] font-semibold truncate px-2">{unit.name}</p>
          <button type="button" onClick={save} disabled={!touched}
            aria-label={touched ? `Save ${value.toFixed(1)} degrees` : 'Set the temperature first'}
            className="w-12 h-12 rounded-full grid place-items-center text-white focus-visible:outline-2 active:scale-95 transition-transform disabled:opacity-40"
            style={{ background: '#ff9500' }}>
            <Check size={23} strokeWidth={3} aria-hidden="true" />
          </button>
        </div>

        {/* Wheels with full-width centre pill, selected sharp / rest blurred */}
        <div className="relative mt-2 px-3" style={touched ? undefined : { opacity: 0.45 }}>
          <div aria-hidden="true" className="absolute left-3 right-3 rounded-full pointer-events-none"
            style={{ top: WHEEL_H / 2 - ITEM_H / 2, height: ITEM_H, background: 'var(--kaio-wheel-band)' }} />
          <div className="relative flex items-center justify-center">
            <Wheel label="Degrees" values={degrees} index={degIdx} onIndex={pickDeg} onInteract={() => setTouched(true)}
              format={(v) => `${Math.trunc(v)}`} width={96} />
            <span aria-hidden="true" className="text-[30px] font-semibold w-4 text-center"
              style={{ color: 'var(--kaio-wheel-selected)' }}>.</span>
            <Wheel label="Decimal" values={decimals} index={decIdx} onIndex={pickDec} onInteract={() => setTouched(true)}
              format={(v) => `${v}`} width={60} />
            <span aria-hidden="true" className="pl-3 text-[24px] font-semibold w-14"
              style={{ color: 'var(--kaio-wheel-selected)' }}>°C</span>
          </div>
        </div>

        <p aria-live="polite" className="text-center text-[14px] font-semibold"
          style={{ color: !touched ? '#aeaeb2' : ok ? '#30d158' : '#ff453a' }}>
          {!touched
            ? '— °C · not set — spin to the reading you just took'
            : `${value.toFixed(1)} °C · ${ok ? 'in safe range' : 'out of safe range'}`}
        </p>

        {/* Grouped card like Repeat / Label / Sound in the screenshot */}
        <div className="mx-4 mt-3 rounded-[20px] overflow-hidden" style={{ background: '#2c2c2e' }}>
          {[
            ['Fridge', unit.name],
            ['Safe zone', `${unit.minTemp}–${unit.maxTemp} °C`],
            ['Next fridge', 'Automatic'],
          ].map(([k, v], i) => (
            <div key={k} className="flex items-center justify-between min-h-[54px] px-4"
              style={i > 0 ? { borderTop: '0.5px solid var(--kaio-sheet-hairline)', marginLeft: 16, paddingLeft: 0 } : undefined}>
              <span className="text-[17px]">{k}</span>
              <span className="text-[17px]" style={{ color: '#aeaeb2' }}>{v}</span>
            </div>
          ))}
        </div>

        <div className="px-4 pt-4">
          <div className="flex items-center justify-center gap-3" aria-label="Fine adjust temperature">
            <button type="button" aria-label="Decrease by 0.1 degrees" onClick={() => step(-1)}
              className="w-12 h-12 rounded-full grid place-items-center focus-visible:outline-2 active:scale-95"
              style={{ background: '#3a3a3c', color: '#fff' }}><Minus size={20} /></button>
            <span className="text-[15px] font-medium min-w-[120px] text-center" style={{ color: '#aeaeb2' }}>
              {touched ? 'Tap ✓ to save' : 'Spin the wheel first'}
            </span>
            <button type="button" aria-label="Increase by 0.1 degrees" onClick={() => step(1)}
              className="w-12 h-12 rounded-full grid place-items-center focus-visible:outline-2 active:scale-95"
              style={{ background: '#3a3a3c', color: '#fff' }}><Plus size={20} /></button>
          </div>
          {touched && !ok && <p className="text-center text-[13px] font-semibold mt-2.5" style={{ color: '#ff453a' }}>
            Out of range — corrective action opens after saving.</p>}
        </div>
      </div>
      <style>{`
        :root{--kaio-sheet-bg:#f2f2f7;--kaio-sheet-card:#fff;--kaio-sheet-chip:#e5e5ea;
          --kaio-sheet-hairline:rgba(60,60,67,.18);--kaio-wheel-band:#e5e5ea;
          --kaio-wheel-selected:#000;--kaio-wheel-dim:#8e8e93}
        .dark{--kaio-sheet-bg:#1c1c1e;--kaio-sheet-card:#2c2c2e;--kaio-sheet-chip:#3a3a3c;
          --kaio-sheet-hairline:rgba(84,84,88,.5);--kaio-wheel-band:#3a3a3c;
          --kaio-wheel-selected:#fff;--kaio-wheel-dim:#98989f}
        @keyframes kaioSheetIn{from{transform:translateY(36px);opacity:.4}to{transform:none;opacity:1}}
        .kaio-sheet-in{animation:kaioSheetIn .34s cubic-bezier(.32,.72,.24,1)}
        @media (prefers-reduced-motion: reduce){.kaio-sheet-in{animation:none}}`}</style>
    </div>, document.body);
}
