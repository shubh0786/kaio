import { format } from 'date-fns';
import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { isClosedDay, loadClosedRanges } from './closedDays';
import { hasGeneratedTask, isOpeningDay, loadSetupConfig } from './setupConfig';
import { listCorrectiveActions, type CorrectiveAction } from './correctiveActions';
import { daysUntil, expiryAlerts, loadCertificates, type Certificate } from './expiry';
import { isInRange } from './chillerGrid';
import type { TemperatureRecord, Unit } from '../temp-log/types';

/**
 * Exception-first manager board: one ranked list of everything that needs a
 * manager's attention right now, instead of making them scan every module.
 *
 * Sources (all existing Kaio data, nothing new is stored):
 *  - overdue / missed tasks — today's overdue + needs-action items (the
 *    TodayTask shape from lib/todayTasks, injected or derived below),
 *    daily checks still undone late in the day (same 2pm/6pm escalation as
 *    lib/reminders), and the stored missed-tasks categories
 *    (kaio-missed-tasks-v1, shape from components/MissedTasksAlerts).
 *  - recent out-of-range temperatures — last 7 days, one item per unit
 *    (same window as lib/trends), skipped once a corrective action exists
 *    for that reading (a follow-up then surfaces as a corrective item
 *    instead, so one failure never appears twice).
 *  - unresolved corrective actions — followUpNeeded ones, aged.
 *  - expiring certificates / training — expiryAlerts() (expired or
 *    ≤30 days), plus training records carrying an expiryDate if present
 *    (the current StaffTraining shape has none; training expiry normally
 *    arrives as a 'training' certificate).
 *
 * Severity follows lib/reminders: 3 = critical, 2 = urgent, 1 = watch.
 * buildExceptionsFrom() is pure (injected data, unit-tested);
 * buildExceptions() is the thin storage-reading wrapper.
 */

export type ExceptionKind = 'overdue' | 'out_of_range' | 'corrective' | 'expiring';

/** 3 = critical, 2 = urgent, 1 = watch (same scale as lib/reminders). */
export type ExceptionSeverity = 1 | 2 | 3;

export interface ExceptionItem {
  id: string;
  kind: ExceptionKind;
  title: string;
  detail: string;
  /** Who owns it, when the source record names someone. */
  owner?: string;
  /** Short due/age label, e.g. "Overdue", "Missed · 2 days ago", "12d left". */
  dueLabel: string;
  severity: ExceptionSeverity;
  /** One-tap button label, e.g. "Recheck". */
  actionLabel: string;
  /** Hash route to open, e.g. "#/app/temps" (see lib/route). */
  route: string;
}

export const EXCEPTION_KIND_LABELS: Record<ExceptionKind, string> = {
  overdue: 'Overdue',
  out_of_range: 'Out of range',
  corrective: 'Corrective action',
  expiring: 'Expiring',
};

export const EXCEPTION_SEVERITY_LABELS: Record<ExceptionSeverity, string> = {
  3: 'Critical',
  2: 'Urgent',
  1: 'Watch',
};

/**
 * Structural subset of lib/todayTasks' TodayTask the board needs (icon not
 * required). Declared locally, not imported: todayTasks/nav transitively
 * pull in route.ts (import.meta) and a .tsx type, which the CommonJS
 * node:test build (scripts/run-tests.mjs) cannot compile. A real
 * TodayTask[] is assignable to this shape.
 */
export interface ExceptionTodayTask {
  id: string;
  label: string;
  location?: string;
  due: string;
  status: 'completed' | 'due' | 'overdue' | 'needs_action';
  /** Module tab id, e.g. 'temps' (lib/nav Tab). */
  tab: string;
}

/** Stored missed-tasks shape (components/MissedTasksAlerts). */
export interface ExceptionMissedCategory {
  id: string;
  name: string;
  tasks: { id: string; name: string; due: string }[];
}

/** Training record; expiryDate is optional/future — see header note. */
export interface ExceptionTrainingRecord {
  id?: string;
  staffName?: string;
  topic?: string;
  date?: string;
  expiryDate?: string;
}

export interface ExceptionInput {
  now?: Date;
  todayTasks?: readonly ExceptionTodayTask[];
  missedCategories?: readonly ExceptionMissedCategory[];
  units?: readonly Unit[];
  tempRecords?: readonly TemperatureRecord[];
  correctiveActions?: readonly CorrectiveAction[];
  certificates?: readonly Certificate[];
  trainingRecords?: readonly ExceptionTrainingRecord[];
}

