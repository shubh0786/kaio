import { useState } from 'react';
import { Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from './ui/Button';
import {
  clearPinSession, getPinSession, hasPinFor, isValidPin, pinSessionMinutes,
  pinToggleOn, removeStaffPin, setPinSessionMinutes, setPinsEnabled,
  setStaffPin, staffOptions,
} from '../lib/pinAuth';

const SESSION_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Ask every time' },
  { minutes: 15, label: '15 minutes' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 240, label: '4 hours (shift)' },
];

/**
 * Settings card for optional PIN sign-off. PINs are stored only as salted
 * hashes; this is attribution on a shared device, not server security.
 */
export default function PinSettings({ recorder }: { recorder: string }) {
  const [enabled, setEnabled] = useState(() => pinToggleOn());
  const [sessionMinutes, setSessionMinutes] = useState(() => pinSessionMinutes());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [, force] = useState(0);
  const staff = staffOptions(recorder);
  const session = enabled ? getPinSession() : null;
  const [mountedAt] = useState(() => Date.now());
  const idleMinutesLeft = session
    ? Math.max(0, Math.ceil((session.lastActivityAt + sessionMinutes * 60_000 - mountedAt) / 60_000))
    : 0;

  const toggle = (on: boolean) => {
    setEnabled(on);
    setPinsEnabled(on); // turning off also locks any PIN session
    force((n) => n + 1);
  };

  const changeSessionMinutes = (minutes: number) => {
    setSessionMinutes(minutes);
    setPinSessionMinutes(minutes); // 0 = ask every time, locks immediately
    force((n) => n + 1);
  };

  const lock = () => {
    clearPinSession();
    setMsg('PIN session locked. The next record will ask for a PIN.');
    force((n) => n + 1);
  };

  const savePin = async (id: string, name: string) => {
    const pin = drafts[id] ?? '';
    if (!isValidPin(pin)) {
      setMsg(`PIN for ${name} must be exactly 4 digits.`);
      return;
    }
    await setStaffPin(id, name, pin);
    setDrafts((d) => ({ ...d, [id]: '' }));
    setMsg(`PIN saved for ${name}.`);
    force((n) => n + 1);
  };

  return (
    <div>
        <div className="flex items-center gap-3 mb-3">
          <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
            <ShieldCheck size={18} />
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Require PIN to sign records</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Optional 4-digit PIN to sign temperature and corrective-action records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggle(!enabled)}
            className={`toggle ${enabled ? 'on' : ''}`}
            aria-pressed={enabled}
            aria-label="Require PIN sign-off"
          />
        </div>

        {enabled && (
          <div className="mb-4">
            <div className="flex items-center gap-2">
              <label htmlFor="pin-session-minutes" className="flex-1 text-sm font-medium" style={{ color: 'var(--text)' }}>
                Keep PIN signed in
              </label>
              <select
                id="pin-session-minutes"
                className="kinput"
                style={{ width: 170 }}
                value={sessionMinutes}
                onChange={(e) => changeSessionMinutes(Number(e.target.value))}
              >
                {SESSION_OPTIONS.map((o) => (
                  <option key={o.minutes} value={o.minutes}>{o.label}</option>
                ))}
              </select>
            </div>
            <details className="mt-1">
              <summary className="text-xs cursor-pointer" style={{ color: 'var(--text-muted)' }}>How the PIN session works</summary>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Enter the PIN once, then guided checks, the chiller grid and quick
                temp checks sign as that person until this much inactivity, you lock
                it, or the app session ends. On a shared device, lock it when handing over.
              </p>
            </details>
            {session ? (
              <div className="flex items-center gap-2 mt-2">
                <p className="flex-1 text-sm" style={{ color: 'var(--text)' }}>
                  Signed in as <strong>{session.staffName}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {' '}· locks after ~{idleMinutesLeft} min idle
                  </span>
                </p>
                <Button variant="secondary" icon={Lock} onClick={lock}>Lock now</Button>
              </div>
            ) : (
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                No one is PIN signed in right now — the next record will ask for a PIN.
              </p>
            )}
          </div>
        )}

        {staff.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Add staff in Staff training (or set your recorder name above) to give them PINs.
          </p>
        ) : (
          <div className="space-y-3">
            {staff.map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {hasPinFor(s.id) ? 'PIN set' : 'No PIN yet'}
                  </p>
                </div>
                <input
                  className="kinput"
                  style={{ width: 110 }}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="4-digit PIN"
                  aria-label={`New PIN for ${s.name}`}
                  value={drafts[s.id] ?? ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [s.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                />
                <Button onClick={() => savePin(s.id, s.name)}>Save</Button>
                {hasPinFor(s.id) && (
                  <button
                    type="button"
                    aria-label={`Remove PIN for ${s.name}`}
                    onClick={() => { removeStaffPin(s.id); setMsg(`PIN removed for ${s.name}.`); force((n) => n + 1); }}
                    style={{ color: '#ef4444' }}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {msg && <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>{msg}</p>}
        <details className="mt-3">
          <summary className="text-xs cursor-pointer" style={{ color: 'var(--text-faint)' }}>About PIN storage</summary>
          <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>
            PINs are stored only as salted hashes on this device. They show who signed a record,
            but they are not a login — anyone with the device could clear app data.
          </p>
        </details>
    </div>
  );
}
