import { useState } from 'react';
import { Thermometer, Check, AlertTriangle } from 'lucide-react';

import { formatTempChip, smartTempChips } from '../lib/tempChips';

function isInRange(temp: number, min: number, max: number): boolean {
  return temp >= min && temp <= max;
}

export default function TemperatureInput({
  unitName,
  min,
  max,
  onSave,
}: {
  unitName: string;
  min: number;
  max: number;
  onSave: (temp: number, failed: boolean) => void;
}) {
  // Always starts unset: no prefilled value to save with one tap.
  const [val, setVal] = useState('');

  const parsed = parseFloat(val);
  const hasVal = val !== '' && !isNaN(parsed);
  const safe = hasVal && isInRange(parsed, min, max);
  const failed = hasVal && !safe;

  const setTemp = (n: number) => setVal(String(n));

  return (
    <div>
      <div className="temp-display-wrap">
        <div className={`temp-display ${!hasVal ? '' : safe ? 'temp-safe' : 'temp-failed'}`}>
          <Thermometer size={28} />
          <span className="temp-value">{hasVal ? parsed.toFixed(1) : '—'}</span>
          <span className="temp-unit">°C</span>
        </div>
      </div>

      <p className="temp-range-label">
        Safe range for {unitName}: {min}°C – {max}°C
      </p>

      {hasVal && (
        <div className={`temp-msg ${safe ? 'temp-msg-ok' : 'temp-msg-bad'}`}>
          {safe ? <><Check size={16} /> Within safe range</> : <><AlertTriangle size={16} /> Outside safe range</>}
        </div>
      )}

      <div className="temp-quick-row">
        {smartTempChips({ id: '', name: unitName, minTemp: min, maxTemp: max }).map((n) => {
          const selected = hasVal && Math.abs(parsed - n) < 0.05;
          const ok = isInRange(n, min, max);
          return (
            <button
              key={n}
              type="button"
              onClick={() => setTemp(n)}
              className="temp-quick-btn"
              aria-pressed={selected}
              style={selected
                ? { background: ok ? '#22c55e' : '#ef4444', color: '#fff', borderColor: 'transparent', fontWeight: 700 }
                : { color: ok ? undefined : '#ef4444' }}
            >
              {formatTempChip(n)}
            </button>
          );
        })}
      </div>

      <input
        type="number"
        inputMode="decimal"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        placeholder="Enter temperature"
        className="kinput temp-num-input"
        aria-label="Temperature in degrees Celsius"
      />

      <button
        type="button"
        className={`kbtn kbtn-block kbtn-lg temp-save-btn ${failed ? 'kbtn-danger' : 'kbtn-primary'}`}
        disabled={!hasVal}
        onClick={() => onSave(parsed, failed)}
      >
        {failed ? 'Record & add corrective action' : 'Save temperature'}
      </button>
    </div>
  );
}
