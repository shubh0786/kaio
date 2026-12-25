/**
 * Kaio motion primitives — companion to src/styles/motion.css.
 *
 * No dependencies. Everything respects prefers-reduced-motion:
 * CSS animations are neutralised in motion.css, and the JS-driven
 * pieces here (count-up, scroll reveal) check useReducedMotion().
 *
 *   <Reveal index={2}>…card…</Reveal>          staggered entrance
 *   <Stagger>{cards}</Stagger>                 cascade direct children
 *   <AnimatedNumber value={92} suffix="%" />   count-up
 *   <AnimatedRing value={92}>92%</AnimatedRing> teal-cyan gauge ring
 *   <ProgressBar value={0.72} shimmer />       scaleX progress fill
 *   <SuccessTick />                            drawn tick
 *   <Skeleton variant="text" />                shimmer placeholder
 */
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';

/* ------------------------------------------------------------------ */
/* useReducedMotion                                                    */
/* ------------------------------------------------------------------ */

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined;
  }
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getReducedMotionSnapshot(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

/** True when the user prefers reduced motion. Live-updates on change. */
// eslint-disable-next-line react-refresh/only-export-components -- hook ships with the motion primitives by design
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}

/* ------------------------------------------------------------------ */
/* Reveal / Stagger                                                    */
/* ------------------------------------------------------------------ */

export type RevealVariant = 'rise' | 'fade' | 'pop' | 'scale' | 'sheet';

const VARIANT_CLASS: Record<RevealVariant, string> = {
  rise: '',
  fade: 'motion-reveal--fade',
  pop: 'motion-reveal--pop',
  scale: 'motion-reveal--scale',
  sheet: 'motion-reveal--sheet',
};

export interface RevealProps extends HTMLAttributes<HTMLDivElement> {
  /** Position in the stagger sequence (delay = index × 55ms). */
  index?: number;
  /** Explicit delay in ms; overrides the index-derived delay. */
  delay?: number;
  variant?: RevealVariant;
  /**
   * Wait until scrolled into view (IntersectionObserver, once)
   * instead of animating on mount. Rise variant only.
   */
  inView?: boolean;
  children?: ReactNode;
}

export function Reveal({
  index = 0,
  delay,
  variant = 'rise',
  inView = false,
  className = '',
  style,
  children,
  ...rest
}: RevealProps) {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [intersected, setIntersected] = useState(false);
  // Derived, not state: reduced motion / no IO / mount mode are
  // visible immediately and can never leave content hidden.
  const visible =
    !inView || reducedMotion || intersected || typeof IntersectionObserver === 'undefined';

  useEffect(() => {
    if (!inView || visible) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIntersected(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView, visible]);

  const motionStyle = {
    '--i': index,
    ...(delay !== undefined ? { '--motion-delay': `${delay}ms` } : null),
    ...style,
  } as CSSProperties;

  const stateClass = inView
    ? visible
      ? 'motion-reveal--visible'
      : 'motion-reveal--pending'
    : VARIANT_CLASS[variant];

  return (
    <div ref={ref} className={`motion-reveal ${stateClass} ${className}`.trim()} style={motionStyle} {...rest}>
      {children}
    </div>
  );
}

export interface StaggerProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'rise' | 'fade' | 'pop';
  children?: ReactNode;
}

