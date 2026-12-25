import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  AlarmClock, Bell, BellOff, Check, ChevronRight, Clock, ShieldAlert,
} from 'lucide-react';
import {
  acknowledgeEscalation,
  buildEscalations,
  clearEscalationAck,
  loadEscalationAcks,
  managerAlertList,
  snoozeEscalation,
  todayTasksToEscalationTasks,
  unacknowledgedCount,
  DEFAULT_SNOOZE_MINUTES,
  ESCALATION_LEVEL_LABELS,
  type Escalation,
  type EscalationAcks,
  type EscalationLevel,
  type EscalationTaskInput,
} from '../lib/escalations';
import { buildTodayTasks } from '../lib/todayTasks';
import {
  currentOverdueSummary,
  disableReminders,
  enableReminders,
  formatAge,
  notificationPermission,
  notifyRemindersOn,
  remindersEnabled,
  type ReminderPermission,
} from '../lib/reminders';
import type { Tab } from '../lib/nav';

/**
 * Manager alert list — per-check escalations (due soon → critical),
 * styled to sit inside / alongside the TodayHome manager dashboard
 * panel (navy gradient, teal accents, amber/red level pills).
 *
 * By default it reads the device itself: today's tasks
 * (buildTodayTasks, adapted by todayTasksToEscalationTasks) plus the
 * stored missed-tasks list, via managerAlertList(). Pass `tasks` to
 * drive it from another screen's data instead. Acknowledge/snooze
 * persist on this device only (kaio-escalation-acks); the notification
 * toggle reuses reminders.ts opt-in, which only fires while Kaio is
 * open — the copy says so, never implying server push.
 */

/* Level pill + icon-tile colours, following TodayHome's Due Checks /
   Expiry Alerts pills (amber = due, red = overdue). */
const LEVEL_STYLES: Record<Exclude<EscalationLevel, 'ok'>, { pillBg: string; pillFg: string; tileBg: string; tileFg: string }> = {
  due_soon: { pillBg: 'rgba(245,158,11,0.22)', pillFg: '#fcd34d', tileBg: 'rgba(245,158,11,0.18)', tileFg: '#fbbf24' },
  overdue: { pillBg: 'rgba(249,115,22,0.24)', pillFg: '#fdba74', tileBg: 'rgba(249,115,22,0.18)', tileFg: '#fb923c' },
  escalated: { pillBg: 'rgba(239,68,68,0.22)', pillFg: '#fca5a5', tileBg: 'rgba(239,68,68,0.18)', tileFg: '#f87171' },
  critical: { pillBg: '#ef4444', pillFg: '#ffffff', tileBg: 'rgba(239,68,68,0.28)', tileFg: '#fecaca' },
};

function dueText(alert: Escalation): string {
  const when = format(new Date(alert.dueAt), 'EEE h:mm a');
  if (alert.level === 'due_soon') {
    return alert.dueInMs > 0 ? `Due ${when} · in ${formatAge(alert.dueInMs)}` : `Due ${when} · now`;
  }
  return `Due ${when} · ${formatAge(alert.overdueMs)} overdue`;
}

export interface EscalationCardProps {
  /** Drive the card from these tasks instead of reading storage. */
  tasks?: EscalationTaskInput[];
  /** Open the tab that fixes a task (rows without a tab aren't tappable). */
  onOpen?: (tab: Tab) => void;
  /** Render nothing when there are no alerts (default: show the all-clear). */
  hideWhenClear?: boolean;
  className?: string;
}

