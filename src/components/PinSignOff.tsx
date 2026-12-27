import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Delete } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import {
  getPinLockoutRemainingMs, isOrphanPinId, listStaffPins, pinLockoutMessage, pinSessionMinutes,
  pinSessionSignOff, signOffWithPin, staffPinScope, type SignOff,
} from '../lib/pinAuth';

/**
 * PIN sign-off prompt. Only rendered when PINs are enabled and at least one
 * staff PIN exists; callers skip it entirely otherwise.
 *
 * PIN session: if someone already entered their PIN within the session
 * window (Settings → PIN sign-off, default 30 min inactivity), this signs
 * with that session immediately and renders nothing — so guided checks, the
 * chiller grid and quick temp checks share one PIN entry per session even
 * where a caller still routes through this prompt. Callers that can skip
 * the prompt screen altogether should check `pinSessionSignOff()` first
 * (grid/quick temp do). Pass `forcePrompt` for a deliberate switch-user /
 * re-auth flow; lock the session first with `clearPinSession()`.
 */
export default function PinSignOff({
  title = 'Sign off with your PIN',
  onSigned,
  onCancel,
  forcePrompt = false,
}: {
  title?: string;
  onSigned: (signOff: SignOff) => void;
  onCancel: () => void;
  forcePrompt?: boolean;
}) {
  const pins = listStaffPins().filter((p) => !isOrphanPinId(p.staffId)); // M3: deleted staff not offered
  const [staffId, setStaffId] = useState(pins[0]?.staffId ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockoutMs, setLockoutMs] = useState(() =>
    staffId ? getPinLockoutRemainingMs(staffPinScope(staffId)) : 0,
  );

  // Tick the lockout countdown down; entry re-enables when it expires.
  useEffect(() => {
    if (!staffId) return;
    const tick = () => setLockoutMs(getPinLockoutRemainingMs(staffPinScope(staffId)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [staffId]);
  // Captured once on mount: a live session signs straight through.
  const [sessionSignOff] = useState<SignOff | null>(() =>
    forcePrompt ? null : pinSessionSignOff(),
  );
  const autoSigned = useRef(false);

  useEffect(() => {
    if (!sessionSignOff || autoSigned.current) return;
    autoSigned.current = true;
    onSigned(sessionSignOff);
  }, [sessionSignOff, onSigned]);

  const press = (d: string) => {
    if (lockoutMs > 0) return;
    setError('');
    setPin((p) => (p.length < 4 ? p + d : p));
  };

  const confirm = async () => {
    if (pin.length !== 4 || busy || lockoutMs > 0) return;
    setBusy(true);
    // Verifies and opens the PIN session for the next records.
    const signOff = await signOffWithPin(staffId, pin);
    setBusy(false);
    if (!signOff) {
      const remaining = getPinLockoutRemainingMs(staffPinScope(staffId));
      setLockoutMs(remaining);
      setError(remaining > 0 ? pinLockoutMessage(remaining) : 'That PIN doesn’t match. Try again.');
      setPin('');
      return;
    }
    onSigned(signOff);
  };

  // Live session: signing through (effect above), no prompt to show.
  if (sessionSignOff) return null;

  const sessionMinutes = pinSessionMinutes();

  return (
    <Card size="lg">
      <div className="flex flex-col items-center text-center gap-2">
        <span className="task-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
          <ShieldCheck size={20} />
        </span>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{title}</h2>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Choose your name and enter your 4-digit PIN to sign this record.
          {sessionMinutes > 0
            ? ` You'll stay signed in for ${sessionMinutes >= 60 ? `${sessionMinutes / 60} hour${sessionMinutes === 60 ? '' : 's'}` : `${sessionMinutes} minutes`} of inactivity, so the next checks won't ask again.`
            : ''}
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

        {lockoutMs > 0 ? (
          <p className="text-sm text-center" role="alert" style={{ color: '#ef4444' }}>
            {pinLockoutMessage(lockoutMs)}
          </p>
        ) : error && <p className="text-sm text-center" style={{ color: '#ef4444' }}>{error}</p>}

        <Button block size="lg" icon={ShieldCheck} disabled={pin.length !== 4 || busy || lockoutMs > 0} onClick={confirm}>
          Sign & save
        </Button>
        <Button block variant="secondary" onClick={onCancel}>Back</Button>
      </div>
    </Card>
  );
}
