import { useEffect, useState, useSyncExternalStore } from 'react';
import { ListChecks, Thermometer, Sparkles, SprayCan } from 'lucide-react';

/**
 * Premium Apple-style activity rings for the manager dashboard.
 * Gradient rings with glow, staggered sweep-in, count-up centre,
 * glass legend rows. Staff screens never see this.
 */
export interface RingsProps {
  checksPct: number;
  checksDone: number;
  checksTotal: number;
  tempsPct: number;
  tempsDone: number;
  tempsTotal: number;
  cleaningPct: number;
  cleaningDone: number;
  cleaningTotal: number;
  overdue: number;
  critical: number;
  remainingText: string;
  closedToday: boolean;
}

const RINGS = [
  { key: 'checks', label: 'Checks', icon: ListChecks, from: '#ff2d78', to: '#ff7a18', glow: 'rgba(255,45,120,.55)' },
  { key: 'cleaning', label: 'Cleaning', icon: SprayCan, from: '#12b76a', to: '#a6e22e', glow: 'rgba(18,183,106,.5)' },
  { key: 'temps', label: 'Temperatures', icon: Thermometer, from: '#00c2e8', to: '#38bdf8', glow: 'rgba(0,194,232,.5)' },
] as const;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener('change', onStoreChange);
  return () => mq.removeEventListener('change', onStoreChange);
}

function reducedMotionSnapshot(): boolean {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function useCountUp(target: number, run: boolean) {
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    reducedMotionSnapshot,
    () => false,
  );
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!run || reducedMotion) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1100);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run, reducedMotion]);
  // Reduced motion: show the final value directly, no count-up.
  return run && reducedMotion ? target : value;
}