export default function EscalationCard({ tasks, onOpen, hideWhenClear = false, className = '' }: EscalationCardProps) {
  const [, setMinuteTick] = useState(0);
  const [acks, setAcks] = useState<EscalationAcks>(loadEscalationAcks);
  const [permission, setPermission] = useState<ReminderPermission>(notificationPermission);
  const [enabled, setEnabled] = useState<boolean>(remindersEnabled);
  const [notice, setNotice] = useState('');

  // Levels rise with the clock, not just edits — re-check each minute
  // and when the tab becomes visible again (same cadence as
  // OverdueReminderBanner).
  useEffect(() => {
    const timer = setInterval(() => setMinuteTick((t) => t + 1), 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setMinuteTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const now = new Date();
  const alerts = tasks
    ? buildEscalations(tasks, now, { acks })
    : managerAlertList(now, todayTasksToEscalationTasks(buildTodayTasks(), now));
  const needsAction = unacknowledgedCount(alerts);

  const turnOn = async () => {
    const result = await enableReminders();
    setPermission(result);
    if (result === 'granted') {
      setEnabled(true);
      setNotice('');
      await notifyRemindersOn(currentOverdueSummary());
    } else if (result === 'denied') {
      setNotice('Notifications are blocked for Kaio in this browser. Allow them in your browser/site settings, then turn reminders on here.');
    } else if (result === 'unsupported') {
      setNotice('This browser does not support notifications, so this card is your reminder.');
    }
  };

  const turnOff = () => {
    disableReminders();
    setEnabled(false);
    setNotice('');
  };

  const toggleNotifications = () => {
    if (enabled && permission === 'granted') turnOff();
    else void turnOn();
  };

  if (hideWhenClear && alerts.length === 0) return null;

  const notificationsOn = enabled && permission === 'granted';
  const toggleUsable = permission !== 'unsupported' && permission !== 'denied';

  return (
    <section
      aria-label="Manager alerts"
      className={`relative overflow-hidden rounded-[28px] text-white shadow-xl min-w-0 max-w-full ${className}`}
      style={{ background: 'linear-gradient(165deg, #0a2e4a 0%, #062a3c 55%, #04222e 100%)' }}
    >
      <div className="relative p-3.5 min-[400px]:p-4 sm:p-5 min-w-0">
        {/* Header, mirroring TodayHome's Due Checks / Expiry Alerts rows */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2 min-w-0">
          <h2 className="flex items-center gap-2 text-base font-bold min-w-0 break-words">
            <ShieldAlert size={18} className="text-teal-300" />
            Manager Alerts
            {needsAction > 0 && (
              <span
                className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#ef4444' }} />
                {needsAction}
              </span>
            )}
          </h2>
          <span className="text-[11px] font-semibold text-white/55 shrink-0 whitespace-nowrap">
            {alerts.length === 0
              ? 'All clear'
              : needsAction === 0
                ? 'All acknowledged'
                : `${needsAction} need${needsAction === 1 ? 's' : ''} action`}
          </span>
        </div>

        {/* Alert list */}
        <div
          className="rounded-3xl overflow-hidden"
          style={{ background: 'rgba(8,47,73,0.45)', border: '1px solid rgba(148,197,255,0.14)' }}
        >
          {alerts.length === 0 ? (
            <p className="flex items-center gap-2 text-sm leading-snug break-words text-white/80 px-3 min-[400px]:px-4 py-4">
              <Check size={16} className="text-teal-300 shrink-0" />
              No checks need escalation — nothing due soon or overdue.
            </p>
          ) : (
            alerts.map((alert, i) => {
              const style = LEVEL_STYLES[alert.level as Exclude<EscalationLevel, 'ok'>];
              const tappable = Boolean(onOpen && alert.tab);
              const rowBody = (
                <>
                  <span
                    className="w-10 h-10 min-[400px]:w-11 min-[400px]:h-11 rounded-2xl flex items-center justify-center shrink-0"
                    style={{ background: style.tileBg, color: style.tileFg, opacity: alert.acknowledged ? 0.55 : 1 }}
                  >
                    {alert.level === 'due_soon' ? <Clock size={21} /> : <AlarmClock size={21} />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className={`block text-sm font-bold leading-tight line-clamp-2 [overflow-wrap:anywhere] ${alert.acknowledged ? 'text-white/60' : ''}`}>
                      {alert.label}
                    </span>
                    <span className="block text-xs text-white/60 leading-snug line-clamp-2 break-words [overflow-wrap:anywhere]">
                      {alert.location ? `${alert.location} · ` : ''}{dueText(alert)}
                    </span>
                  </span>
                  <span
                    className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 max-w-[104px] text-center leading-tight break-words"
                    style={{ background: style.pillBg, color: style.pillFg, opacity: alert.acknowledged ? 0.6 : 1 }}
                  >
                    {ESCALATION_LEVEL_LABELS[alert.level]}
                  </span>
                  {tappable && <ChevronRight size={16} className="text-white/40 shrink-0 hidden min-[400px]:block" />}
                </>
              );
              return (
                <div
                  key={alert.id}
                  className="px-3 min-[400px]:px-4 py-3 min-w-0"
                  style={i > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}
                >
                  {tappable ? (
                    <button
                      type="button"
                      onClick={() => onOpen?.(alert.tab as Tab)}
                      className="w-full min-w-0 min-h-[56px] flex items-center gap-2.5 min-[400px]:gap-3 text-left"
                      aria-label={`${alert.label}, ${ESCALATION_LEVEL_LABELS[alert.level]} — open`}
                    >
                      {rowBody}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2.5 min-[400px]:gap-3 min-w-0 min-h-[56px]">{rowBody}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 min-[400px]:pl-14 min-w-0">
                    {alert.acknowledged ? (
                      <>
                        <span className="text-xs font-semibold inline-flex min-h-11 items-center gap-1 leading-snug break-words" style={{ color: '#5eead4' }}>
                          <Check size={14} /> Acknowledged
                          {alert.acknowledgedAt
                            ? ` ${format(new Date(alert.acknowledgedAt), 'h:mm a')}`
                            : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAcks(clearEscalationAck(alert.id))}
                          className="text-xs font-semibold underline text-white/60 inline-flex min-h-11 items-center px-2"
                        >
                          Undo
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setAcks(acknowledgeEscalation(alert.id, alert.level))}
                          className="text-xs font-semibold inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full border leading-tight text-center"
                          style={{ borderColor: 'rgba(94,234,212,0.55)', color: '#5eead4' }}
                        >
                          Acknowledge
                        </button>
                        <button
                          type="button"
                          onClick={() => setAcks(snoozeEscalation(alert.id, DEFAULT_SNOOZE_MINUTES))}
                          className="text-xs font-semibold underline text-white/60 inline-flex min-h-11 items-center px-2"
                        >
                          Snooze {DEFAULT_SNOOZE_MINUTES} min
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Notification opt-in (reminders.ts) */}
        <div className="flex items-center justify-between gap-3 mt-3 min-w-0">
          <span className="flex items-center gap-2 text-[13px] font-semibold min-w-0 flex-1 leading-snug">
            {notificationsOn ? <Bell size={16} className="text-teal-300 shrink-0" /> : <BellOff size={16} className="text-white/50 shrink-0" />}
            <span className="min-w-0 break-words">
              {permission === 'unsupported'
                ? "Notifications aren't supported in this browser"
                : permission === 'denied'
                  ? 'Notifications are blocked for Kaio in this browser'
                  : notificationsOn
                    ? 'Reminders on for this device'
                    : 'Remind me about missed checks'}
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={notificationsOn}
            aria-label="Missed-check reminders on this device"
            disabled={!toggleUsable}
            onClick={toggleNotifications}
            className="relative w-11 h-6 rounded-full shrink-0 ml-1 transition-colors disabled:opacity-40 before:absolute before:-inset-y-2.5 before:-inset-x-1.5 before:content-['']"
            style={{ background: notificationsOn ? '#0d9488' : 'rgba(255,255,255,0.18)' }}
          >
            <span
              className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all"
              style={{ left: notificationsOn ? 22 : 2 }}
            />
          </button>
        </div>
        <p className="text-[11px] leading-snug break-words text-white/50 mt-1.5">
          Local only — Kaio can remind you while it's open on this device; it can't send push
          notifications when closed. Acknowledging or snoozing affects this device only.
        </p>
        {notice && (
          <p className="text-xs leading-snug break-words text-white/70 mt-1" role="status">{notice}</p>
        )}
      </div>
    </section>
  );
}
