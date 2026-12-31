import { Moon, Sun } from 'lucide-react';

interface ThemeTransitionProps {
  animTarget: boolean;
}

/**
 * Decorative full-screen wipe when toggling light/dark. Colours come
 * from the .theme-wipe/.theme-stage rules in index.css (data-target
 * picks the destination theme, currentColor carries the accent), so
 * this stays in step with the app tokens instead of hardcoding the
 * old teal palette. Hidden entirely under prefers-reduced-motion.
 */
export default function ThemeTransition({ animTarget }: ThemeTransitionProps) {
  const target = animTarget ? 'dark' : 'light';
  return (
    <div aria-hidden="true">
      <div className="theme-wipe" data-target={target} />

      <div className="theme-stage" data-target={target}>
        <div className="theme-glow" style={{ borderColor: 'currentColor' }} />

        <svg className="theme-rays-svg" viewBox="0 0 200 200" focusable="false">
          {animTarget
            ? [[40, 30], [160, 25], [25, 140], [170, 155], [100, 15], [60, 170], [15, 90], [185, 100], [130, 20], [70, 180], [20, 60], [180, 140]].map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 2.5 : 1.5} fill="currentColor" className="theme-star" style={{ animationDelay: `${0.3 + i * 0.04}s` }} />
            ))
            : [...Array(12)].map((_, i) => (
              <line key={i} x1="100" y1="12" x2="100" y2="32" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                transform={`rotate(${i * 30} 100 100)`} className="theme-ray-line" style={{ animationDelay: `${0.25 + i * 0.03}s` }} />
            ))}
        </svg>

        <div className="theme-particles">
          {[
            { x: 80, y: -90 }, { x: -70, y: -80 }, { x: 95, y: 60 }, { x: -85, y: 75 },
            { x: 40, y: -110 }, { x: -100, y: -20 }, { x: 110, y: 20 }, { x: -40, y: 100 },
            { x: 60, y: 85 }, { x: -55, y: -95 }, { x: -90, y: 50 }, { x: 75, y: -60 },
          ].map((p, i) => (
            <div key={i} className="theme-dot"
              style={{
                background: 'currentColor',
                '--tx': `${p.x}px`, '--ty': `${p.y}px`,
                animationDelay: `${0.28 + i * 0.03}s`,
                width: i % 3 === 0 ? '6px' : '4px',
                height: i % 3 === 0 ? '6px' : '4px',
              } as React.CSSProperties}
            />
          ))}
        </div>

        <div className="theme-icon-main">
          {animTarget ? <Moon size={52} strokeWidth={1.5} /> : <Sun size={52} strokeWidth={1.5} />}
        </div>
      </div>
    </div>
  );
}
