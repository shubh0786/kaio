import { useState } from 'react';
import { Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import {
  clearPinSession, getPinSession, hasPinFor, isValidPin, isWeakPin,
  listOrphanStaffPins, pinSessionMinutes, pinSessionSignOff, pinToggleOn,
  removeStaffPin, setPinSessionMinutes, setPinsEnabled, setStaffPin,
  staffOptions, unsignedSignOff, WEAK_PIN_MESSAGE,
} from '../lib/pinAuth';
import { appendAudit } from '../lib/auditTrail';
import { staffRole } from '../lib/roles';
import { managerPinMatches } from '../lib/staffMode';
import { DUPLICATE_PIN_MESSAGE } from '../lib/pinAuth';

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
    // M5: only show the new state once it is actually saved.
    if (!setPinsEnabled(on)) { // turning off also locks any PIN session
      setEnabled(pinToggleOn());
      setMsg('PIN sign-off setting could not be saved on this device (storage may be full). It has not been changed.');
      force((n) => n + 1);
      return;
    }
    setEnabled(on);
    force((n) => n + 1);
  };

  const changeSessionMinutes = (minutes: number) => {
    if (!setPinSessionMinutes(minutes)) { // 0 = ask every time, locks immediately
      setSessionMinutes(pinSessionMinutes());
      setMsg('PIN session length could not be saved on this device (storage may be full). It has not been changed.');
      force((n) => n + 1);
      return;
    }
    setSessionMinutes(minutes);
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
    if (isWeakPin(pin)) {
      setMsg(WEAK_PIN_MESSAGE);
      return;
    }
    try {
      if (await managerPinMatches(pin)) {
        setMsg(DUPLICATE_PIN_MESSAGE);
        return;
      }
      await setStaffPin(id, name, pin);
    } catch (e) {
      // M5: never claim a PIN was saved when the write failed.
      setMsg(e instanceof Error ? e.message : `PIN for ${name} could not be saved. It has not been changed.`);
      force((n) => n + 1);
      return;
    }
    setDrafts((d) => ({ ...d, [id]: '' }));
    setMsg(`PIN saved for ${name}.`);
    force((n) => n + 1);
  };

  const removePin = (id: string, name: string, orphan = false) => {
    if (!confirm(orphan
      ? `Revoke the PIN for ${name}? They are no longer in the staff list, and this PIN will stop working.`
      : `Remove the PIN for ${name}?`)) return;
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    if (!removeStaffPin(id)) {
      setMsg(`PIN for ${name} could not be removed on this device (storage may be full). It may still work — free up space and try again.`);
      force((n) => n + 1);
      return;
    }
    if (orphan) {
      appendAudit(signOff, 'training', id, 'delete',
        `Orphan PIN revoked: ${name} is no longer in the staff list.`);
    }
    setMsg(orphan ? `PIN revoked for ${name}.` : `PIN removed for ${name}.`);
    force((n) => n + 1);
  };

  const orphanPins = listOrphanStaffPins(recorder);

  return (
    <section className="mb-6">
      <SectionTitle className="mb-3">PIN login &amp; roles</SectionTitle>
      <Card size="lg">
        <div className="flex items-center gap-3 mb-3">
          <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
            <ShieldCheck size={18} />
          </span>
          <div className="flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>PIN identifies person and role</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              The app starts at a PIN pad. A staff PIN opens staff checks only;
              a manager PIN opens the manager experience, including missed checks.
              Set each person's role in Staff (Manager tick), then give them a PIN here.
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggle(!enabled)}
            className={`toggle ${enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={enabled}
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
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Enter the PIN once, then guided checks, the chiller grid and quick
              temp checks sign as that person until this much inactivity, you lock
              it, or the app session ends. On a shared device, lock it when handing over.
            </p>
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
                    {staffRole(s.id) === 'manager' ? 'Manager' : 'Staff'} · {hasPinFor(s.id) ? 'PIN set' : 'No PIN yet'}
                  </p>
                </div>
                <input
                  className="kinput"
                  style={{ width: 110 }}
                  type="password"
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
                    onClick={() => removePin(s.id, s.name)}
                    style={{ color: '#ef4444' }}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {orphanPins.length > 0 && (
          <div className="mt-4 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              PINs for people no longer in the staff list
            </p>
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
              These PINs no longer sign records. Revoke them so they are gone from this device.
            </p>
            <div className="space-y-3">
              {orphanPins.map((p) => (
                <div key={p.staffId} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{p.staffName || 'Former staff member'}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No longer in staff list</p>
                  </div>
                  <Button variant="secondary" onClick={() => removePin(p.staffId, p.staffName || 'former staff member', true)}>
                    Revoke PIN
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {msg && <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>{msg}</p>}
        <p className="text-xs mt-3" style={{ color: 'var(--text-faint)' }}>
          PINs are stored only as salted hashes on this device. They show who signed a record,
          but this is a shared-device deterrent, not server security — anyone with the device could clear app data.
          Easy-to-guess PINs (like 1234 or 1111) are not accepted.
        </p>
      </Card>
    </section>
  );
}
