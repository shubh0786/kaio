import { useState } from 'react';
import { TempWheelButton } from './TempAlarmSheet';

/** ONE temperature type: iPhone clock wheel only. No chips/stepper/keypad. */
export default function TemperatureInput({ unitName, min, max, onSave }: {
  unitName: string; min: number; max: number;
  onSave: (temp: number, failed: boolean) => void;
}) {
  const [val, setVal] = useState<number | null>(null);
  const failed = val !== null && (val < min || val > max);
  return (
    <div>
      <TempWheelButton label={unitName} value={val} min={min} max={max} onChange={setVal} />
      <p className="temp-range-label">Safe range for {unitName}: {min}°C – {max}°C</p>
      <button type="button" disabled={val === null}
        className="ocean-cta mock-btn disabled:opacity-40"
        onClick={() => { if (val !== null) onSave(val, failed); }}>
        {failed ? 'Record & add corrective action' : 'Save temperature'}
      </button>
    </div>
  );
}
