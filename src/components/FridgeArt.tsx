import type { CSSProperties } from 'react';

/**
 * Flat-lime fridge illustration for the new-design guided temperature
 * step (Track B). Pure SVG line art in the video palette — pale lime
 * fill, lime-deep strokes, one lime temperature tag — no photo, no
 * gradient. Key this component by unit id at the call site: remounting
 * replays the slide/pop entrance, so moving fridge-to-fridge in guided
 * checks reads as the next fridge sliding in (the transition Shubh
 * liked in the mock). Reduced-motion users get a still illustration.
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
  /** Tag text, e.g. "3.4°C" or "0–5°C". Omit to hide the tag. */
  tempLabel?: string;
  /** pass = lime tag, fail = red tag, neutral = white tag. */
  tone?: 'pass' | 'fail' | 'neutral';
  /** Freezer units get a snowflake instead of fresh-food shelves. */
  freezer?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const tagFill = tone === 'fail' ? '#dc2626' : tone === 'neutral' ? '#ffffff' : '#a3e635';
  const tagText = tone === 'fail' ? '#ffffff' : '#101410';
  const label = name
    ? `${name} illustration${tempLabel ? `, ${tempLabel}` : ''}`
    : 'Fridge illustration';

  return (
    <span className={`fl-fridge-art ${className}`} style={{ display: 'block', ...style }}>
      <style>{`
        @keyframes fl-fridge-in {
          from { opacity: 0; transform: translateX(24px) scale(0.96); }
          60% { opacity: 1; transform: translateX(-3px) scale(1.01); }
          to { opacity: 1; transform: translateX(0) scale(1); }
        }
        @keyframes fl-fridge-pop {
          from { opacity: 0; transform: translateY(6px) scale(0.85); }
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
        viewBox="0 0 260 310"
        role="img"
        aria-label={label}
        style={{ display: 'block', width: '100%', height: 'auto', maxHeight: '100%' }}
      >
        {/* Floor shadow */}
        <ellipse cx="130" cy="292" rx="86" ry="10" fill="#ecfccb" />
        {/* Cold wisps */}
        <g fill="none" stroke="#bef264" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
          <path d="M34 96c-8 10 8 16 0 28" />
          <path d="M226 120c8 10-8 16 0 28" />
          <path d="M40 196c-7 9 7 14 0 24" />
        </g>
        {/* Body */}
        <rect x="62" y="16" width="136" height="268" rx="20" fill="#f7fee7" stroke="#65a30d" strokeWidth="3" />
        <rect x="74" y="28" width="112" height="244" rx="13" fill="#ffffff" stroke="#d9f99d" strokeWidth="2" />
        {/* Door split + handles */}
        <line x1="74" y1="104" x2="186" y2="104" stroke="#d9f99d" strokeWidth="2" />
        <line x1="176" y1="58" x2="176" y2="88" stroke="#3f6212" strokeWidth="5" strokeLinecap="round" />
        <line x1="176" y1="120" x2="176" y2="162" stroke="#3f6212" strokeWidth="5" strokeLinecap="round" />
        {/* Feet */}
        <line x1="86" y1="284" x2="86" y2="292" stroke="#65a30d" strokeWidth="5" strokeLinecap="round" />
        <line x1="174" y1="284" x2="174" y2="292" stroke="#65a30d" strokeWidth="5" strokeLinecap="round" />

        {freezer ? (
          <g aria-hidden="true">
            {/* Snowflake, top compartment */}
            <g className="fl-fridge-item" style={{ animationDelay: '90ms' }} stroke="#65a30d" strokeWidth="3" strokeLinecap="round">
              <line x1="118" y1="44" x2="118" y2="84" />
              <line x1="101" y1="54" x2="135" y2="74" />
              <line x1="135" y1="54" x2="101" y2="74" />
              <circle cx="118" cy="64" r="4" fill="#a3e635" stroke="none" />
            </g>
            {/* Frozen boxes on shelves */}
            <line x1="82" y1="176" x2="178" y2="176" stroke="#d9f99d" strokeWidth="2" />
            <line x1="82" y1="232" x2="178" y2="232" stroke="#d9f99d" strokeWidth="2" />
            <g className="fl-fridge-item" style={{ animationDelay: '150ms' }}>
              <rect x="92" y="140" width="34" height="34" rx="6" fill="#ecfccb" stroke="#65a30d" strokeWidth="2.5" />
              <rect x="134" y="148" width="30" height="26" rx="6" fill="#ffffff" stroke="#65a30d" strokeWidth="2.5" />
            </g>
            <g className="fl-fridge-item" style={{ animationDelay: '210ms' }}>
              <rect x="94" y="200" width="30" height="30" rx="6" fill="#ffffff" stroke="#65a30d" strokeWidth="2.5" />
              <rect x="132" y="196" width="34" height="34" rx="6" fill="#ecfccb" stroke="#65a30d" strokeWidth="2.5" />
            </g>
          </g>
        ) : (
          <g aria-hidden="true">
            {/* Top shelf: jars */}
            <g className="fl-fridge-item" style={{ animationDelay: '90ms' }}>
              <rect x="92" y="62" width="20" height="30" rx="5" fill="#ecfccb" stroke="#65a30d" strokeWidth="2.5" />
              <rect x="96" y="54" width="12" height="8" rx="2" fill="#a3e635" />
              <rect x="122" y="68" width="18" height="24" rx="5" fill="#ffffff" stroke="#65a30d" strokeWidth="2.5" />
              <rect x="126" y="60" width="10" height="8" rx="2" fill="#a3e635" />
            </g>
            {/* Shelves */}
            <line x1="82" y1="176" x2="178" y2="176" stroke="#d9f99d" strokeWidth="2" />
            <line x1="82" y1="232" x2="178" y2="232" stroke="#d9f99d" strokeWidth="2" />
            {/* Milk bottle + carton */}
            <g className="fl-fridge-item" style={{ animationDelay: '150ms' }}>
              <path d="M98 128h14v10l5 8v28a4 4 0 0 1-4 4H97a4 4 0 0 1-4-4v-28l5-8z" fill="#ffffff" stroke="#65a30d" strokeWidth="2.5" />
              <rect x="97" y="118" width="16" height="10" rx="2" fill="#a3e635" />
              <path d="M132 142l10-12 10 12v32h-20z" fill="#ecfccb" stroke="#65a30d" strokeWidth="2.5" />
              <line x1="132" y1="156" x2="152" y2="156" stroke="#65a30d" strokeWidth="2" />
            </g>
            {/* Greens + eggs, bottom shelf */}
            <g className="fl-fridge-item" style={{ animationDelay: '210ms' }}>
              <circle cx="104" cy="212" r="13" fill="#a3e635" />
              <circle cx="120" cy="218" r="10" fill="#84cc16" />
              <path d="M104 199c2-6 8-8 12-7-1 5-5 8-12 7z" fill="#3f6212" />
              <ellipse cx="150" cy="216" rx="9" ry="12" fill="#ffffff" stroke="#65a30d" strokeWidth="2.5" />
              <ellipse cx="166" cy="218" rx="8" ry="11" fill="#f7fee7" stroke="#65a30d" strokeWidth="2.5" />
            </g>
            {/* Crisper line */}
            <rect x="88" y="242" width="84" height="20" rx="7" fill="#f7fee7" stroke="#d9f99d" strokeWidth="2" />
          </g>
        )}

        {/* Temperature tag overlapping the top-right corner */}
        {tempLabel && (
          <g className="fl-fridge-item" style={{ animationDelay: '260ms' }}>
            <rect
              x="168" y="30" width="78" height="36" rx="18"
              fill={tagFill}
              stroke={tone === 'neutral' ? '#a3e635' : 'none'}
              strokeWidth="2"
            />
            <text
              x="207" y="54" textAnchor="middle"
              fontSize={tempLabel.length > 6 ? 14 : 17} fontWeight="800" fill={tagText}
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
