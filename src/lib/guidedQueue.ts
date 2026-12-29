import { format } from 'date-fns';
import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { loadClosedRanges } from './closedDays';
import { hasGeneratedTask, isOpeningDay, loadSetupConfig } from './setupConfig';
import { expiryAlerts, loadCertificates } from './expiry';
import { isClosedOn, loadWeeklyClosedRules } from './chompAdmin';
import { MAJESTIC_GROUPS } from './chompTemplate';
import {
  buildGuidedQueue, orderUnitsByWalk,
  type DueExtraInput, type GuidedQueue,
} from './guidedFlow';

/**
 * Assembles the guided due-queue from local storage. One loader shared by
 * GuidedFlow (the queue itself), TodayHome (due count on the Start button)
 * and App (zero-nav auto-start on open) so the three can never disagree
 * about what is due. Due windows mirror todayTasks.ts exactly.
 */

export interface LoadedGuidedQueue {
  queue: GuidedQueue;
  units: Unit[];
  /** Units in walk order (for the walk-order editor). */
  walkUnits: Unit[];
  closed: boolean;
  date: string;
}

interface DiaryEntryShape {
  openingChecks: boolean[]; closingChecks: boolean[];
}

/**
 * M15 crash guards: stored lists may hold crafted/corrupt shapes (numeric
 * `date`, non-object rows) from an old restore. The guided queue loads at
 * app open, so nothing here may throw on shape — bad rows are skipped,
 * never fatal.
 */
function plainList<T>(key: string): T[] {
  const value = load<unknown>(key, []);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (e): e is T => Boolean(e) && typeof e === 'object' && !Array.isArray(e),
  );
}

const dateStr = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined;

/** True when any dated entry falls within `days` before (and incl.) `today`. */
function doneWithin(entries: { date?: unknown }[], today: string, days: number): boolean {
  if (!Array.isArray(entries)) return false;
  const start = new Date(`${today}T12:00:00`).getTime() - (days - 1) * 86400000;
  const end = new Date(`${today}T12:00:00`).getTime();
  return entries.some((e) => {
    const date = e && typeof e === 'object' ? dateStr(e.date) : undefined;
    if (!date) return false;
    const t = new Date(`${date}T12:00:00`).getTime();
    return Number.isFinite(t) && t >= start && t <= end;
  });
}

export function loadWalkOrder(): string[] {
  const order = load<string[]>(STORAGE_KEYS.unitWalkOrder, []);
  return Array.isArray(order) ? order.filter((id) => typeof id === 'string') : [];
}

export function saveWalkOrder(ids: string[]): void {
  save(STORAGE_KEYS.unitWalkOrder, ids);
}

/** Due/review ids skipped today (see GuidedQueueInput.snoozedIds). */
export function loadSnoozedIds(today: string): string[] {
  const snooze = load<Record<string, string>>(STORAGE_KEYS.guidedSnooze, {});
  if (!snooze || typeof snooze !== 'object' || Array.isArray(snooze)) return [];
  return Object.keys(snooze).filter((id) => snooze[id] === today);
}

export function snoozeGuidedItem(id: string, today: string): void {
  const snooze = load<Record<string, string>>(STORAGE_KEYS.guidedSnooze, {});
  const next: Record<string, string> = {};
  // Keep only today's snoozes so the map never grows stale entries.
  for (const [k, v] of Object.entries(snooze ?? {})) if (v === today) next[k] = v;
  next[id] = today;
  save(STORAGE_KEYS.guidedSnooze, next);
}

