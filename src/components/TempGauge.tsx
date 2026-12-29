import { useRef } from 'react';
import { Check, Flame, Minus, Plus, Snowflake } from 'lucide-react';

/**
 * Apple-style interactive temperature gauge — the ONLY temp input.
 * Drag the glowing dot around the ring, tap the arc, scroll, or use
 * arrow keys. Green arc = safe zone. Snaps to 0.1°, haptic tick each
 * whole degree. Gamified: ring fills with ring colours, centre score
 * flips Perfect / Too warm / Too cold.
 */
export default function TempGauge({
  value, min, max, safeMin, safeMax, onChange, onSave, unitName,
}: {
  value: number; min: number; max: number; safeMin: number; safeMax: number;
  onChange: (v: number) => void; onSave: () => void; unitName: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const lastWhole = useRef(Math.round(value));
  const START = 135, SWEEP = 270, R = 118, C = 160;
  const frac = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const polar = (f: number, r = R) => {
    const a = ((START + f * SWEEP) * Math.PI) / 180;
    return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
  };
  const arc = (f0: number, f1: number, r = R) => {
    const [x0, y0] = polar(f0, r), [x1, y1] = polar(f1, r);
    return `M ${x0} ${y0} A ${r} ${r} 0 ${(f1 - f0) * SWEEP > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const set = (v: number) => {
    const snapped = Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
    const whole = Math.round(snapped);
    if (whole !== lastWhole.current) {
      lastWhole.current = whole;
      try { navigator.vibrate?.(8); } catch { /* no haptics */ }
    }
    onChange(snapped === 0 ? 0 : snapped);
  };
  const fromPointer = (e: React.PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((e.clientX - rect.left) / rect.width) * 320 - C;
    const y = ((e.clientY - rect.top) / rect.height) * 320 - C;
    let deg = (Math.atan2(y, x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    let rel = deg - START;
    if (rel < 0) rel += 360;
    if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP;
    set(min + (rel / SWEEP) * (max - min));
  };
  const ok = value >= safeMin && value <= safeMax;
  const status = ok ? 'Perfect zone' : value > safeMax ? 'Too warm' : 'Too cold';
  const statusColour = ok ? '#047857' : value > safeMax ? '#dc2626' : '#0369a1';
  const [dx, dy] = polar(frac(value));
  const ticks = [];
  for (let t = Math.ceil(min); t <= Math.floor(max); t++) {
    const f = frac(t), major = t % 5 === 0;
    const [x0, y0] = polar(f, R - (major ? 26 : 20)), [x1, y1] = polar(f, R - 14);
    ticks.push(<line key={t} x1={x0} y1={y0} x2={x1} y2={y1}
      stroke={t >= safeMin && t <= safeMax ? '#12b76a' : 'var(--fl-border)'}
      strokeWidth={major ? 3 : 2} strokeLinecap="round" />);
  }
  return (
    <div className="max-w-[520px] mx-auto w-full select-none">
      <div className="relative">
        <svg ref={svgRef} viewBox="0 0 320 320" className="w-full h-auto touch-none cursor-pointer"
          role="slider" tabIndex={0} aria-label={`${unitName} temperature gauge. Drag, scroll or use arrow keys.`}
          aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
          aria-valuetext={`${value.toFixed(1)} degrees Celsius, ${status}`}
          onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); fromPointer(e); }}
          onPointerMove={(e) => { if (e.buttons) fromPointer(e); }}
          onWheel={(e) => set(value + (e.deltaY < 0 ? 0.1 : -0.1))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); set(value + 0.1); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); set(value - 0.1); }
          }}>
          <defs>
            <linearGradient id="kaio-gauge-grad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#00c2e8" /><stop offset="38%" stopColor="#12b76a" />
              <stop offset="68%" stopColor="#a6e22e" /><stop offset="86%" stopColor="#ff7a18" />
              <stop offset="100%" stopColor="#ff2d78" />
            </linearGradient>
          </defs>
          <path d={arc(0, 1)} fill="none" stroke="var(--fl-pale)" strokeWidth="26" strokeLinecap="round" />
          <path d={arc(frac(safeMin), frac(safeMax))} fill="none" stroke="#12b76a" strokeOpacity="0.35"
            strokeWidth="26" strokeLinecap="round" />
          <path d={arc(0, frac(value))} fill="none" stroke="url(#kaio-gauge-grad)" strokeWidth="26"
            strokeLinecap="round" style={{ filter: 'drop-shadow(0 6px 14px rgba(255,45,120,.35))' }} />
          {ticks}
          <circle cx={dx} cy={dy} r="21" fill="#fff" stroke={ok ? '#12b76a' : '#ff2d78'} strokeWidth="6"
            style={{ transition: 'all .18s cubic-bezier(.22,1,.36,1)', filter: 'drop-shadow(0 8px 18px rgba(19,26,46,.35))' }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="text-center px-8">
            <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-extrabold"
              style={{ background: ok ? '#d1fae5' : value > safeMax ? '#fee2e2' : '#cffafe', color: statusColour }}>
              {value > safeMax ? <Flame size={15} /> : <Snowflake size={15} />} {status}
            </span>
            <span className="block text-[64px] sm:text-[76px] leading-none font-extrabold tabular-nums mt-2"
              style={{ color: ok ? 'var(--fl-ink)' : statusColour, letterSpacing: '-0.03em' }}>
              {value.toFixed(1)}°
            </span>
            <span className="block text-sm font-bold mt-1.5" style={{ color: 'var(--fl-muted)' }}>
              Safe {safeMin}–{safeMax}°C · drag dot
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 -mt-3">
        <button type="button" aria-label="Decrease temperature by 0.1 degrees" onClick={() => set(value - 0.1)}
          className="grid place-items-center w-14 h-14 shrink-0 rounded-full bg-white font-extrabold focus-visible:outline-2"
          style={{ border: '2px solid var(--fl-border)', color: 'var(--fl-ink)', boxShadow: '0 8px 20px rgba(19,26,46,.12)' }}>
          <Minus size={26} strokeWidth={3} />
        </button>
      <button type="button" onClick={onSave}
        className="kaio-gauge-save flex-1 min-h-[64px] rounded-full flex items-center justify-center gap-2 text-[19px] font-extrabold text-white focus-visible:outline-2"
        style={{ boxShadow: '0 12px 28px rgba(255,45,120,.38)' }}>
        <Check size={22} strokeWidth={3} /> Save {value.toFixed(1)}°
      </button>
        <button type="button" aria-label="Increase temperature by 0.1 degrees" onClick={() => set(value + 0.1)}
          className="kaio-gauge-plus grid place-items-center w-14 h-14 shrink-0 rounded-full text-white font-extrabold focus-visible:outline-2"
          style={{ boxShadow: '0 8px 20px rgba(0,194,232,.35)' }}>
          <Plus size={26} strokeWidth={3} />
        </button>
      </div>
    </div>
  );
}