/** Cascades direct children in, assigning each its --i index. */
export function Stagger({ variant = 'rise', className = '', children, ...rest }: StaggerProps) {
  const variantClass = variant === 'rise' ? '' : `motion-stagger--${variant}`;
  return (
    <div className={`motion-stagger ${variantClass} ${className}`.trim()} {...rest}>
      {Children.map(children, (child, i) => {
        if (!isValidElement(child)) return child;
        const el = child as ReactElement<{ style?: CSSProperties }>;
        return cloneElement(el, {
          style: { '--i': i, ...el.props.style } as CSSProperties,
        });
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* AnimatedNumber                                                      */
/* ------------------------------------------------------------------ */

export interface AnimatedNumberProps {
  value: number;
  /** Count duration in ms. Default 850. */
  duration?: number;
  /** Starting value on first mount. Default 0. Later changes count from the previous value. */
  from?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Custom formatter; overrides decimals/prefix/suffix display. */
  format?: (n: number) => string;
  className?: string;
  style?: CSSProperties;
}

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

export function AnimatedNumber({
  value,
  duration = 850,
  from = 0,
  decimals = 0,
  prefix = '',
  suffix = '',
  format,
  className = '',
  style,
}: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(() => (reducedMotion ? value : from));
  const displayRef = useRef(display);
  const firstRunRef = useRef(true);

  useEffect(() => {
    const start = firstRunRef.current ? from : displayRef.current;
    firstRunRef.current = false;
    if (reducedMotion || duration <= 0 || start === value) {
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    let raf = 0;
    let startTime: number | null = null;
    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const t = Math.min(1, (now - startTime) / duration);
      const next = start + (value - start) * easeOutExpo(t);
      displayRef.current = next;
      setDisplay(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // `from` is intentionally mount-only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, duration, reducedMotion]);

  const render = (n: number) =>
    format
      ? format(n)
      : `${prefix}${n.toLocaleString('en-NZ', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })}${suffix}`;

  return (
    <span className={`motion-number ${className}`.trim()} style={style} aria-label={render(value)}>
      <span aria-hidden="true">{render(display)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* AnimatedRing — teal→cyan gauge arc                                  */
/* ------------------------------------------------------------------ */

export interface AnimatedRingProps {
  /** Percentage, 0–100. */
  value: number;
  size?: number;
  strokeWidth?: number;
  /** Accessible label; defaults to "<value>%". */
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** Centred content (e.g. <AnimatedNumber>). */
  children?: ReactNode;
}

export function AnimatedRing({
  value,
  size = 132,
  strokeWidth = 10,
  label,
  className = '',
  style,
  children,
}: AnimatedRingProps) {
  const gradientId = `kaio-ring-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const pct = Math.min(100, Math.max(0, value));
  // Start empty, then set the target next frame so the CSS
  // stroke-dashoffset transition plays on mount as well as on change.
  const [shownPct, setShownPct] = useState(0);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShownPct(pct));
    return () => cancelAnimationFrame(raf);
  }, [pct]);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - shownPct / 100);
  const centre = size / 2;

  return (
    <div
      className={className}
      style={{ position: 'relative', width: size, height: size, flexShrink: 0, ...style }}
      role="img"
      aria-label={label ?? `${Math.round(pct)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0d9488" />
            <stop offset="55%" stopColor="#14b8a6" />
            <stop offset="100%" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke="var(--bg-alt)"
          strokeWidth={strokeWidth}
        />
        <circle
          className="motion-ring-arc"
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ filter: 'drop-shadow(0 0 6px rgba(34, 211, 238, 0.45))' }}
        />
      </svg>
      {children ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ProgressBar                                                         */
/* ------------------------------------------------------------------ */

export interface ProgressBarProps {
  /** Fraction complete, 0–1. */
  value: number;
  label?: string;
  /** Travelling highlight over the fill. */
  shimmer?: boolean;
  /** Play the fill-in animation on mount. Default true. */
  animate?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function ProgressBar({
  value,
  label,
  shimmer = false,
  animate = true,
  className = '',
  style,
}: ProgressBarProps) {
  const fraction = Math.min(1, Math.max(0, value));
  const fillClass = [
    'motion-progress-fill',
    animate ? 'motion-progress-fill--animate' : '',
    shimmer ? 'motion-progress-fill--shimmer' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={`motion-progress ${className}`.trim()}
      style={style}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
    >
      <div className={fillClass} style={{ '--value': fraction } as CSSProperties} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* SuccessTick / Skeleton                                              */
/* ------------------------------------------------------------------ */

export function SuccessTick({
  size = 64,
  color = '#14b8a6',
  strokeWidth = 3.5,
  className = '',
  style,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={`motion-tick motion-success-pop ${className}`.trim()}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 52 52"
      role="img"
      aria-label="Done"
    >
      <circle
        className="motion-tick-circle"
        cx="26"
        cy="26"
        r="24"
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <path
        className="motion-tick-path"
        d="M14 27l8 8 16-17"
        stroke={color}
        strokeWidth={strokeWidth + 0.5}
      />
    </svg>
  );
}

export function Skeleton({
  variant = 'block',
  className = '',
  style,
}: {
  variant?: 'block' | 'text' | 'circle';
  className?: string;
  style?: CSSProperties;
}) {
  const variantClass = variant === 'block' ? '' : `motion-skeleton--${variant}`;
  return <div aria-hidden="true" className={`motion-skeleton ${variantClass} ${className}`.trim()} style={style} />;
}