export function loadGuidedQueue(opts: { recheck?: boolean; now?: Date } = {}): LoadedGuidedQueue {
  const now = opts.now ?? new Date();
  const today = format(now, 'yyyy-MM-dd');
  const setupConfig = loadSetupConfig();
  // Closed range, or a non-trading weekday from setup opening days.
  const closed = isClosedOn(today, loadClosedRanges(), loadWeeklyClosedRules()) || !isOpeningDay(today, setupConfig);

  // Sanitize units: corrupt/legacy rows (string temps, missing name,
  // inverted range) must never crash the temp step — coerce or drop.
  const units = plainList<Unit>(STORAGE_KEYS.tempUnits)
    .filter((u) => typeof u.id === 'string' && u.id)
    .map((u) => {
      const min = Number(u.minTemp); const max = Number(u.maxTemp);
      const lo = Number.isFinite(min) ? min : 0;
      const hi = Number.isFinite(max) ? max : 5;
      return { ...u, name: typeof u.name === 'string' && u.name.trim() ? u.name : 'Fridge',
        minTemp: Math.min(lo, hi), maxTemp: Math.max(lo, hi) };
    });
  const records = plainList<TemperatureRecord>(STORAGE_KEYS.tempRecords);
  const diaryRaw = load<unknown>(STORAGE_KEYS.diaryChecks, {});
  const diaryAll: Record<string, DiaryEntryShape> =
    diaryRaw && typeof diaryRaw === 'object' && !Array.isArray(diaryRaw)
      ? (diaryRaw as Record<string, DiaryEntryShape>)
      : {};
  const cleaning = plainList<{ date: string; task?: string }>(STORAGE_KEYS.cleaningLog);

  // Full due-queue extras (open/skip in Guided, never auto-completed).
  // Cooking/cooling/calibration/deep-clean follow the setup-generated
  // configuration exactly as Today does; legacy venues without a config
  // are not nagged for processes they never said they do.
  const dueExtras: DueExtraInput[] = [];
  if (hasGeneratedTask(setupConfig, 'cooking') || hasGeneratedTask(setupConfig, 'reheating')) {
    const checks = plainList<{ date: string }>(STORAGE_KEYS.weeklyCookingChecks);
    const both = hasGeneratedTask(setupConfig, 'cooking') && hasGeneratedTask(setupConfig, 'reheating');
    dueExtras.push({
      id: 'due-cooking', dueKind: 'cooking',
      label: both ? 'Cooking & reheating validation due' : hasGeneratedTask(setupConfig, 'cooking') ? 'Cooking validation due' : 'Reheating validation due',
      detail: 'Weekly check — open the cooking form to record a validated batch.',
      tab: 'cooking',
      due: !doneWithin(checks, today, 7),
    });
  }
  if (hasGeneratedTask(setupConfig, 'cooling')) {
    const checks = plainList<{ date: string }>(STORAGE_KEYS.weeklyCoolingChecks);
    dueExtras.push({
      id: 'due-cooling', dueKind: 'cooling',
      label: 'Cooling validation due',
      detail: 'Weekly check — open the cooling form to record a validated batch.',
      tab: 'cooling',
      due: !doneWithin(checks, today, 7),
    });
  }
  if (hasGeneratedTask(setupConfig, 'calibration')) {
    const calibrations = plainList<{ date: string }>(STORAGE_KEYS.calibrations);
    dueExtras.push({
      id: 'due-calibration', dueKind: 'calibration',
      label: 'Thermometer calibration due',
      detail: 'Monthly check — open calibration to record the ice-point check.',
      tab: 'calibration',
      due: !doneWithin(calibrations, today, 30),
    });
  }
  if (hasGeneratedTask(setupConfig, 'cleaning-deep')) {
    const deep = cleaning.filter((c) => /deep/i.test(typeof c.task === 'string' ? c.task : ''));
    dueExtras.push({
      id: 'due-cleaning-deep', dueKind: 'cleaning-deep',
      label: 'Weekly deep clean due',
      detail: 'Open the cleaning log to record this week’s deep clean.',
      tab: 'cleaning',
      due: !doneWithin(deep, today, 7),
    });
  }
  // Chomp parity groups (Majestic template): Facility, Staffing, cleaning
  // checklists join the guided queue as open/skip items.
  for (const g of MAJESTIC_GROUPS.filter((x) => ['facility', 'staffing', 'daily-cleaning', 'weekly-cleaning'].includes(x.id))) {
    const weekly = g.items.every((i) => i.frequency.startsWith('weekly'));
    // A partial checklist (some jobs ticked, Done) must NOT clear the
    // group — unticked jobs stay due and come back. Only a full
    // checklist entry for this group clears it (daily-cleaning also
    // clears on a plain daily-cleaning log entry, as before).
    const fullChecklist = cleaning.filter((c) => {
      const m = typeof c.task === 'string'
        ? c.task.match(new RegExp(`^${g.label} checklist \\(guided\\): (\\d+)/(\\d+)`))
        : null;
      return m !== null && m[1] === m[2];
    });
    const plainCleaningToday = g.id === 'daily-cleaning' && cleaning.some(
      (c) => c.date === today && !(typeof c.task === 'string' && c.task.includes('checklist (guided)')),
    );
    dueExtras.push({
      id: `due-chomp-${g.id}`, dueKind: 'chomp-group',
      label: `${g.label} checklist due`,
      detail: g.items.map((i) => i.label).slice(0, 4).join(' · ') + (g.completeAll ? ' — Select all available.' : ''),
      tab: g.id.includes('cleaning') ? 'cleaning' : g.id === 'staffing' ? 'staff' : 'daily-records',
      due: weekly ? !doneWithin(fullChecklist, today, 7) : !(plainCleaningToday || fullChecklist.some((c) => c.date === today)),
    });
  }
  // Certificate / training / registration expiry: one queue item per
  // expired or expiring-within-30-days certificate, most urgent first.
  const certs = loadCertificates().filter(
    (c) => typeof c?.name === 'string' && typeof c?.expiryDate === 'string',
  );
  for (const info of expiryAlerts(certs, today)) {
    dueExtras.push({
      id: `due-expiry-${info.cert.id}`, dueKind: 'expiry',
      label: info.state === 'expired' ? 'Certificate expired' : 'Certificate expiring soon',
      detail: info.message,
      tab: 'verify',
      due: true,
    });
  }

  // 4-week review anchor (same rule as Today).
  const reviews = plainList<{ periodEnd?: unknown; date?: unknown }>(STORAGE_KEYS.reviews);
  let reviewDaysOverdue: number | undefined;
  const lastReview = reviews[reviews.length - 1];
  const reviewAnchor = reviews.length > 0
    ? dateStr(lastReview.periodEnd) || dateStr(lastReview.date)
    : hasGeneratedTask(setupConfig, 'review') ? dateStr(setupConfig!.generatedAt) : undefined;
  if (reviewAnchor) {
    reviewDaysOverdue = Math.floor(
      (new Date(`${today}T12:00:00`).getTime() - new Date(`${reviewAnchor}T12:00:00`).getTime()) / 86400000,
    );
  }

  const walkOrder = loadWalkOrder();
  const queue = buildGuidedQueue({
    units,
    records,
    diary: (() => {
      const entry = diaryAll[today];
      if (!entry || typeof entry !== 'object') return undefined;
      return {
        openingChecks: Array.isArray(entry.openingChecks) ? entry.openingChecks.map((v) => v === true) : [],
        closingChecks: Array.isArray(entry.closingChecks) ? entry.closingChecks.map((v) => v === true) : [],
      };
    })(),
    cleaningToday: cleaning.filter((c) => c.date === today).length,
    reviewDaysOverdue,
    date: today,
    hour: now.getHours(),
    closed,
    recheck: opts.recheck ?? false,
    includeDiary: !setupConfig || hasGeneratedTask(setupConfig, 'diary'),
    includeCleaning: !setupConfig || hasGeneratedTask(setupConfig, 'cleaning'),
    dueExtras,
    walkOrder,
    snoozedIds: loadSnoozedIds(today),
  });

  return { queue, units, walkUnits: orderUnitsByWalk(units, walkOrder), closed, date: today };
}
