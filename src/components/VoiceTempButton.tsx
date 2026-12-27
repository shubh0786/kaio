import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { Unit } from '../temp-log/types';
import { listenOnce, parseVoiceTemp, speechSupported, type SpeechHandle } from '../lib/voiceTemp';
import { isInRange } from '../lib/chillerGrid';
import { Card } from './ui/Card';
import { Button } from './ui/Button';

interface Pending {
  transcript: string;
  unitId: string;
  temperature: string;
}

/**
 * Mic button for voice temp entry. Parsed result is always shown for
 * confirm/edit first — voice fills the grid value, it never saves alone.
 */
export default function VoiceTempButton({
  units,
  onConfirm,
  confirmLabel = 'Fill in grid',
}: {
  units: Unit[];
  onConfirm: (unitId: string, temperature: number) => void;
  confirmLabel?: string;
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const handle = useRef<SpeechHandle | null>(null);
  const supported = speechSupported();

  const start = () => {
    setError('');
    setPending(null);
    const h = listenOnce(
      (transcript) => {
        setListening(false);
        const parsed = parseVoiceTemp(transcript, units);
        if (parsed.temperature === null) {
          setError(`Heard “${transcript}” but no temperature. Try “${units[0]?.name ?? 'Main fridge'} 3.2”.`);
          return;
        }
        setPending({
          transcript,
          unitId: parsed.unit?.id ?? units[0]?.id ?? '',
          temperature: String(parsed.temperature),
        });
      },
      (message) => {
        setListening(false);
        setError(message);
      },
    );
    if (!h) {
      setError('Voice entry is not supported in this browser. Type the temperature instead.');
      return;
    }
    handle.current = h;
    setListening(true);
  };

  const stop = () => {
    handle.current?.stop();
    setListening(false);
  };

  const pendingUnit = units.find((u) => u.id === pending?.unitId);
  const pendingTemp = pending ? parseFloat(pending.temperature) : NaN;
  const pendingOk = pendingUnit && !isNaN(pendingTemp) && isInRange(pendingTemp, pendingUnit);

  return (
    <div className="mb-4">
      <Button
        block
        size="lg"
        variant="secondary"
        icon={listening ? MicOff : Mic}
        onClick={listening ? stop : start}
        aria-label={listening ? 'Stop listening' : 'Log temperature by voice'}
      >
        {listening ? 'Listening… say “Main fridge 3.2” (tap to stop)' : 'Log by voice'}
      </Button>
      {!supported && (
        <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
          Voice entry needs Chrome/Android — it isn't supported in this browser (e.g. iPhone Safari). Tapping and typing still work.
        </p>
      )}
      {error && (
        <p className="text-sm mt-2" role="alert" style={{ color: '#ef4444' }}>{error}</p>
      )}
      {pending && (
        <Card size="lg" className="mt-3">
          <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
            Heard: “{pending.transcript}” — check before filling:
          </p>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="kfield-label" htmlFor="voice-unit">Unit</label>
              <select
                id="voice-unit"
                className="kinput"
                value={pending.unitId}
                onChange={(e) => setPending({ ...pending, unitId: e.target.value })}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="kfield-label" htmlFor="voice-temp">Temperature °C</label>
              <input
                id="voice-temp"
                type="number"
                inputMode="decimal"
                className="kinput"
                value={pending.temperature}
                onChange={(e) => setPending({ ...pending, temperature: e.target.value })}
              />
            </div>
          </div>
          {pendingUnit && !isNaN(pendingTemp) && (
            <p className="text-xs mb-3" style={{ color: pendingOk ? '#22c55e' : '#ef4444' }}>
              {pendingOk
                ? `Within safe range (${pendingUnit.minTemp}°C – ${pendingUnit.maxTemp}°C)`
                : `Outside safe range (${pendingUnit.minTemp}°C – ${pendingUnit.maxTemp}°C) — corrective action will be required on save`}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="md"
              disabled={!pending.unitId || isNaN(pendingTemp)}
              onClick={() => {
                onConfirm(pending.unitId, pendingTemp);
                setPending(null);
              }}
            >
              {confirmLabel}
            </Button>
            <Button size="md" variant="secondary" onClick={() => setPending(null)}>Discard</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
