import { useEffect, useState } from 'react';
import { AlarmClock, Bell, BellOff, BellRing } from 'lucide-react';
import { AlertBanner } from './ui/AlertBanner';
import {
  currentOverdueSummary,
  disableReminders,
  enableReminders,
  maybeNotifyOverdue,
  notificationPermission,
  notifyRemindersOn,
  remindersEnabled,
  type OverdueSummary,
  type ReminderPermission,
} from '../lib/reminders';

/**
 * Overdue escalation banner + local-reminder opt-in.
 *
 * The overdue escalation renders on Today (via TodayAlerts, alert only)
 * and at the top of Missed Tasks; the notification opt-in + explanation
 * live in Settings (`alwaysShow`), not on Today.
 * Pass `summary` to drive it from a screen's own data (Missed Tasks, so
 * moving a task to the diary updates the banner immediately); otherwise it
 * computes the current picture itself and re-checks every minute and when
 * the tab becomes visible again, firing a local notification if the user
 * opted in. Reminders only work while Kaio is open — there is no backend
 * push — and the copy says so.
 */
export function OverdueReminderBanner({
  summary: given,
  onDark = false,
  showOptIn = true,
  alwaysShow = false,
}: {
  summary?: OverdueSummary;
  onDark?: boolean;
  /** Notification opt-in + explanation row (Settings / Missed Tasks, not Today). */
  showOptIn?: boolean;
  /** Settings entry point: show the opt-in/state row even when nothing is overdue. */
  alwaysShow?: boolean;
}) {
  const [, setTick] = useState(0);
  const [permission, setPermission] = useState<ReminderPermission>(notificationPermission);
  const [enabled, setEnabled] = useState<boolean>(remindersEnabled);
  const [notice, setNotice] = useState('');

  const summary = given ?? currentOverdueSummary();
  const { count, severity, signature } = summary;

  // Re-check while open: overdue state changes with the clock, not just edits.
  useEffect(() => {
    if (given) return;
    const timer = setInterval(() => setTick((t) => t + 1), 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [given]);

  // Local notification when overdue (deduped/throttled in the lib).
  useEffect(() => {
    if (count > 0 && enabled && permission === 'granted') {
      void maybeNotifyOverdue(summary);
    }
    // signature/severity capture material changes; summary identity changes each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, severity, signature, enabled, permission]);

  const turnOn = async () => {
    const result = await enableReminders();
    setPermission(result);
    if (result === 'granted') {
      setEnabled(true);
      setNotice('');
      await notifyRemindersOn(summary);
    } else if (result === 'denied') {
      setNotice('Notifications are blocked for Kaio in this browser. Allow them in your browser/site settings, then turn reminders on here.');
    } else if (result === 'unsupported') {
      setNotice('This browser does not support notifications, so the banner above is your reminder.');
    }
  };

  const turnOff = () => {
    disableReminders();
    setEnabled(false);
    setNotice('');
  };

  const muted = onDark ? '#cbd5e1' : 'var(--text-muted)';
  const faint = onDark ? '#94a3b8' : 'var(--text-faint)';
  const accent = onDark ? '#5eead4' : 'var(--navy)';

  const optInRow = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
      {permission === 'unsupported' ? (
        <span className="text-xs" style={{ color: muted }}>
          Notifications aren't supported in this browser — this banner is your reminder.
        </span>
      ) : permission === 'denied' ? (
        <span className="text-xs" style={{ color: muted }}>
          Notifications are blocked for Kaio in this browser. Allow them in browser/site settings to get reminders.
        </span>
      ) : enabled && permission === 'granted' ? (
        <>
          <span className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: accent }}>
            <BellRing size={14} /> Reminders on for this device
          </span>
          <button type="button" onClick={turnOff} className="text-xs font-semibold underline inline-flex items-center gap-1" style={{ color: muted }}>
            <BellOff size={14} /> Turn off
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => void turnOn()}
          className="text-xs font-semibold inline-flex items-center gap-1 px-3 py-1.5 rounded-full border"
          style={{ borderColor: accent, color: accent }}
        >
          <Bell size={14} /> Remind me about missed checks
        </button>
      )}
      <span className="text-[11px]" style={{ color: faint }}>
        Local only — Kaio can remind you while it's open on this device; it can't send push notifications when closed.
      </span>
      {notice && (
        <span className="text-xs w-full" role="status" style={{ color: muted }}>{notice}</span>
      )}
    </div>
  );

  if (count === 0) {
    if (!showOptIn) return null;
    // Nothing overdue: still offer the opt-in (quietly), unless already on
    // or it can't be used here — no point nagging about blocked/unsupported.
    // In Settings (alwaysShow) the current state always stays visible.
    if (!alwaysShow && ((enabled && permission === 'granted') || permission === 'unsupported' || permission === 'denied')) return null;
    return <div className={alwaysShow ? '' : 'mb-4'}>{optInRow}</div>;
  }

  return (
    <div className="mb-4">
      <AlertBanner
        variant={severity >= 2 ? 'danger' : 'warning'}
        title={summary.title}
        icon={AlarmClock}
      >
        {summary.message}
      </AlertBanner>
      {showOptIn && optInRow}
    </div>
  );
}
