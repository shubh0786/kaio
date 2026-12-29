import { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { loginWithPin, LOGIN_PIN_SCOPE, type RoleSession } from '../lib/roles';
import { getPinLockoutRemainingMs, pinLockoutMessage } from '../lib/pinAuth';
import { KaioLogo } from './KaioLogo';
import { hapticSelect } from '../lib/haptics';

/**
 * PIN-first login (30 Dec 2026): native iPhone-style PIN pad. The PIN
 * identifies the person and their role — staff PIN opens the staff
 * experience, manager PIN opens the manager experience. No role picker,
 * no manager reference on this screen.
 */
export default function PinLogin({ dark, onLogin }: {
  dark: boolean;
  onLogin: (session: RoleSession) => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const [lockMs, setLockMs] = useState(() => getPinLockoutRemainingMs(LOGIN_PIN_SCOPE));
  useEffect(() => {
    if (lockMs <= 0) return;
    const t = setInterval(() => setLockMs(getPinLockoutRemainingMs(LOGIN_PIN_SCOPE)), 500);
    return () => clearInterval(t);
  }, [lockMs > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const venue = loadStr(STORAGE_KEYS.venueTitle) || 'Kaio';
  const busyRef = useRef(false);

  const submit = async (full: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await loginWithPin(full);
      if (result.ok) {
        onLogin(result.session);
        return;
      }
      setError(result.message);
      setLockMs(getPinLockoutRemainingMs(LOGIN_PIN_SCOPE));
      setShake((n) => n + 1);
      setPin('');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const press = (digit: string) => {
    if (busy || lockMs > 0 || pin.length >= 4) return;
    hapticSelect();
    setError('');
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) void submit(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, busy]);

  return (
    <main className="kaio-pinlogin" aria-label="Enter your PIN">
      <div className="kaio-pinlogin-card">
        <KaioLogo dark={dark} className="kaio-pinlogin-logo" />
        <p className="kaio-pinlogin-venue">{venue}</p>
        <h1 className="kaio-pinlogin-title">Enter your PIN</h1>
        <div
          key={shake}
          className={`kaio-pinlogin-dots${shake ? ' is-shake' : ''}`}
          role="status"
          aria-label={`${pin.length} of 4 digits entered`}
        >
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={i < pin.length ? 'is-filled' : ''} aria-hidden="true" />
          ))}
        </div>
        <p className="kaio-pinlogin-error" role="alert">
          {lockMs > 0 ? pinLockoutMessage(lockMs) : busy ? 'Checking…' : error || ' '}
        </p>
        <div className="kaio-pinlogin-pad" role="group" aria-label="PIN keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" disabled={busy || lockMs > 0} onClick={() => press(d)}
              aria-label={`Digit ${d}`}>{d}</button>
          ))}
          <span aria-hidden="true" />
          <button type="button" disabled={busy || lockMs > 0} onClick={() => press('0')} aria-label="Digit 0">0</button>
          <button type="button" disabled={busy || lockMs > 0 || pin.length === 0}
            onClick={() => setPin((p) => p.slice(0, -1))}
            aria-label="Delete last digit" className="kaio-pinlogin-del">
            <Delete size={26} aria-hidden="true" />
          </button>
        </div>
        <p className="kaio-pinlogin-foot">Your PIN signs your checks with your name.</p>
      </div>
    </main>
  );
}
