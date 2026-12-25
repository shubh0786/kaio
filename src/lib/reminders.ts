import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { buildTodayTasks } from './todayTasks';

/**
 * Missed-check reminders — local only.
 *
 * Kaio has no backend, so nothing can push a notification while the app is
 * closed. What this provides instead:
 *  1. an in-app overdue escalation summary (banner on Today / Missed Tasks)
 *     whose severity rises with how many checks are overdue and how old the
 *     oldest one is, and
 *  2. an opt-in browser Notification, fired from the open app when checks
 *     are overdue (re-checked on an interval and when the tab regains focus).
 *
 * Copy shown to the user must keep that "while Kaio is open" caveat — never
 * imply server push.
 */

// Kept local to this module (kaio- prefix, so backups include it) rather
// than the shared storageKeys registry.
const REMINDERS_KEY = 'kaio-reminders-v1';

/** Re-notify at most this often while the app stays open (severity rises bypass it). */
const RENOTIFY_AFTER_MS = 4 * 60 * 60 * 1000;

/** Daily checks still undone after these hours count as missed for the banner. */
const DUE_ESCALATES_HOUR = 14; // 2pm — warning
const DUE_URGENT_HOUR = 18; // 6pm — danger

export type OverdueSeverity = 0 | 1 | 2 | 3; // none | warning | danger | critical

export interface OverdueSummary {
  /** Checks counted as overdue/missed right now (drives the banner). */
  count: number;
  /** Stored missed tasks whose due time has passed. */
  missedCount: number;
  /** Today's tasks already flagged overdue (e.g. 4-week review). */
  overdueToday: number;
  /** Today's daily checks not yet done (only counted once the day is late). */
  dueToday: number;
  /** Age of the oldest missed task, or null when none have a due time. */
  oldestAgeMs: number | null;
  severity: OverdueSeverity;
  title: string;
  message: string;
  /** Changes when the situation materially changes; used to dedupe notifications. */
  signature: string;
}

export interface OverdueInput {
  /** Due timestamps (ms) of stored missed tasks. */
  missedDueAts: number[];
  overdueToday: number;
  dueToday: number;
  now?: Date;
}

