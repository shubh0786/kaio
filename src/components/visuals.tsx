import { useId, type ReactNode } from 'react';
import '../styles/visuals.css';

/* ============================================================
   Kaio graphical visuals — inline SVG illustration components.
   No external assets; deep navy / teal→cyan palette matching
   the features-video mocks. Everything decorative is
   aria-hidden; meaningful values stay in surrounding text.
   Animation lives in src/styles/visuals.css (transform/opacity
   only, prefers-reduced-motion safe).
   ============================================================ */

export type VisualTone = 'good' | 'warn' | 'bad' | 'neutral';
export type EmptySceneVariant = 'clipboard' | 'fridge' | 'shield' | 'chart';

const TONE_COLOUR: Record<VisualTone, string> = {
  good: '#22c55e',
  warn: '#f59e0b',
  bad: '#ef4444',
  neutral: '#14b8a6',
};

const clampPct = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

/** Slow-drifting teal/cyan gradient glow blobs behind a page header. */
export function GlowBackdrop({
  tone = 'neutral',
  className = '',
}: {
  tone?: VisualTone;
  className?: string;
}) {
  return (
    <div className={`kv-glow-backdrop ${className}`} data-tone={tone} aria-hidden="true">
      <span className="kv-glow-blob kv-glow-blob-a" />
      <span className="kv-glow-blob kv-glow-blob-b" />
    </div>
  );
}

/**
 * Compliance ring — same construction as Staff mode's SunRing
 * (which renders correctly): solid tone arc, dasharray maths in
 * px space, explicit square sizing. No gradient, halo or filter:
 * those filled the whole box orange on Today. Container is hard-
 * capped so no stylesheet rule can stretch it viewport-tall.
 */