const route = (tab: string): string => `#/app/${tab}`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const fmtTemp = (n: number) => `${Number(n.toFixed(1))}°C`;

/** Whole days from `date` (yyyy-MM-dd) to `today`; NaN-safe (returns 0). */
function ageDays(date: string, today: string): number {
  const days = daysUntil(today, date.slice(0, 10));
  return Number.isFinite(days) ? days : 0;
}

function ageLabel(ageMs: number): string {
  const hours = Math.floor(ageMs / 3_600_000);
  if (hours < 1) return 'under an hour ago';
  if (hours < 24) return `${plural(hours, 'hour')} ago`;
  return `${plural(Math.floor(hours / 24), 'day')} ago`;
}

/* ------------------------------------------------------------------ */
/* Sorting + counts                                                    */
/* ------------------------------------------------------------------ */

/** Within one severity: live food-safety failures first, paperwork last. */
const KIND_PRIORITY: Record<ExceptionKind, number> = {
  out_of_range: 0,
  corrective: 1,
  overdue: 2,
  expiring: 3,
};

/**
 * Most severe first; ties broken by kind priority, then id so the order is
 * stable and deterministic. Returns a new array; input is not mutated.
 */
export function sortExceptions(items: readonly ExceptionItem[]): ExceptionItem[] {
  return [...items].sort(
    (a, b) =>
      b.severity - a.severity ||
      KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind] ||
      a.id.localeCompare(b.id),
  );
}

export interface SeverityCounts {
  total: number;
  /** severity 3 */
  critical: number;
  /** severity 2 */
  urgent: number;
  /** severity 1 */
  watch: number;
}

