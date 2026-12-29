import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { Unit } from '../temp-log/types';
import { isInRange } from '../lib/chillerGrid';
import { hapticSelect, hapticSuccess, hapticTick, hapticWarning, unlockTickSound } from '../lib/haptics';

/* Temperature entry exactly like setting an iPhone Clock alarm:
 * sheet with X (cancel) and orange check (save) glass circles, compact
 * degree + decimal wheels close together, full-width centre pill band,
 * numbers fading/squashing on a 3D curve as they leave the centre,
 * flick momentum with snap, tick sound + vibration per number passed
 * (sound on iPhone, vibration on Android — Apple blocks web haptics).
 * °C sits where AM/PM sits on the alarm picker. Below, an iOS grouped
 * settings card: fridge, safe zone, next-fridge note. This is the ONLY
 * temperature input on the guided step. */

const ITEM_H = 40;
const VISIBLE = 5;
const PAD = (ITEM_H * (VISIBLE - 1)) / 2;
const round1 = (n: number) => Math.round(n * 10) / 10;

function Wheel({ values, index, onIndex, label, format, width }: {
  values: number[]; index: number; onIndex: (i: number) => void;
  label: string; format: (v: number) => string; width: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastIdx = useRef(index);
  const [scrollTop, setScrollTop] = useState(index * ITEM_H);

  useEffect(() => {
    const el = ref.current;
    if (el && Math.abs(el.scrollTop - index * ITEM_H) > 2) el.scrollTop = index * ITEM_H;
    lastIdx.current = index;
  }, [index]);

  const onScroll = () => {
    const el = ref.current; if (!el) return;
    setScrollTop(el.scrollTop);
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollTop / ITEM_H)));
    if (i !== lastIdx.current) { lastIdx.current = i; hapticTick(); onIndex(i); }
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const target = lastIdx.current * ITEM_H;
      if (Math.abs(el.scrollTop - target) > 1) el.scrollTo({ top: target, behavior: 'smooth' });
    }, 90);
  };

  return (
    <div ref={ref} onScroll={onScroll} role="listbox" aria-label={label}
      aria-activedescendant={`${label}-${index}`}
      className="kaio-wheel relative overflow-y-auto overscroll-contain shrink-0"
      style={{ height: ITEM_H * VISIBLE, width, scrollSnapType: 'y mandatory',
               scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ paddingTop: PAD, paddingBottom: PAD, perspective: 420 }}>
        {values.map((v, i) => {
          // Continuous offset from centre, in rows: drives the iOS
          // cylinder curve (rotateX + squash + fade) while spinning.
          const off = (i * ITEM_H - scrollTop) / ITEM_H;
          const a = Math.min(Math.abs(off), 2.6);
          return (
            <button key={v} id={`${label}-${i}`} type="button" role="option" aria-selected={i === index}
              onClick={() => { unlockTickSound(); hapticSelect(); onIndex(i); ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' }); }}
              className="w-full grid place-items-center tabular-nums focus-visible:outline-2"
              style={{ height: ITEM_H, scrollSnapAlign: 'center',
                       fontSize: 26, lineHeight: 1,
                       fontWeight: a < 0.5 ? 600 : 500,
                       letterSpacing: '-0.01em',
                       opacity: Math.max(0.14, 1 - a * 0.38),
                       transform: `rotateX(${off * -32}deg) scaleY(${1 - a * 0.13})`,
                       transformOrigin: 'center center',
                       color: 'var(--fl-ink)' }}>
              {format(v)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function TempAlarmSheet({ unit, initial, onSave, onClose }: {
  unit: Unit; initial: number;
  onSave: (temp: number) => void; onClose: () => void;
}) {
  const lo = Math.max(-40, Math.floor(unit.minTemp) - 6);
  const hi = Math.min(60, Math.ceil(unit.maxTemp) + 8);
  const degrees = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const decimals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  const start = round1(Math.max(lo, Math.min(hi + 0.9, initial)));
  const [degIdx, setDegIdx] = useState(() => Math.max(0, degrees.indexOf(Math.trunc(start))));
  const [decIdx, setDecIdx] = useState(() => Math.round((Math.abs(start) % 1) * 10) % 10);
  const [pulse, setPulse] = useState(0);

  const deg = degrees[degIdx];
  const value = round1(deg < 0 ? deg - decIdx / 10 : deg + decIdx / 10);
  const ok = isInRange(value, unit);

  useEffect(() => { setPulse((p) => p + 1); }, [value]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = () => { unlockTickSound(); if (ok) hapticSuccess(); else hapticWarning(); onSave(value); };
  // CSS vars follow light/dark live, even if theme flips while open.
  const sheetBg = 'var(--fl-paper)';
  const cardBg = 'var(--fl-surface)';
  const bandBg = 'var(--fl-pale)';
  const hairline = 'var(--fl-border)';

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center" role="dialog"
      aria-modal="true" aria-label={`Set ${unit.name} temperature`}
      onPointerDown={unlockTickSound}>
      <button type="button" aria-label="Close temperature sheet" onClick={onClose}
        className="absolute inset-0" style={{ background: 'rgba(0,0,0,.45)' }} />
      <div className="relative w-full sm:max-w-[430px] rounded-t-[28px] sm:rounded-[28px] overflow-hidden kaio-sheet-in"
        style={{ background: sheetBg, color: 'var(--fl-ink)',
                 boxShadow: '0 -12px 48px rgba(0,0,0,.35)',
                 paddingBottom: 'calc(env(safe-area-inset-bottom) + 14px)' }}>
        {/* iOS sheet header: glass X circle left, orange check right */}
        <div className="flex items-center justify-between px-4 pt-4">
          <button type="button" onClick={onClose} aria-label="Cancel"
            className="w-11 h-11 rounded-full grid place-items-center focus-visible:outline-2 active:scale-95 transition-transform"
            style={{ background: cardBg, color: 'var(--fl-ink)',
                     boxShadow: '0 1px 4px rgba(0,0,0,.14)', backdropFilter: 'blur(12px)' }}>
            <X size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
          <p className="text-[17px] font-semibold truncate px-2">{unit.name}</p>
          <button type="button" onClick={save} aria-label={`Save ${value.toFixed(1)} degrees`}
            className="w-11 h-11 rounded-full grid place-items-center text-white focus-visible:outline-2 active:scale-95 transition-transform"
            style={{ background: '#ff9500', boxShadow: '0 4px 14px rgba(255,149,0,.45)' }}>
            <Check size={21} strokeWidth={3.2} aria-hidden="true" />
          </button>
        </div>

        {/* Alarm wheels: compact, close together, centre pill band */}
        <div className="relative mt-1 px-3">
          <div key={pulse} aria-hidden="true"
            className="absolute left-3 right-3 rounded-[14px] pointer-events-none kaio-band-pulse"
            style={{ top: PAD, height: ITEM_H, background: bandBg }} />
          <div className="relative flex items-stretch justify-center">
            <Wheel label="Degrees" values={degrees} index={degIdx} onIndex={setDegIdx}
              format={(v) => `${v}`} width={92} />
            <span aria-hidden="true" className="grid place-items-center text-[26px] font-semibold w-4"
              style={{ color: 'var(--fl-ink)' }}>.</span>
            <Wheel label="Decimal" values={decimals} index={decIdx} onIndex={setDecIdx}
              format={(v) => `${v}`} width={56} />
            <span aria-hidden="true" className="grid place-items-center pl-2 text-[20px] font-semibold w-12"
              style={{ color: 'var(--fl-ink)' }}>°C</span>
          </div>
        </div>

        <p aria-live="polite" className="text-center text-[13px] font-semibold mt-1"
          style={{ color: ok ? '#248a3d' : '#d70015' }}>
          {value.toFixed(1)} °C · {ok ? 'in safe range' : 'out of safe range'}
        </p>

        {/* iOS grouped settings card, like the alarm options below the wheel */}
        <div className="mx-4 mt-3 rounded-[14px] overflow-hidden" style={{ background: cardBg }}>
          {[
            ['Fridge', unit.name],
            ['Safe zone', `${unit.minTemp}–${unit.maxTemp} °C`],
            ['Next fridge', 'Automatic'],
          ].map(([k, v], i) => (
            <div key={k} className="flex items-center justify-between min-h-[48px] px-4"
              style={i > 0 ? { borderTop: `0.5px solid ${hairline}`, marginLeft: 16, paddingLeft: 0 } : undefined}>
              <span className="text-[16px]">{k}</span>
              <span className="text-[16px]" style={{ color: 'var(--fl-muted)' }}>{v}</span>
            </div>
          ))}
        </div>

        <div className="px-4 pt-4">
          <button type="button" onClick={save}
            className="w-full min-h-[54px] rounded-full flex items-center justify-center gap-2 text-[17px] font-semibold text-white focus-visible:outline-2 active:scale-[.985] transition-transform"
            style={{ background: '#007aff' }}>
            <Check size={19} strokeWidth={3} aria-hidden="true" />
            Save {value.toFixed(1)} °C
          </button>
          {!ok && <p className="text-center text-[13px] font-semibold mt-2.5" style={{ color: '#d70015' }}>
            Out of range — corrective action opens after saving.</p>}
        </div>
      </div>
      <style>{`@keyframes kaioSheetIn{from{transform:translateY(32px);opacity:.5}to{transform:none;opacity:1}}
        .kaio-sheet-in{animation:kaioSheetIn .32s cubic-bezier(.32,.72,.24,1)}
        @keyframes kaioBandPulse{0%{transform:scaleY(1.14)}100%{transform:scaleY(1)}}
        .kaio-band-pulse{animation:kaioBandPulse .14s ease-out}
        .kaio-wheel::-webkit-scrollbar{display:none}
        @media (prefers-reduced-motion: reduce){.kaio-sheet-in,.kaio-band-pulse{animation:none}}`}</style>
    </div>, document.body);
}