export default function ActivityRings(p: RingsProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const pcts = [p.closedToday ? 100 : p.checksPct, p.cleaningPct, p.tempsPct];
  const overall = p.closedToday
    ? 100
    : Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
  const shown = useCountUp(overall, mounted);

  const headline = p.closedToday
    ? 'Closed today — rings paused'
    : overall >= 100
      ? 'All rings closed. Beautiful day.'
      : overall >= 75
        ? 'Almost there — nearly closed'
        : overall >= 40
          ? 'Good progress, keep going'
          : 'Let’s close those rings';

  const values = [
    p.closedToday ? 'Paused today' : `${p.checksDone} of ${p.checksTotal} done`,
    p.cleaningTotal ? `${p.cleaningDone} of ${p.cleaningTotal} done` : 'No cleaning due',
    p.tempsTotal ? `${p.tempsDone} of ${p.tempsTotal} recorded` : 'No fridges set up yet',
  ];

  const SIZE = 236;
  const C = SIZE / 2;
  const radii = [102, 76, 50];
  const STROKE = 19;

  return (
    <section
      aria-label="Activity rings"
      className="kaio-rings relative mt-6 overflow-hidden rounded-[28px] p-5 text-white md:p-7"
      style={{
        background:
          'radial-gradient(420px 260px at 12% -10%, rgba(255,45,120,.28), transparent 60%),' +
          'radial-gradient(420px 280px at 105% 115%, rgba(0,194,232,.22), transparent 60%),' +
          'radial-gradient(360px 240px at 85% -20%, rgba(18,183,106,.16), transparent 60%),' +
          'linear-gradient(150deg, #131a2e 0%, #0a0f1e 55%, #070b16 100%)',
        border: '1px solid rgba(255,255,255,.09)',
        boxShadow: '0 24px 50px -18px rgba(7,11,22,.55), inset 0 1px 0 rgba(255,255,255,.08)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[.18em] text-white/45">
            Today&rsquo;s rings
          </p>
          <h2 className="mt-1 text-[20px] font-extrabold leading-tight tracking-tight md:text-[22px]">
            {headline}
          </h2>
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold"
          style={{
            background: overall >= 100 ? 'rgba(18,183,106,.18)' : 'rgba(255,255,255,.08)',
            color: overall >= 100 ? '#6ee7b7' : 'rgba(255,255,255,.75)',
            border: '1px solid rgba(255,255,255,.1)',
          }}
        >
          <Sparkles size={13} aria-hidden="true" />
          {p.closedToday ? 'Paused' : `${overall}% overall`}
        </span>
      </div>

      <div className="mt-4 flex flex-col items-center gap-5 min-[680px]:flex-row min-[680px]:gap-8">
        <div
          className="relative shrink-0"
          style={{ width: SIZE, height: SIZE }}
          role="img"
          aria-label={`Checks ${pcts[0]} percent, temperatures ${pcts[1]} percent, verifier ${pcts[2]} percent`}
        >
          <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
            <defs>
              {RINGS.map((r) => (
                <linearGradient key={r.key} id={`ring-${r.key}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={r.from} />
                  <stop offset="100%" stopColor={r.to} />
                </linearGradient>
              ))}
            </defs>
            {RINGS.map((ring, i) => {
              const radius = radii[i];
              const circ = 2 * Math.PI * radius;
              const pct = Math.min(100, Math.max(0, pcts[i]));
              const filled = mounted ? pct : 0;
              // End-cap dot position (start at top, sweep clockwise).
              const angle = (pct / 100) * Math.PI * 2 - Math.PI / 2;
              const dotX = C + radius * Math.cos(angle);
              const dotY = C + radius * Math.sin(angle);
              return (
                <g key={ring.key}>
                  <circle
                    cx={C} cy={C} r={radius} fill="none"
                    stroke="rgba(255,255,255,.07)" strokeWidth={STROKE}
                  />
                  <circle
                    cx={C} cy={C} r={radius} fill="none"
                    stroke={`url(#ring-${ring.key})`} strokeWidth={STROKE}
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={circ - (filled / 100) * circ}
                    transform={`rotate(-90 ${C} ${C})`}
                    style={{
                      transition: `stroke-dashoffset 1.15s cubic-bezier(.22,1,.36,1) ${i * 0.14}s`,
                      filter: `drop-shadow(0 0 7px ${ring.glow})`,
                      opacity: pct === 0 && mounted ? 0 : 1,
                    }}
                  />
                  {pct > 2 && pct < 100 && (
                    <circle
                      cx={dotX} cy={dotY} r={STROKE / 2 - 1.5}
                      fill={ring.to}
                      style={{
                        opacity: mounted ? 1 : 0,
                        transition: `opacity .4s ease ${0.75 + i * 0.14}s`,
                        filter: `drop-shadow(0 0 5px ${ring.glow})`,
                      }}
                    />
                  )}
                </g>
              );
            })}
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <div
                className="text-[40px] font-extrabold leading-none tracking-tight"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {p.closedToday ? '—' : `${shown}%`}
              </div>
              <div className="mt-1.5 text-[10px] font-extrabold uppercase tracking-[.22em] text-white/45">
                Overall
              </div>
            </div>
          </div>
        </div>

        <div className="w-full min-w-0 flex-1 space-y-2.5">
          {RINGS.map((ring, i) => {
            const Icon = ring.icon;
            const pct = Math.min(100, Math.max(0, pcts[i]));
            return (
              <div
                key={ring.key}
                className="rounded-2xl px-4 py-3"
                style={{
                  background: 'rgba(255,255,255,.055)',
                  border: '1px solid rgba(255,255,255,.07)',
                }}
              >
                <div className="flex items-center gap-3">
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                    style={{
                      background: `linear-gradient(140deg, ${ring.from}, ${ring.to})`,
                      boxShadow: `0 6px 14px -6px ${ring.glow}`,
                    }}
                    aria-hidden="true"
                  >
                    <Icon size={17} strokeWidth={2.4} color="#fff" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold leading-tight">{ring.label}</p>
                    <p className="truncate text-[12.5px] leading-tight text-white/55">{values[i]}</p>
                  </div>
                  <p
                    className="shrink-0 text-[24px] font-extrabold leading-none tracking-tight"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {pct}
                    <span className="text-[13px] font-bold text-white/40">%</span>
                  </p>
                </div>
                <div
                  className="mt-2.5 h-[5px] overflow-hidden rounded-full"
                  style={{ background: 'rgba(255,255,255,.09)' }}
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: mounted ? `${pct}%` : '0%',
                      background: `linear-gradient(90deg, ${ring.from}, ${ring.to})`,
                      transition: `width 1.15s cubic-bezier(.22,1,.36,1) ${i * 0.14}s`,
                    }}
                  />
                </div>
              </div>
            );
          })}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pt-1 text-[12.5px] font-medium text-white/55">
            {p.overdue > 0 && (
              <span className="inline-flex items-center gap-1.5 font-bold text-rose-300">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" aria-hidden="true" />
                {p.overdue} overdue
              </span>
            )}
            <span>{p.remainingText}</span>
            {p.critical > 0 && <span className="font-bold text-amber-300">· {p.critical} critical</span>}
          </p>
        </div>
      </div>
    </section>
  );
}