export function severityCounts(items: readonly ExceptionItem[]): SeverityCounts {
  const counts: SeverityCounts = { total: items.length, critical: 0, urgent: 0, watch: 0 };
  for (const item of items) {
    if (item.severity === 3) counts.critical++;
    else if (item.severity === 2) counts.urgent++;
    else counts.watch++;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Builders per source                                                 */
/* ------------------------------------------------------------------ */

// Daily checks only become exceptions once the day is late — the same
// escalation hours as lib/reminders (DUE_ESCALATES_HOUR / DUE_URGENT_HOUR).
const DUE_ESCALATES_HOUR = 14;
const DUE_URGENT_HOUR = 18;

function overdueFromTodayTasks(
  tasks: readonly ExceptionTodayTask[],
  now: Date,
): ExceptionItem[] {
  const items: ExceptionItem[] = [];
  for (const task of tasks) {
    if (task.status === 'completed') continue;
    const title = task.location ? `${task.label} — ${task.location}` : task.label;
    if (task.status === 'overdue') {
      items.push({
        id: `overdue-task-${task.id}`,
        kind: 'overdue',
        title,
        detail: task.location && /overdue/i.test(task.location)
          ? `${task.label} is ${task.location}.`
          : `${task.label} is overdue.`,
        dueLabel: 'Overdue',
        severity: 2,
        actionLabel: 'Do it now',
        route: route(task.tab),
      });
    } else if (task.status === 'needs_action') {
      items.push({
        id: `overdue-task-${task.id}`,
        kind: 'overdue',
        title,
        detail: `${task.label} needs action today.`,
        dueLabel: 'Needs action',
        severity: 2,
        actionLabel: 'Open',
        route: route(task.tab),
      });
    } else if (task.due === 'Daily' && now.getHours() >= DUE_ESCALATES_HOUR) {
      const urgent = now.getHours() >= DUE_URGENT_HOUR;
      items.push({
        id: `overdue-task-${task.id}`,
        kind: 'overdue',
        title,
        detail: urgent
          ? `${task.label} still not done today.`
          : `${task.label} not done yet today.`,
        dueLabel: 'Due today',
        severity: urgent ? 2 : 1,
        actionLabel: 'Do it now',
        route: route(task.tab),
      });
    }
    // Weekly/monthly 'due' tasks are normal work, not exceptions.
  }
  return items;
}

const MISSED_CATEGORY_TABS: Record<string, string> = {
  fridge: 'temps',
  freezer: 'temps',
  temps: 'temps',
  clean: 'cleaning',
  cleaning: 'cleaning',
  pest: 'diary',
  diary: 'diary',
};

function overdueFromMissed(
  categories: readonly ExceptionMissedCategory[],
  now: Date,
): ExceptionItem[] {
  const items: ExceptionItem[] = [];
  for (const category of categories) {
    for (const task of category.tasks ?? []) {
      const dueMs = Date.parse(task.due);
      if (!Number.isFinite(dueMs) || dueMs > now.getTime()) continue;
      const ageMs = now.getTime() - dueMs;
      items.push({
        id: `overdue-missed-${category.id}-${task.id}`,
        kind: 'overdue',
        title: task.name,
        detail: `${category.name} check missed — was due ${task.due.slice(0, 10)}.`,
        dueLabel: `Missed · ${ageLabel(ageMs)}`,
        severity: ageMs >= 72 * 3_600_000 ? 3 : ageMs >= 24 * 3_600_000 ? 2 : 1,
        actionLabel: 'Catch up',
        route: route(MISSED_CATEGORY_TABS[category.id] ?? 'today'),
      });
    }
  }
  return items;
}

const TEMP_WINDOW_DAYS = 7;

function outOfRangeTemps(
  units: readonly Unit[],
  records: readonly TemperatureRecord[],
  correctiveActions: readonly CorrectiveAction[],
  today: string,
): ExceptionItem[] {
  // A reading with a corrective action is handled; if it still needs
  // follow-up it appears once, as a corrective item.
  const handledRefs = new Set(correctiveActions.map((a) => a.refId));
  const items: ExceptionItem[] = [];

  for (const unit of units) {
    const readings = records
      .filter((r) => r.unitId === unit.id && r.temperature !== '' && r.temperature != null)
      .map((r) => ({ record: r, temp: parseFloat(r.temperature) }))
      .filter((r) => !isNaN(r.temp))
      .sort((a, b) => a.record.date.localeCompare(b.record.date));

    const badRecent = readings.filter(
      (r) =>
        !isInRange(r.temp, unit) &&
        ageDays(r.record.date, today) >= 0 &&
        ageDays(r.record.date, today) < TEMP_WINDOW_DAYS &&
        !handledRefs.has(`${unit.id}-${r.record.date}`),
    );
    if (!badRecent.length) continue;

    const latest = badRecent[badRecent.length - 1];
    const deviation = Math.max(latest.temp - unit.maxTemp, unit.minTemp - latest.temp);
    const age = ageDays(latest.record.date, today);
    const recovered = readings.some(
      (r) => r.record.date > latest.record.date && isInRange(r.temp, unit),
    );

    const severity: ExceptionSeverity = recovered
      ? 1
      : age === 0
        ? deviation >= 3 ? 3 : 2
        : deviation >= 3 ? 2 : 1;

    items.push({
      id: `out-of-range-${unit.id}-${latest.record.date}`,
      kind: 'out_of_range',
      title: `${unit.name} out of range`,
      detail:
        `${fmtTemp(latest.temp)} on ${latest.record.date} ` +
        `(limit ${fmtTemp(unit.minTemp)}–${fmtTemp(unit.maxTemp)})` +
        (badRecent.length > 1
          ? ` · ${plural(badRecent.length, 'time')} in the last ${TEMP_WINDOW_DAYS} days`
          : '') +
        (recovered
          ? ' · back in range since, but no corrective action recorded.'
          : ' · no corrective action recorded.'),
      owner: latest.record.recorder || undefined,
      dueLabel: age === 0 ? 'Today' : `${plural(age, 'day')} ago`,
      severity,
      actionLabel: 'Recheck',
      route: route('temps'),
    });
  }
  return items;
}

const CORRECTIVE_MODULE_TABS: Record<string, string> = {
  temps: 'temps',
  diary: 'diary',
  cleaning: 'cleaning',
  cooking: 'cooking',
  cooling: 'cooling',
  suppliers: 'suppliers',
  deliveries: 'suppliers',
  staff: 'staff',
  training: 'staff',
  allergens: 'allergens',
  complaints: 'complaints',
  incidents: 'incidents',
  review: 'review',
  calibration: 'calibration',
  kitchen: 'kitchen',
};

function unresolvedCorrective(
  actions: readonly CorrectiveAction[],
  today: string,
): ExceptionItem[] {
  return actions
    .filter((a) => a.followUpNeeded)
    .map((a) => {
      const age = Math.max(0, ageDays(a.date, today));
      const foodStillAtRisk = a.foodAtRisk && !a.foodDiscarded;
      const severity: ExceptionSeverity =
        age >= 7 || (foodStillAtRisk && age >= 2)
          ? 3
          : age >= 2 || foodStillAtRisk
            ? 2
            : 1;
      return {
        id: `corrective-${a.id}`,
        kind: 'corrective' as const,
        title: a.whatHappened || 'Corrective action follow-up',
        detail:
          `${a.actionTaken || 'Action recorded'} (${a.module}, ${a.date})` +
          (foodStillAtRisk ? ' · food was at risk and not discarded.' : '.'),
        owner: a.handledBy || undefined,
        dueLabel: age === 0 ? 'Follow-up today' : `Follow-up · ${plural(age, 'day')} old`,
        severity,
        actionLabel: 'Follow up',
        route: route(CORRECTIVE_MODULE_TABS[a.module] ?? 'today'),
      };
    });
}

function expiringCertificates(
  certificates: readonly Certificate[],
  today: string,
): ExceptionItem[] {
  return expiryAlerts([...certificates], today).map((info) => ({
    id: `expiring-cert-${info.cert.id}`,
    kind: 'expiring' as const,
    title: info.cert.holder ? `${info.cert.name} — ${info.cert.holder}` : info.cert.name,
    detail: info.message,
    owner: info.cert.holder || undefined,
    dueLabel:
      info.daysLeft < 0
        ? `Expired ${plural(Math.abs(info.daysLeft), 'day')} ago`
        : info.daysLeft === 0
          ? 'Expires today'
          : `${info.daysLeft}d left`,
    severity: (info.daysLeft < 0 ? 3 : info.daysLeft <= 7 ? 2 : 1) as ExceptionSeverity,
    actionLabel: 'Renew',
    route: route('verify'),
  }));
}

function expiringTraining(
  training: readonly ExceptionTrainingRecord[],
  today: string,
): ExceptionItem[] {
  const items: ExceptionItem[] = [];
  for (const record of training) {
    if (!record.expiryDate) continue;
    const daysLeft = daysUntil(record.expiryDate, today);
    if (!Number.isFinite(daysLeft) || daysLeft > 30) continue;
    const label = record.topic || 'Staff training';
    items.push({
      id: `expiring-training-${record.id ?? `${record.staffName ?? 'staff'}-${record.expiryDate}`}`,
      kind: 'expiring',
      title: record.staffName ? `${label} — ${record.staffName}` : label,
      detail:
        daysLeft < 0
          ? `${label} expired ${plural(Math.abs(daysLeft), 'day')} ago (${record.expiryDate}).`
          : daysLeft === 0
            ? `${label} expires today (${record.expiryDate}).`
            : `${label} expires in ${plural(daysLeft, 'day')} (${record.expiryDate}).`,
      owner: record.staffName || undefined,
      dueLabel:
        daysLeft < 0
          ? `Expired ${plural(Math.abs(daysLeft), 'day')} ago`
          : daysLeft === 0
            ? 'Expires today'
            : `${daysLeft}d left`,
      severity: daysLeft < 0 ? 3 : daysLeft <= 7 ? 2 : 1,
      actionLabel: 'Renew',
      route: route('staff'),
    });
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Public builders                                                     */
/* ------------------------------------------------------------------ */

/** Pure aggregation over injected data — the unit-tested core. */
export function buildExceptionsFrom(input: ExceptionInput = {}): ExceptionItem[] {
  const now = input.now ?? new Date();
  const today = format(now, 'yyyy-MM-dd');
  const correctiveActions = input.correctiveActions ?? [];
  return sortExceptions([
    ...overdueFromTodayTasks(input.todayTasks ?? [], now),
    ...overdueFromMissed(input.missedCategories ?? [], now),
    ...outOfRangeTemps(input.units ?? [], input.tempRecords ?? [], correctiveActions, today),
    ...unresolvedCorrective(correctiveActions, today),
    ...expiringCertificates(input.certificates ?? [], today),
    ...expiringTraining(input.trainingRecords ?? [], today),
  ]);
}

const asArray = <T,>(value: T[] | null | undefined): T[] =>
  Array.isArray(value) ? value : [];

export interface TodayDerivationInput {
  today: string; // yyyy-MM-dd
  units?: readonly Unit[];
  tempRecords?: readonly TemperatureRecord[];
  /** cafe-diary-checks, keyed by date. */
  diaryChecks?: Record<string, { openingChecks?: boolean[]; closingChecks?: boolean[] }>;
  cleaningLog?: readonly { date: string }[];
  reviews?: readonly { periodEnd?: string; date?: string }[];
  /** Closed / non-trading today: tasks are paused, not missed. */
  paused?: boolean;
  includeDiary?: boolean;
  includeCleaning?: boolean;
  /** Setup date anchoring the first 4-week review (config.generatedAt). */
  reviewAnchorFallback?: string;
}

/**
 * The exception-relevant slice of lib/todayTasks' buildTodayTasks(): daily
 * temperature/diary/cleaning checks still due, plus an overdue 4-week
 * review. Weekly/monthly due tasks are omitted because they never surface
 * as exceptions. Callers that already have buildTodayTasks() output can
 * inject it via ExceptionInput.todayTasks instead — the result is the same.
 * (buildTodayTasks itself can't be imported here: see ExceptionTodayTask.)
 */
export function deriveTodayExceptionTasks(
  input: TodayDerivationInput,
): ExceptionTodayTask[] {
  if (input.paused) return [];
  const { today } = input;
  const tasks: ExceptionTodayTask[] = [];

  for (const unit of input.units ?? []) {
    const logged = (input.tempRecords ?? []).some(
      (r) => r.unitId === unit.id && r.date === today && r.temperature,
    );
    if (!logged) {
      tasks.push({
        id: `temp-${unit.id}`,
        label: 'Temperature check',
        location: unit.name,
        due: 'Daily',
        status: 'due',
        tab: 'temps',
      });
    }
  }

  if (input.includeDiary !== false) {
    const entry = input.diaryChecks?.[today];
    const done = entry
      ? entry.openingChecks?.some(Boolean) || entry.closingChecks?.some(Boolean)
      : false;
    if (!done) {
      tasks.push({
        id: 'diary',
        label: 'Daily diary',
        location: 'Opening & closing',
        due: 'Daily',
        status: 'due',
        tab: 'diary',
      });
    }
  }

  if (input.includeCleaning !== false) {
    const cleaned = (input.cleaningLog ?? []).some((c) => c.date === today);
    if (!cleaned) {
      tasks.push({
        id: 'cleaning',
        label: 'Cleaning log',
        location: 'Daily tasks',
        due: 'Daily',
        status: 'due',
        tab: 'cleaning',
      });
    }
  }

  const reviews = input.reviews ?? [];
  const anchor =
    reviews.length > 0
      ? reviews[reviews.length - 1].periodEnd || reviews[reviews.length - 1].date
      : input.reviewAnchorFallback;
  if (anchor) {
    const days = ageDays(anchor.slice(0, 10), today);
    if (days > 28) {
      tasks.push({
        id: 'review',
        label: '4-week review',
        location: `${days} days overdue`,
        due: 'Overdue',
        status: 'overdue',
        tab: 'review',
      });
    }
  }

  return tasks;
}

/**
 * Exceptions from this device's stored Kaio data, most severe first.
 * Pass `todayTasks` (e.g. buildTodayTasks() output from the shell) to
 * reuse it; otherwise today's tasks are derived from storage above.
 */
export function buildExceptions(
  now: Date = new Date(),
  todayTasks?: readonly ExceptionTodayTask[],
): ExceptionItem[] {
  const today = format(now, 'yyyy-MM-dd');
  const units = asArray(load<Unit[]>(STORAGE_KEYS.tempUnits, []));
  const tempRecords = asArray(load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []));
  const config = loadSetupConfig();

  return buildExceptionsFrom({
    now,
    todayTasks:
      todayTasks ??
      deriveTodayExceptionTasks({
        today,
        units,
        tempRecords,
        diaryChecks: load(STORAGE_KEYS.diaryChecks, {}),
        cleaningLog: asArray(load<{ date: string }[]>(STORAGE_KEYS.cleaningLog, [])),
        reviews: asArray(
          load<{ periodEnd?: string; date?: string }[]>(STORAGE_KEYS.reviews, []),
        ),
        paused: isClosedDay(today, loadClosedRanges()) || !isOpeningDay(today, config),
        includeDiary: !config || hasGeneratedTask(config, 'diary'),
        includeCleaning: !config || hasGeneratedTask(config, 'cleaning'),
        reviewAnchorFallback: hasGeneratedTask(config, 'review')
          ? config?.generatedAt.slice(0, 10)
          : undefined,
      }),
    missedCategories: asArray(
      load<ExceptionMissedCategory[]>(STORAGE_KEYS.missedTasks, []),
    ),
    units,
    tempRecords,
    correctiveActions: listCorrectiveActions(),
    certificates: loadCertificates(),
    trainingRecords: asArray(
      load<ExceptionTrainingRecord[]>(STORAGE_KEYS.trainingRecords, []),
    ),
  });
}