export function ComplianceRing({
  pct,
  tone = 'neutral',
  size = 132,
  strokeWidth = 11,
  children,
}: {
  pct: number;
  tone?: VisualTone;
  size?: number;
  strokeWidth?: number;
  children?: ReactNode;
}) {
  const value = clampPct(pct);
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const colour = tone === 'warn' ? '#f59e0b' : TONE_COLOUR[tone];
  return (
    <div
      className="kv-ring"
      data-tone={tone}
      style={{
        position: 'relative',
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        maxWidth: size,
        maxHeight: size,
        aspectRatio: '1 / 1',
        flexShrink: 0,
        background: 'transparent',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        focusable="false"
        style={{
          display: 'block',
          width: size,
          height: size,
          maxWidth: size,
          maxHeight: size,
          background: 'transparent',
          transform: 'rotate(-90deg)',
        }}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={strokeWidth} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={colour} strokeWidth={strokeWidth} strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (value / 100) * c}
          style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      {children != null && (
        <div
          className="kv-ring-centre"
          style={{
            position: 'absolute', inset: 0,
            display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: 2,
            textAlign: 'center', pointerEvents: 'none',
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Animated-draw sparkline from plain data points (any scale —
 * normalised internally). Renders nothing for <2 usable points,
 * so callers can pass sparse real data safely.
 */
export function Sparkline({
  points,
  tone = 'neutral',
  width = 128,
  height = 38,
  label,
}: {
  points: number[];
  tone?: VisualTone;
  width?: number;
  height?: number;
  /** Accessible description; omit when adjacent text already says it. */
  label?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const data = points.filter((p) => Number.isFinite(p));
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pad = 4;
  const coords = data.map((p, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((p - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${height} L${coords[0][0].toFixed(1)},${height} Z`;
  const [lastX, lastY] = coords[coords.length - 1];
  const colour = TONE_COLOUR[tone];
  return (
    <svg
      className="kv-spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={`kv-spark-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={colour} stopOpacity="0.34" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="kv-spark-area" d={area} fill={`url(#kv-spark-${uid})`} />
      <path
        className="kv-spark-line"
        d={line}
        stroke={colour}
        strokeWidth="2.5"
        pathLength={100}
      />
      <circle className="kv-spark-dot" cx={lastX} cy={lastY} r="3.6" fill={colour} stroke="var(--bg-card)" strokeWidth="1.6" />
    </svg>
  );
}

/**
 * Illustrated fridge/freezer: gradient body, stocked shelves,
 * temperature pill, status-coloured glowing dot and cold-vapour
 * wisps, with a gentle idle float. Decorative.
 */
export function FridgeIllustration({
  status = 'good',
  size = 96,
  className = '',
}: {
  status?: VisualTone;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const colour = TONE_COLOUR[status];
  return (
    <svg
      className={`kv-illustration kv-float ${className}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`kv-fridge-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#123a5c" />
          <stop offset="55%" stopColor="#0a2542" />
          <stop offset="100%" stopColor="#061a30" />
        </linearGradient>
        <linearGradient id={`kv-fridge-door-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(94,234,212,0.20)" />
          <stop offset="100%" stopColor="rgba(34,211,238,0.05)" />
        </linearGradient>
        <radialGradient id={`kv-fridge-glow-${uid}`} cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor={colour} stopOpacity="0.28" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="60" cy="58" r="52" fill={`url(#kv-fridge-glow-${uid})`} />
      <ellipse cx="60" cy="108" rx="30" ry="5" fill="rgba(4,16,31,0.35)" />

      {/* cold vapour wisps */}
      <g fill="none" stroke="#7dd3fc" strokeWidth="2.4" strokeLinecap="round">
        <path className="kv-vapour" d="M44 16c-3-4 3-6 0-10" />
        <path className="kv-vapour kv-vapour-2" d="M60 14c-3-4 3-6 0-10" />
        <path className="kv-vapour kv-vapour-3" d="M76 16c-3-4 3-6 0-10" />
      </g>

      {/* body */}
      <rect x="34" y="18" width="52" height="88" rx="10" fill={`url(#kv-fridge-${uid})`} stroke="rgba(94,234,212,0.45)" strokeWidth="1.6" />
      <rect x="34" y="18" width="52" height="88" rx="10" fill={`url(#kv-fridge-door-${uid})`} />
      {/* freezer / fridge split + handles */}
      <line x1="34" y1="48" x2="86" y2="48" stroke="rgba(94,234,212,0.4)" strokeWidth="1.6" />
      <rect x="78" y="28" width="3.4" height="13" rx="1.7" fill="#5eead4" opacity="0.85" />
      <rect x="78" y="54" width="3.4" height="20" rx="1.7" fill="#5eead4" opacity="0.85" />

      {/* stocked shelves (seen through the glassy door) */}
      <g opacity="0.9">
        <line x1="41" y1="70" x2="72" y2="70" stroke="rgba(148,197,255,0.35)" strokeWidth="1.6" />
        <line x1="41" y1="88" x2="72" y2="88" stroke="rgba(148,197,255,0.35)" strokeWidth="1.6" />
        <rect x="44" y="59" width="7" height="11" rx="2" fill="#14b8a6" />
        <rect x="54" y="62" width="6" height="8" rx="2" fill="#fbbf24" />
        <circle cx="67" cy="65" r="4.4" fill="#22d3ee" />
        <rect x="44" y="78" width="6" height="10" rx="2" fill="#38bdf8" />
        <rect x="53" y="80" width="8" height="8" rx="2" fill="#22c55e" />
        <circle cx="68" cy="83" r="4" fill="#f59e0b" />
        <rect x="44" y="95" width="24" height="6" rx="3" fill="rgba(20,184,166,0.4)" />
      </g>

      {/* temperature pill */}
      <rect x="42" y="26" width="24" height="13" rx="6.5" fill="rgba(4,16,31,0.72)" stroke="rgba(94,234,212,0.5)" />
      <g stroke="#7dd3fc" strokeWidth="1.5" strokeLinecap="round">
        <path d="M50 29.5v6M47.4 31l5.2 3M52.6 31l-5.2 3" />
      </g>
      <circle cx="60" cy="32.5" r="2.1" fill="none" stroke="#7dd3fc" strokeWidth="1.3" />

      {/* status light */}
      <circle cx="79" cy="98" r="7" fill={colour} opacity="0.22" />
      <circle className="kv-status-dot" cx="79" cy="98" r="3.4" fill={colour} />
    </svg>
  );
}

function SceneShell({ uid, children }: { uid: string; children: ReactNode }) {
  return (
    <>
      <defs>
        <radialGradient id={`kv-scene-bg-${uid}`} cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="rgba(34,211,238,0.22)" />
          <stop offset="62%" stopColor="rgba(20,184,166,0.10)" />
          <stop offset="100%" stopColor="rgba(20,184,166,0)" />
        </radialGradient>
        <linearGradient id={`kv-scene-grad-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0d9488" />
          <stop offset="55%" stopColor="#14b8a6" />
          <stop offset="100%" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <circle cx="80" cy="66" r="58" fill={`url(#kv-scene-bg-${uid})`} />
      <circle
        className="kv-scene-orbit"
        cx="80" cy="66" r="52" fill="none"
        stroke="rgba(94,234,212,0.4)" strokeWidth="1.6"
        strokeDasharray="2 7" strokeLinecap="round"
      />
      <g fill="#fbbf24">
        <path className="kv-scene-sparkle" d="M34 34l1.8 4.6L40.4 40l-4.6 1.8L34 46.4l-1.8-4.6L27.6 40l4.6-1.4z" />
        <path className="kv-scene-sparkle kv-scene-sparkle-2" d="M126 88l1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6-3.6-1.4 3.6-1.4z" />
      </g>
      {children}
    </>
  );
}

/**
 * Illustrated empty-state scenes. Decorative — the EmptyState
 * title/description next to it carries the meaning.
 */
export function EmptyStateScene({
  variant = 'clipboard',
  size = 148,
}: {
  variant?: EmptySceneVariant;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');
  if (variant === 'fridge') {
    return (
      <svg className="kv-illustration kv-empty-scene" width={size} height={size * 0.82} viewBox="0 0 160 132" aria-hidden="true" focusable="false">
        <SceneShell uid={uid}>
          <g transform="translate(35,16) scale(0.75)">
            <FridgeIllustration status="neutral" size={120} />
          </g>
        </SceneShell>
      </svg>
    );
  }
  return (
    <svg className="kv-illustration kv-empty-scene" width={size} height={size * 0.82} viewBox="0 0 160 132" aria-hidden="true" focusable="false">
      <SceneShell uid={uid}>
        {variant === 'clipboard' && (
          <g className="kv-float">
            <rect x="52" y="26" width="56" height="76" rx="9" fill="#0a2542" stroke="rgba(94,234,212,0.5)" strokeWidth="1.8" />
            <rect x="52" y="26" width="56" height="76" rx="9" fill="rgba(34,211,238,0.07)" />
            <rect x="68" y="19" width="24" height="13" rx="6" fill={`url(#kv-scene-grad-${uid})`} />
            <circle cx="80" cy="25.5" r="3" fill="#04101f" opacity="0.55" />
            <g stroke="rgba(148,197,255,0.55)" strokeWidth="3.4" strokeLinecap="round">
              <line x1="63" y1="46" x2="97" y2="46" />
              <line x1="63" y1="57" x2="88" y2="57" />
            </g>
            <circle cx="80" cy="83" r="14" fill="rgba(34,197,94,0.16)" stroke="#22c55e" strokeWidth="2" />
            <path
              className="kv-scene-check"
              d="M72.5 83.5l5.2 5.2L88 78"
              fill="none" stroke="#22c55e" strokeWidth="3.4"
              strokeLinecap="round" strokeLinejoin="round" pathLength={100}
            />
          </g>
        )}
        {variant === 'shield' && (
          <g className="kv-float">
            <path
              d="M80 24l30 10v26c0 22-13 36-30 44C63 96 50 82 50 60V34z"
              fill="#0a2542" stroke="rgba(94,234,212,0.55)" strokeWidth="1.8" strokeLinejoin="round"
            />
            <path
              d="M80 24l30 10v26c0 22-13 36-30 44C63 96 50 82 50 60V34z"
              fill="rgba(34,211,238,0.08)"
            />
            <path
              d="M80 33l21 7v20c0 16-9.5 26.5-21 33C68.5 86.5 59 76 59 60V40z"
              fill="none" stroke={`url(#kv-scene-grad-${uid})`} strokeWidth="2.2" strokeLinejoin="round" opacity="0.85"
            />
            <path
              className="kv-scene-check"
              d="M68 64l8.5 8.5L93 55"
              fill="none" stroke="#5eead4" strokeWidth="4.4"
              strokeLinecap="round" strokeLinejoin="round" pathLength={100}
            />
          </g>
        )}
        {variant === 'chart' && (
          <g>
            <rect x="44" y="28" width="72" height="72" rx="10" fill="#0a2542" stroke="rgba(94,234,212,0.5)" strokeWidth="1.8" />
            <rect x="44" y="28" width="72" height="72" rx="10" fill="rgba(34,211,238,0.07)" />
            <g>
              <rect className="kv-scene-bar" x="56" y="72" width="9" height="18" rx="3" fill="#0d9488" />
              <rect className="kv-scene-bar kv-scene-bar-2" x="70" y="62" width="9" height="28" rx="3" fill="#14b8a6" />
              <rect className="kv-scene-bar kv-scene-bar-3" x="84" y="68" width="9" height="22" rx="3" fill="#2dd4bf" />
              <rect className="kv-scene-bar kv-scene-bar-4" x="98" y="50" width="9" height="40" rx="3" fill="#22d3ee" />
            </g>
            <path
              className="kv-scene-check"
              d="M56 66l16-10 13 6 20-16"
              fill="none" stroke="#fbbf24" strokeWidth="3.2"
              strokeLinecap="round" strokeLinejoin="round" pathLength={100}
            />
            <circle className="kv-spark-dot" cx="105" cy="46" r="4" fill="#fbbf24" stroke="#04101f" strokeWidth="1.6" />
          </g>
        )}
      </SceneShell>
    </svg>
  );
}
