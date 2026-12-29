import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { Unit } from '../temp-log/types';
import { isInRange } from '../lib/chillerGrid';
import { hapticSelect, hapticSuccess, hapticTick, hapticWarning } from '../lib/haptics';

/* iOS-alarm-style temperature sheet: one wheel picker (degrees + decimal,
 * like the Clock alarm hour/minute wheels), vibrant ring colours, detent
 * haptics as the wheel passes each value. This is the ONLY temperature
 * input on the guided step — no chips, no separate manual panel. */

const ITEM_H = 44;
const VISIBLE = 5; // rows shown; centre row is the selection
const PAD = (ITEM_H * (VISIBLE - 1)) / 2;
const round1 = (n: number) => Math.round(n * 10) / 10;

function Wheel({ values, index, onIndex, label, format }: {
  values: number[]; index: number; onIndex: (i: number) => void;
  label: string; format: (v: number) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastIdx = useRef(index);

  useEffect(() => { // position on mount / external change
    const el = ref.current;
    if (el && Math.abs(el.scrollTop - index * ITEM_H) > 2) el.scrollTop = index * ITEM_H;
    lastIdx.current = index;
  }, [index]);

  const onScroll = () => {
    const el = ref.current; if (!el) return;
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollTop / ITEM_H)));
    if (i !== lastIdx.current) { lastIdx.current = i; hapticTick(); onIndex(i); }
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => { // snap exactly onto the row
      const target = lastIdx.current * ITEM_H;
      if (Math.abs(el.scrollTop - target) > 1) el.scrollTo({ top: target, behavior: 'smooth' });
    }, 90);
  };

  return (
    <div ref={ref} onScroll={onScroll} role="listbox" aria-label={label}
      aria-activedescendant={`${label}-${index}`}
      className="relative overflow-y-auto overscroll-contain flex-1 min-w-0"
      style={{ height: ITEM_H * VISIBLE, scrollSnapType: 'y mandatory', scrollbarWidth: 'none',
               maskImage: 'linear-gradient(transparent, black 28%, black 72%, transparent)',
               WebkitMaskImage: 'linear-gradient(transparent, black 28%, black 72%, transparent)' }}>
      <div style={{ paddingTop: PAD, paddingBottom: PAD }}>
        {values.map((v, i) => {
          const dist = Math.abs(i - index);
          return (
            <button key={v} id={`${label}-${i}`} type="button" role="option" aria-selected={i === index}
              onClick={() => { hapticSelect(); onIndex(i); ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' }); }}
              className="w-full grid place-items-center tabular-nums focus-visible:outline-2"
              style={{ height: ITEM_H, scrollSnapAlign: 'center',
                       fontSize: dist === 0 ? 30 : dist === 1 ? 23 : 19,
                       fontWeight: dist === 0 ? 800 : 600,
                       opacity: dist === 0 ? 1 : dist === 1 ? 0.55 : 0.3,
                       color: 'var(--fl-ink)', transition: 'font-size .12s ease, opacity .12s ease' }}>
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
  // Degree column spans a little past the safe range so out-of-range
  // readings (which trigger corrective action) are still enterable.
  const lo = Math.max(-40, Math.floor(unit.minTemp) - 6);
  const hi = Math.min(60, Math.ceil(unit.maxTemp) + 8);
  const degrees = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const decimals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  const start = round1(Math.max(lo, Math.min(hi + 0.9, initial)));
  const [degIdx, setDegIdx] = useState(() => Math.max(0, degrees.indexOf(Math.trunc(start))));
  const [decIdx, setDecIdx] = useState(() => Math.round((Math.abs(start) % 1) * 10) % 10);

  const deg = degrees[degIdx];
  const value = round1(deg < 0 ? deg - decIdx / 10 : deg + decIdx / 10);
  const ok = isInRange(value, unit);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center" role="dialog"
      aria-modal="true" aria-label={`Set ${unit.name} temperature`}>
      <button type="button" aria-label="Close temperature sheet" onClick={onClose}
        className="absolute inset-0" style={{ background: 'rgba(7,11,22,.55)', backdropFilter: 'blur(3px)' }} />
      <div className="kaio-temp-sheet relative w-full sm:max-w-[440px] rounded-t-[28px] sm:rounded-[28px] overflow-hidden kaio-sheet-in"
        style={{ background: 'var(--fl-surface)', color: 'var(--fl-ink)',
                 boxShadow: '0 -12px 48px rgba(7,11,22,.35)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {/* Framework7-style iOS picker toolbar: Cancel | title | Done,
            hairline separator, vibrant gradient accent strip on top. */}
        <div aria-hidden="true" style={{ height: 4, background: 'linear-gradient(90deg,#ff2d78,#ff7a18,#12b76a,#00c2e8)' }} />
        <div className="px-2 pt-2">
          <div className="mx-auto w-10 h-1.5 rounded-full mb-1 sm:hidden" aria-hidden="true" style={{ background: 'var(--fl-border)' }} />
          <div className="flex items-center justify-between min-h-[44px]">
            <button type="button" onClick={onClose}
              className="px-3 min-h-[44px] text-[17px] font-medium focus-visible:outline-2 rounded-lg"
              style={{ color: '#007aff' }}>Cancel</button>
            <p className="text-[17px] font-semibold truncate px-1">{unit.name}</p>
            <button type="button"
              onClick={() => { if (ok) hapticSuccess(); else hapticWarning(); onSave(value); }}
              className="px-3 min-h-[44px] text-[17px] font-bold focus-visible:outline-2 rounded-lg"
              style={{ color: ok ? '#12b76a' : '#ff2d55' }}>Done</button>
          </div>
        </div>
        <div className="px-5 pb-1 text-center" style={{ borderTop: '0.5px solid var(--fl-border)' }}>
          <p aria-live="polite" className="pt-3 text-[40px] leading-none font-extrabold tabular-nums tracking-tight">
            {value.toFixed(1)}<span className="text-[22px] font-bold" style={{ color: 'var(--fl-muted)' }}> °C</span>
          </p>
          <p className="mt-1.5 text-[13px] font-semibold" style={{ color: 'var(--fl-muted)' }}>
            Safe range {unit.minTemp}–{unit.maxTemp} °C ·{' '}
            <span style={{ color: ok ? '#12b76a' : '#ff2d55' }}>{ok ? 'In safe range' : 'Out of range'}</span>
            {' '}· spin to the fridge display
          </p>
        </div>

        {/* Wheel picker with centre selection band */}
        <div className="relative px-6 py-2">
          <div aria-hidden="true" className="absolute left-4 right-4 rounded-2xl pointer-events-none"
            style={{ top: `calc(8px + ${PAD}px)`, height: ITEM_H,
                     borderTop: `1px solid ${ok ? 'rgba(18,183,106,.55)' : 'rgba(255,45,85,.55)'}`,
                     borderBottom: `1px solid ${ok ? 'rgba(18,183,106,.55)' : 'rgba(255,45,85,.55)'}` }} />
          <div className="relative flex items-stretch gap-1">
            <Wheel label="Degrees" values={degrees} index={degIdx} onIndex={setDegIdx} format={(v) => `${v}`} />
            <span aria-hidden="true" className="grid place-items-center text-[30px] font-extrabold" style={{ color: 'var(--fl-muted)' }}>.</span>
            <Wheel label="Decimal" values={decimals} index={decIdx} onIndex={setDecIdx} format={(v) => `${v}`} />
            <span aria-hidden="true" className="grid place-items-center pl-1 text-[20px] font-extrabold" style={{ color: 'var(--fl-muted)' }}>°C</span>
          </div>
        </div>

        <div className="px-5 pb-5 pt-1">
          <button type="button"
            onClick={() => { if (ok) hapticSuccess(); else hapticWarning(); onSave(value); }}
            className="w-full min-h-[60px] rounded-full flex items-center justify-center gap-2 text-[18px] font-extrabold text-white focus-visible:outline-2 active:scale-[.985] transition-transform"
            style={{ background: ok
              ? 'linear-gradient(120deg,#12b76a,#00c2e8)'
              : 'linear-gradient(120deg,#ff2d78,#ff7a18)',
              boxShadow: ok ? '0 10px 28px rgba(18,183,106,.35)' : '0 10px 28px rgba(255,45,120,.35)' }}>
            <Check size={21} strokeWidth={3} aria-hidden="true" />
            Done — save {value.toFixed(1)} °C
          </button>
          {!ok && <p className="text-center text-[13px] font-bold mt-2.5" style={{ color: 'var(--fl-fail-text)' }}>
            Out of range — corrective action opens after saving.</p>}
        </div>
      </div>
      <style>{`@keyframes kaioSheetIn{from{transform:translateY(28px);opacity:.4}to{transform:none;opacity:1}}
        .kaio-sheet-in{animation:kaioSheetIn .28s cubic-bezier(.32,.72,.24,1)}
        @media (prefers-reduced-motion: reduce){.kaio-sheet-in{animation:none}}`}</style>
    </div>
  );
}
