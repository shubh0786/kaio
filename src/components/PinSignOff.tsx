import { useState } from 'react';
import { ShieldCheck, Delete } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { listStaffPins, verifyStaffPin, type SignOff } from '../lib/pinAuth';

/**
 * PIN sign-off prompt. Only rendered when PINs are enabled and at least one
 * staff PIN exists; callers skip it entirely otherwise.
 */
export default function PinSignOff({
  title = 'Sign off with your PIN',
  onSigned,
  onCancel,
}: {
  title?: string;
  onSigned: (signOff: SignOff) => void;
  onCancel: () => void;
}) {
  const pins = listStaffPins();
  const [staffId, setStaffId] = useState(pins[0]?.staffId ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const press = (d: string) => {
    setError('');
    setPin((p) => (p.length < 4 ? p + d : p));
  };

  const confirm = async () => {
    if (pin.length !== 4 || busy) return;
    setBusy(true);
    const ok = await verifyStaffPin(staffId, pin);
    setBusy(false);
    if (!ok) {
      setError('That PIN doesn’t match. Try again.');
      setPin('');
      return;
    }
    const staff = pins.find((p) => p.staffId === staffId);
    onSigned({ staffName: staff?.staffName ?? '', signed: true, signedAt: new Date().toISOString() });
  };

  return (
    <Card size="lg">
      <div className="flex flex-col items-center text-center gap-2">
        <span className="task-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
          <ShieldCheck size={20} />
        </span>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{title}</h2>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Choose your name and enter your 4-digit PIN to sign this record.
        </p>
      </div>

      <div className="space-y-3 mt-4">
        <select
          className="kinput"
          value={staffId}
          onChange={(e) => { setStaffId(e.target.value); setPin(''); setError(''); }}
          aria-label="Staff member"
        >
          {pins.map((p) => (
            <option key={p.staffId} value={p.staffId}>{p.staffName}</option>
          ))}
        </select>

        <div className="flex justify-center gap-2" aria-label={`${pin.length} of 4 PIN digits entered`}>
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              style={{
                width: 14, height: 14, borderRadius: '50%',
                background: i < pin.length ? 'var(--navy)' : 'transparent',
                border: '2px solid var(--border)',
              }}
            />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 max-w-[240px] mx-auto">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" className="temp-quick-btn" style={{ minHeight: 48, fontSize: 18 }} onClick={() => press(d)}>
              {d}
            </button>
          ))}
          <span />
          <button type="button" className="temp-quick-btn" style={{ minHeight: 48, fontSize: 18 }} onClick={() => press('0')}>0</button>
          <button
            type="button"
            className="temp-quick-btn"
            style={{ minHeight: 48 }}
            aria-label="Delete last digit"
            onClick={() => setPin((p) => p.slice(0, -1))}
          >
            <Delete size={18} style={{ margin: '0 auto' }} />
          </button>
        </div>

        {error && <p className="text-sm text-center" style={{ color: '#ef4444' }}>{error}</p>}

        <Button block size="lg" icon={ShieldCheck} disabled={pin.length !== 4 || busy} onClick={confirm}>
          Sign & save
        </Button>
        <Button block variant="secondary" onClick={onCancel}>Back</Button>
      </div>
    </Card>
  );
}
