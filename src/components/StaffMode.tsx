import { useEffect, useState } from 'react';
import { ClipboardList, Lock, Trash2 } from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { useSheetA11y } from './useSheetA11y';
import { Button } from './ui/Button';
import { hasManagerPin, removeManagerPin, setManagerPin, verifyManagerPin } from '../lib/staffMode';
import {
  DUPLICATE_PIN_MESSAGE, getPinLockoutRemainingMs, isValidPin, isWeakPin,
  MANAGER_PIN_SCOPE, pinLockoutMessage, pinUsedByOther, WEAK_PIN_MESSAGE,
} from '../lib/pinAuth';

/**
 * Settings card: turn on Staff mode for a shared tablet, and optionally
 * set a manager PIN that must be entered to exit back to the manager view.
 */
export function StaffModeCard({ onEnterStaffMode }: { onEnterStaffMode: () => void }) {
  const [pinSet, setPinSet] = useState(() => hasManagerPin());
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');

  const savePin = async () => {
    if (!isValidPin(draft)) {
      setMsg('Manager PIN must be exactly 4 digits.');
      return;
    }
    if (isWeakPin(draft)) { setMsg(WEAK_PIN_MESSAGE); return; }
    if (await pinUsedByOther(draft)) { setMsg(DUPLICATE_PIN_MESSAGE); return; }
    if (!(await setManagerPin(draft))) { setMsg('Manager PIN could not be saved (storage full?) — PIN not changed.'); return; }
    setDraft('');
    setPinSet(true);
    setMsg('Manager PIN saved. Staff will need it to exit Staff mode.');
  };

  return (
    <section className="mb-6">
      <SectionTitle className="mb-3">Staff mode</SectionTitle>
      <Card size="lg">
        <div className="flex items-center gap-3 mb-3">
          <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
            <ClipboardList size={18} />
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Simple task cards for staff</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Staff see colour task cards only — no dashboard, records or settings.
              Hand them the tablet in Staff mode, exit back here when you need the manager view.
            </p>
          </div>
        </div>
        <Button block onClick={onEnterStaffMode}>Turn on Staff mode</Button>

        <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Manager PIN {pinSet ? '· set' : '· not set'}
          </p>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
            {pinSet
              ? 'Exiting Staff mode asks for this PIN.'
              : 'Optional. Without a PIN, anyone can exit Staff mode.'}
          </p>
          <div className="flex items-center gap-2">
            <input
              className="kinput"
              style={{ width: 150 }}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder={pinSet ? 'New 4-digit PIN' : '4-digit PIN'}
              aria-label="Manager PIN"
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
            <Button onClick={savePin}>{pinSet ? 'Change PIN' : 'Set PIN'}</Button>
            {pinSet && (
              <button
                type="button"
                aria-label="Remove manager PIN"
                onClick={() => {
                  if (!confirm('Remove the manager PIN? Anyone will be able to exit Staff mode.')) return;
                  if (removeManagerPin()) { setPinSet(false); setMsg('Manager PIN removed.'); } else setMsg('Manager PIN could not be removed (storage error) — still set.');
                }}
                style={{ color: '#ef4444' }}
              >
                <Trash2 size={18} />
              </button>
            )}
          </div>
          {msg && <p className="text-sm mt-2" style={{ color: 'var(--text-muted)' }}>{msg}</p>}
        </div>
      </Card>
    </section>
  );
}

/** PIN prompt shown when exiting Staff mode with a manager PIN set. */
export function ManagerPinPrompt({ onSuccess, onCancel }: { onSuccess: () => void; onCancel: () => void }) {
  const sheetProps = useSheetA11y(true, onCancel);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [lockoutMs, setLockoutMs] = useState(() => getPinLockoutRemainingMs(MANAGER_PIN_SCOPE));

  // Tick the lockout countdown down; entry re-enables when it expires.
  useEffect(() => {
    const tick = () => setLockoutMs(getPinLockoutRemainingMs(MANAGER_PIN_SCOPE));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const submit = async () => {
    if (lockoutMs > 0) return;
    if (await verifyManagerPin(pin)) {
      onSuccess();
    } else {
      const remaining = getPinLockoutRemainingMs(MANAGER_PIN_SCOPE);
      setLockoutMs(remaining);
      setError(remaining > 0 ? pinLockoutMessage(remaining) : 'Wrong PIN — try again.');
      setPin('');
    }
  };

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center px-4" style={{ background: 'rgba(2,12,27,0.72)' }} {...sheetProps} aria-label="Manager PIN">
      <Card size="lg" className="w-full max-w-sm">
        <div className="flex items-center gap-3 mb-2">
          <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
            <Lock size={18} />
          </span>
          <p className="text-base font-bold" style={{ color: 'var(--text)' }}>Manager PIN</p>
        </div>
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
          Enter the manager PIN to exit Staff mode.
        </p>
        <input
          className="kinput w-full text-center"
          style={{ fontSize: 22, letterSpacing: 8 }}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          placeholder="••••"
          aria-label="Manager PIN"
          value={pin}
          onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
        />
        {lockoutMs > 0 ? (
          <p className="text-sm mt-2" role="alert" style={{ color: '#ef4444' }}>
            {pinLockoutMessage(lockoutMs)}
          </p>
        ) : error && <p className="text-sm mt-2" style={{ color: '#ef4444' }}>{error}</p>}
        <div className="flex gap-2 mt-4">
          <Button variant="secondary" block onClick={onCancel}>Stay in Staff mode</Button>
          <Button block onClick={() => void submit()} disabled={pin.length !== 4 || lockoutMs > 0}>Exit</Button>
        </div>
      </Card>
    </div>
  );
}
