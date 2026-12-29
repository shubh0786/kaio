import { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { clearPinSession, pinsEnabled, type SignOff } from '../lib/pinAuth';
import { livePinSessionWithinCap } from '../lib/auditTrail';
import { clearRoleSession, loadRoleSession } from '../lib/roles';

/**
 * Visible PIN identity + lock/switch for staff-facing screens (M4).
 *
 * Shift handover must never silently sign as the previous person: this
 * bar always shows who records will sign as, and Lock / switch ends the
 * PIN session immediately so the next record asks for a PIN (whoever is
 * actually holding the tablet). It also enforces the absolute session
 * cap on its periodic re-check, so an over-cap session visibly drops
 * instead of lingering in the header.
 *
 * Renders nothing when PIN sign-off is off (records are unsigned then;
 * there is no identity to lock). `signOff` is an optional just-entered
 * stamp for "ask every time" mode, where no session is stored — pass it
 * only while that stamp can still sign. `onLock` lets the host screen
 * react (e.g. Guided checks re-prompt without losing the queue).
 *
 * Wiring: render in the staff shell (App.tsx staff header / above the
 * staff views) so it is visible outside Guided checks too.
 */
export default function StaffLockBar({
  signOff = null,
  onLock,
  className = '',
}: {
  signOff?: SignOff | null;
  onLock?: () => void;
  className?: string;
}) {
  const [, setTick] = useState(0);

  // Re-check expiry/cap while the screen sits open (handover, idle tablet).
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (!pinsEnabled()) return null;

  const session = livePinSessionWithinCap();
  const signedInAs = session?.staffName || loadRoleSession()?.name || (signOff?.signed ? signOff.staffName : null);

  const lock = () => {
    clearRoleSession();
    clearPinSession();
    window.dispatchEvent(new CustomEvent('kaio-role-locked'));
    setTick((t) => t + 1);
    onLock?.();
  };

  return (
    <div
      className={`flex items-center gap-2 min-w-0 rounded-xl px-3 py-2 ${className}`}
      style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      role="status"
      aria-label={signedInAs ? `Signed in as ${signedInAs}` : 'Not signed in'}
    >
      <span
        className="grid place-items-center w-8 h-8 rounded-full shrink-0"
        style={{
          background: signedInAs ? 'rgba(22,163,74,0.12)' : 'rgba(245,158,11,0.14)',
          color: signedInAs ? 'var(--navy)' : '#d97706',
        }}
        aria-hidden="true"
      >
        {signedInAs ? <ShieldCheck size={16} /> : <Lock size={16} />}
      </span>
      <p className="flex-1 min-w-0 text-sm leading-snug break-words" style={{ color: 'var(--text)' }}>
        {signedInAs ? (
          <>Signed in as <strong>{signedInAs}</strong></>
        ) : (
          <>Not signed in <span style={{ color: 'var(--text-muted)' }}>— next record will ask for a PIN</span></>
        )}
      </p>
      {signedInAs && (
        <button
          type="button"
          onClick={lock}
          className="motion-tap flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg text-sm font-semibold shrink-0 whitespace-nowrap"
          style={{ color: 'var(--navy)', border: '1px solid var(--border)' }}
          aria-label={`Lock / switch user (signed in as ${signedInAs})`}
        >
          <Lock size={15} /> Lock / switch
        </button>
      )}
    </div>
  );
}