export function formatAge(ageMs: number): string {
  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Severity from count + age:
 *  1 warning  — anything overdue, or daily checks undone after 2pm
 *  2 danger   — 3+ overdue, oldest ≥24h, or daily checks undone after 6pm
 *  3 critical — 5+ overdue, or oldest ≥72h
 */
export function summarizeOverdue({ missedDueAts, overdueToday, dueToday, now = new Date() }: OverdueInput): OverdueSummary {
  const nowMs = now.getTime();
  const pastDue = missedDueAts.filter((t) => Number.isFinite(t) && t <= nowMs);
  const missedCount = pastDue.length;
  const oldestAgeMs = missedCount ? nowMs - Math.min(...pastDue) : null;

  const hour = now.getHours();
  const lateDue = hour >= DUE_ESCALATES_HOUR ? dueToday : 0;
  const count = missedCount + overdueToday + lateDue;

  let severity: OverdueSeverity = 0;
  if (count > 0) severity = 1;
  if (count >= 3 || (oldestAgeMs !== null && oldestAgeMs >= 24 * 3_600_000) ||
      (dueToday > 0 && hour >= DUE_URGENT_HOUR)) severity = Math.max(severity, 2) as OverdueSeverity;
  if (count >= 5 || (oldestAgeMs !== null && oldestAgeMs >= 72 * 3_600_000)) severity = 3;

  const parts: string[] = [];
  if (missedCount) {
    parts.push(`${plural(missedCount, 'missed check')}${oldestAgeMs !== null ? `, oldest ${formatAge(oldestAgeMs)} overdue` : ''}`);
  }
  if (overdueToday) parts.push(`${plural(overdueToday, 'task')} overdue today`);
  if (lateDue) parts.push(`${plural(lateDue, 'daily check')} still not done`);

  const title =
    severity === 3 ? 'Urgent: checks badly overdue' :
    severity === 2 ? 'Checks overdue — catch up now' :
    severity === 1 ? 'Missed checks need attention' : 'All checks up to date';
  const message = parts.length
    ? `${parts.join(' · ')}. Record them now so your diary is verifier-ready.`
    : 'No overdue checks.';

  return {
    count, missedCount, overdueToday, dueToday, oldestAgeMs, severity, title, message,
    signature: `${missedCount}/${overdueToday}/${lateDue}/s${severity}`,
  };
}

/** Due timestamps from the stored missed-tasks list (demo seed included when present). */
export function loadMissedDueAts(): number[] {
  const categories = load<{ tasks?: { due?: string }[] }[]>(STORAGE_KEYS.missedTasks, []);
  if (!Array.isArray(categories)) return [];
  return categories.flatMap((c) =>
    (c.tasks ?? []).map((t) => (t.due ? Date.parse(t.due) : NaN)).filter(Number.isFinite));
}

/**
 * Current overdue picture for the Today screen. Closed days return no today
 * tasks (buildTodayTasks handles that), so only historical missed tasks —
 * if any — still escalate.
 */
export function currentOverdueSummary(now = new Date()): OverdueSummary {
  const tasks = buildTodayTasks();
  return summarizeOverdue({
    missedDueAts: loadMissedDueAts(),
    overdueToday: tasks.filter((t) => t.status === 'overdue').length,
    // Only daily checks escalate by time of day; weekly/monthly ones don't.
    dueToday: tasks.filter((t) => t.due === 'Daily' && (t.status === 'due' || t.status === 'needs_action')).length,
    now,
  });
}

/* ------------------------------------------------------------------ */
/* Notification opt-in (local, while the app is open)                  */
/* ------------------------------------------------------------------ */

export type ReminderPermission = 'unsupported' | 'default' | 'granted' | 'denied';

interface ReminderPrefs {
  enabled: boolean;
  lastNotifiedAt?: number;
  lastSignature?: string;
  lastSeverity?: OverdueSeverity;
}

export function notificationPermission(): ReminderPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function remindersEnabled(): boolean {
  return load<ReminderPrefs>(REMINDERS_KEY, { enabled: false }).enabled === true;
}

function savePrefs(prefs: ReminderPrefs): void {
  try {
    save(REMINDERS_KEY, prefs);
  } catch {
    // Quota etc. — reminders are best-effort, never break the screen.
  }
}

/**
 * Ask for permission (must be called from a user gesture) and opt in.
 * Returns the resulting permission so the UI can explain denied/unsupported.
 */
export async function enableReminders(): Promise<ReminderPermission> {
  const current = notificationPermission();
  if (current === 'unsupported' || current === 'denied') return current;
  let permission: ReminderPermission = current;
  if (current === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = notificationPermission();
    }
  }
  if (permission === 'granted') {
    savePrefs({ ...load<ReminderPrefs>(REMINDERS_KEY, { enabled: false }), enabled: true });
  }
  return permission;
}

export function disableReminders(): void {
  savePrefs({ ...load<ReminderPrefs>(REMINDERS_KEY, { enabled: false }), enabled: false });
}

/** Fire one local notification. Prefers the service worker (required on Android). */
async function showLocalNotification(title: string, body: string): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const options: NotificationOptions = { body, tag: 'kaio-overdue-checks' };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall through to the page-level constructor.
  }
  try {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Confirmation shown once, right after the user opts in. */
export async function notifyRemindersOn(summary: OverdueSummary): Promise<void> {
  if (summary.count > 0) {
    await maybeNotifyOverdue(summary, true);
  } else {
    await showLocalNotification(
      'Kaio reminders on',
      'We will nudge you on this device if checks become overdue while Kaio is open.',
    );
  }
}

/**
 * Notify about overdue checks if opted in — deduped so the open app doesn't
 * nag: same situation re-notifies after 4 hours, a severity rise notifies
 * straight away. `force` (just opted in) bypasses the dedupe once.
 */
export async function maybeNotifyOverdue(summary: OverdueSummary, force = false): Promise<boolean> {
  if (summary.count === 0 || summary.severity === 0) return false;
  if (!remindersEnabled() || notificationPermission() !== 'granted') return false;

  const prefs = load<ReminderPrefs>(REMINDERS_KEY, { enabled: false });
  const now = Date.now();
  const severityRose = summary.severity > (prefs.lastSeverity ?? 0);
  const stale = !prefs.lastNotifiedAt || now - prefs.lastNotifiedAt >= RENOTIFY_AFTER_MS;
  if (!force && !severityRose && !stale) return false;
  // Reserve the slot before awaiting, so two mounted banners can't double-fire.
  savePrefs({ ...prefs, enabled: true, lastNotifiedAt: now, lastSignature: summary.signature, lastSeverity: summary.severity });
  return showLocalNotification(summary.title, summary.message);
}
