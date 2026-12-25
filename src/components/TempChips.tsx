import { useEffect, useRef, useState } from 'react';
import type { Unit } from '../temp-log/types';
import { isInRange } from '../lib/chillerGrid';
import { formatTempChip, lastValueChip, smartTempChips } from '../lib/tempChips';

/**
 * Smart decimal temperature chips, shared by Guided checks and the chiller
 * grid (automation move 2). Centred on the unit's normal range with 0.5°
 * steps, safe limit ringed, out-of-range values in red at both ends, and
 * the last recorded value marked when it is on the chip set. One tap picks
 * the value — in Guided that also saves and advances.
 */
export default function TempChips({
  unit,
  value,
  lastValue,
  variant = 'grid',
  onPick,
}: {
  unit: Unit;
  /** Currently selected value (grid); omit in Guided where tap = save. */
  value?: number | null;
  /** Last recorded temperature for this unit, highlighted if on the chips. */
  lastValue?: number | null;
  variant?: 'guided' | 'grid';
  onPick: (temperature: number) => void;
}) {
  const guided = variant === 'guided';
  const lastChip = lastValueChip(unit, lastValue);
  // Selection burst: purely visual, fires alongside onPick — picking still
  // saves/advances immediately, the ripple/pop never delays it.
  const [burst, setBurst] = useState<{ n: number; seq: number } | null>(null);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (burstTimer.current) clearTimeout(burstTimer.current); }, []);
  const pick = (n: number) => {
    setBurst((b) => ({ n, seq: (b?.seq ?? 0) + 1 }));
    if (burstTimer.current) clearTimeout(burstTimer.current);
    burstTimer.current = setTimeout(() => setBurst(null), 550);
    onPick(n);
  };

  return (
    <div
      className={guided ? 'grid grid-cols-3 gap-2' : 'temp-quick-row'}
      style={guided ? undefined : { flexWrap: 'wrap' }}
      role="group"
      aria-label={`${unit.name} temperature`}
    >
      {smartTempChips(unit).map((n) => {
        const ok = isInRange(n, unit);
        const selected = value !== null && value !== undefined && Math.abs(value - n) < 0.05;
        const isLast = lastChip !== null && n === lastChip && !selected;
        const isLimit = n === unit.maxTemp;
        const tag = selected ? 'selected' : isLast ? 'last' : isLimit ? 'limit' : null;
        return (
          <button
            key={n}
            type="button"
            className={`temp-quick-btn g-chip${burst?.n === n ? ' is-bursting' : ''}`}
            aria-pressed={value === undefined ? undefined : selected}
            aria-label={`${formatTempChip(n).replace('°', ' degrees')}, ${ok ? 'in' : 'out of'} safe range${isLast ? ', last recorded' : ''}${isLimit ? ', safe limit' : ''}`}
            style={{
              ...(guided ? { minHeight: 72, fontSize: 24 } : { minHeight: 52, fontSize: 16 }),
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0,
              lineHeight: 1.1,
              ...(selected
                ? {
                    background: ok ? '#22c55e' : '#ef4444',
                    color: '#fff',
                    borderColor: 'transparent',
                    fontWeight: 700,
                  }
                : {
                    color: ok ? 'var(--navy)' : '#ef4444',
                    background: ok ? undefined : 'rgba(239,68,68,0.06)',
                    // Last-recorded gets the strongest ring, then the safe limit.
                    borderColor: isLast ? 'var(--navy)' : isLimit ? '#fbbf24' : undefined,
                    borderWidth: isLast || isLimit ? 3 : undefined,
                    fontWeight: isLast || isLimit ? 700 : undefined,
                  }),
            }}
            onClick={() => pick(n)}
          >
            {burst?.n === n && (
              <span key={burst.seq} className={`g-ripple${ok ? '' : ' is-bad'}`} aria-hidden="true" />
            )}
            <span className="g-chip-label">{formatTempChip(n)}</span>
            {tag && (
              <span
                style={{
                  fontSize: guided ? 11 : 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                  color: selected ? '#fff' : 'var(--text-faint)',
                }}
              >
                {tag}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
