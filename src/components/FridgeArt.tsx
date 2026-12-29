import type { CSSProperties } from 'react';

/**
 * Pale display-fridge illustration for the new-design guided temperature
 * step (video f06). Realistic-ish rather than cartoon line-icons: a
 * white/pale-lime cabinet, header panel with a small temperature display,
 * glass door over three shelves of milk bottles and cartons, a vent
 * grille at the base, and a floating temperature tag chip overlapping
 * the door. Flat fills in the video palette, thin soft strokes — no
 * photo, no heavy green outlines. Key this component by unit id at the
 * call site: remounting replays the slide/pop entrance, so moving
 * fridge-to-fridge reads as the next fridge sliding in. Reduced-motion
 * users get a still illustration.
 */
export default function FridgeArt({
  name,
  tempLabel,
  tone = 'pass',
  freezer = false,
  className = '',
  style,
}: {
  /** Unit name, used for the accessible label. */
  name?: string;
  /** Tag text, e.g. "3.4 °C" or "0–5 °C". Omit to hide the tag. */
  tempLabel?: string;
  /** pass = lime tag, fail = red tag, neutral = white tag. */
  tone?: 'pass' | 'fail' | 'neutral';
  /** Freezer units get frosted boxes instead of fresh-food shelves. */
  freezer?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const tagStroke = tone === 'fail' ? '#dc2626' : '#404040';
  const tagText = tone === 'fail' ? '#b91c1c' : '#262626';
  const label = name
    ? `${name} illustration${tempLabel ? `, ${tempLabel}` : ''}`
    : 'Fridge illustration';
  // Small header display repeats the tag's number, like the video fridge.
  const displayLabel = tempLabel?.replace(' °C', '°');

  /* One milk bottle: soft white body, pale cap, faint label band and a
   * glass highlight. Shelves are rows of these at slightly varied fills
   * so the cabinet reads stocked, not iconographic. */
  const bottle = (x: number, y: number, fill: string, delay: number) => (
    <g key={`${x}-${y}`} className="fl-fridge-item" style={{ animationDelay: `${delay}ms` }}>
      <rect x={x + 6} y={y} width="10" height="7" rx="2" fill="#e7e5e4" />
      <path
        d={`M${x + 5} ${y + 7} h12 l4 7 v30 a4 4 0 0 1 -4 4 h-12 a4 4 0 0 1 -4 -4 v-30 z`}
        fill={fill} stroke="#e7e5e4" strokeWidth="1.4"
      />
      <rect x={x + 1} y={y + 28} width="20" height="9" fill="#f0efed" opacity="0.85" />
      <line x1={x + 5} y1={y + 16} x2={x + 5} y2={y + 42} stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" opacity="0.9" />
    </g>
  );
  const carton = (x: number, y: number, fill: string, delay: number) => (
    <g key={`${x}-${y}`} className="fl-fridge-item" style={{ animationDelay: `${delay}ms` }}>
      <path d={`M${x} ${y + 12} l11 -12 l11 12 v36 h-22 z`} fill={fill} stroke="#e7e5e4" strokeWidth="1.4" />
      <line x1={x} y1={y + 24} x2={x + 22} y2={y + 24} stroke="#e7e5e4" strokeWidth="2" />
      <line x1={x + 4} y1={y + 16} x2={x + 4} y2={y + 44} stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
    </g>
  );
  const shelf = (y: number) => (
    <g key={y} aria-hidden="true">
      <rect x="66" y={y} width="128" height="4" rx="2" fill="#ffffff" stroke="#e7e5e4" strokeWidth="1" />
      <rect x="66" y={y + 4} width="128" height="5" fill="#f5f5f4" opacity="0.7" />
    </g>
  );

  return (
    <span className={`fl-fridge-art ${className}`} style={{ display: 'block', ...style }}>
      <style>{`
        @keyframes fl-fridge-in {
          from { opacity: 0; transform: translateX(24px) scale(0.96); }
          60% { opacity: 1; transform: translateX(-3px) scale(1.01); }
          to { opacity: 1; transform: translateX(0) scale(1); }
        }
        @keyframes fl-fridge-pop {
          from { opacity: 0; transform: translateY(6px) scale(0.92); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .fl-fridge-art { animation: fl-fridge-in 0.45s cubic-bezier(0.22, 1, 0.36, 1) both; }
        .fl-fridge-art .fl-fridge-item {
          transform-box: fill-box; transform-origin: center;
          animation: fl-fridge-pop 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @media (prefers-reduced-motion: reduce) {
          .fl-fridge-art, .fl-fridge-art .fl-fridge-item { animation: none; }
        }
      `}</style>
      <svg
        viewBox="0 0 260 330"
        role="img"
        aria-label={label}
        style={{ display: 'block', width: '100%', height: 'auto', maxHeight: '100%' }}
      >
        {/* Floor shadow */}
        <ellipse cx="130" cy="314" rx="88" ry="9" fill="#f5f5f4" />
        {/* Cabinet */}
        <rect x="54" y="14" width="152" height="292" rx="14" fill="#ffffff" stroke="#e7e5e4" strokeWidth="2" />
        <rect x="54" y="14" width="152" height="292" rx="14" fill="none" stroke="#fafaf9" strokeWidth="6" opacity="0.6" />
        {/* Header panel with small temperature display */}
        <rect x="64" y="24" width="132" height="30" rx="8" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="1.4" />
        <line x1="76" y1="39" x2="104" y2="39" stroke="#d6d3d1" strokeWidth="3" strokeLinecap="round" />
        {displayLabel && (
          <g aria-hidden="true">
            <rect x="146" y="30" width="42" height="18" rx="5" fill="#f0efed" />
            <text x="167" y="43" textAnchor="middle" fontSize="11" fontWeight="800" fill="#262626" fontFamily="inherit">
              {displayLabel}
            </text>
          </g>
        )}
        {/* Glass door + stocked interior */}
        <rect x="64" y="62" width="132" height="196" rx="9" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="1.6" />
        {freezer ? (
          <g aria-hidden="true">
            {/* Frosted boxes on shelves */}
            {shelf(124)}{shelf(186)}{shelf(248)}
            <g className="fl-fridge-item" style={{ animationDelay: '90ms' }}>
              <rect x="76" y="88" width="42" height="34" rx="5" fill="#ffffff" stroke="#e7e5e4" strokeWidth="1.4" />
              <rect x="128" y="94" width="52" height="28" rx="5" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="1.4" />
              <line x1="76" y1="100" x2="118" y2="100" stroke="#e7e5e4" strokeWidth="2" />
              <line x1="128" y1="105" x2="180" y2="105" stroke="#e7e5e4" strokeWidth="2" />
            </g>
            <g className="fl-fridge-item" style={{ animationDelay: '150ms' }}>
              <rect x="80" y="148" width="48" height="36" rx="5" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="1.4" />
              <rect x="138" y="154" width="42" height="30" rx="5" fill="#ffffff" stroke="#e7e5e4" strokeWidth="1.4" />
              <line x1="80" y1="161" x2="128" y2="161" stroke="#e7e5e4" strokeWidth="2" />
            </g>
            {/* Snowflake, bottom shelf */}
            <g className="fl-fridge-item" style={{ animationDelay: '210ms' }} stroke="#a8a29e" strokeWidth="2.6" strokeLinecap="round">
              <line x1="104" y1="202" x2="104" y2="240" />
              <line x1="88" y1="211" x2="120" y2="231" />
              <line x1="120" y1="211" x2="88" y2="231" />
              <circle cx="104" cy="221" r="3.5" fill="#404040" stroke="none" />
            </g>
            <rect x="138" y="208" width="44" height="38" rx="5" fill="#ffffff" stroke="#e7e5e4" strokeWidth="1.4" />
          </g>
        ) : (
          <g aria-hidden="true">
            {shelf(124)}{shelf(186)}{shelf(248)}
            {/* Top shelf: milk bottles */}
            {bottle(74, 76, '#ffffff', 90)}
            {bottle(104, 76, '#fafaf9', 120)}
            {bottle(134, 76, '#ffffff', 150)}
            {carton(164, 76, '#fafaf9', 180)}
            {/* Middle shelf */}
            {carton(74, 138, '#ffffff', 150)}
            {bottle(104, 138, '#ffffff', 180)}
            {bottle(134, 138, '#fafaf9', 210)}
            {bottle(164, 138, '#ffffff', 240)}
            {/* Bottom shelf */}
            {bottle(74, 200, '#fafaf9', 210)}
            {bottle(104, 200, '#ffffff', 240)}
            {carton(134, 200, '#ffffff', 270)}
            {carton(164, 200, '#fafaf9', 300)}
          </g>
        )}
        {/* Glass sheen + door handle */}
        <path d="M78 62 L118 62 L88 258 L64 258 L64 92 Z" fill="#ffffff" opacity="0.28" aria-hidden="true" />
        <rect x="64" y="62" width="132" height="196" rx="9" fill="none" stroke="#e7e5e4" strokeWidth="1.6" />
        <line x1="188" y1="86" x2="188" y2="150" stroke="#d6d3d1" strokeWidth="4" strokeLinecap="round" />
        {/* Base vent grille */}
        <rect x="64" y="266" width="132" height="30" rx="8" fill="#fafaf9" stroke="#e7e5e4" strokeWidth="1.4" />
        <g stroke="#e7e5e4" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <line x1="78" y1="274" x2="182" y2="274" />
          <line x1="78" y1="281" x2="182" y2="281" />
          <line x1="78" y1="288" x2="182" y2="288" />
        </g>
        {/* Feet */}
        <line x1="80" y1="306" x2="80" y2="312" stroke="#d6d3d1" strokeWidth="5" strokeLinecap="round" />
        <line x1="180" y1="306" x2="180" y2="312" stroke="#d6d3d1" strokeWidth="5" strokeLinecap="round" />

        {/* Floating temperature tag overlapping the door's top-right */}
        {tempLabel && (
          <g className="fl-fridge-item" style={{ animationDelay: '260ms' }}>
            <rect x="172" y="76" width="76" height="38" rx="12" fill="#262626" opacity="0.12" />
            <rect x="170" y="72" width="76" height="38" rx="12" fill="#ffffff" stroke={tagStroke} strokeWidth="2" />
            <text
              x="208" y="97" textAnchor="middle"
              fontSize={tempLabel.length > 7 ? 14 : 17} fontWeight="800" fill={tagText}
              fontFamily="inherit"
            >
              {tempLabel}
            </text>
          </g>
        )}
      </svg>
    </span>
  );
}
