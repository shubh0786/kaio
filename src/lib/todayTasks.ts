import { format } from 'date-fns';
import { Thermometer, ClipboardCheck, SprayCan, CalendarCheck, Flame, Snowflake, type LucideIcon } from 'lucide-react';
import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { DiaryEntryLike as DiaryEntry, RecordTab as Tab } from './recordsStatus';
import { hasGeneratedTask, loadSetupConfig } from './setupConfig';
import { latestTempRecord } from '../temp-log/tempSecurity';
import {
  diaryComplete, isTradingToday, newestReviewDate, weeklyCookingCheckStatus, weeklyCoolingCheckStatus,
  type CookingAttemptLike, type CoolingAttemptLike,
} from './recordsStatus';
import {
  complianceStatusFromStatuses, type ComplianceStatus,
} from './mpiRules';

export type { ComplianceStatus };
export type TaskStatus = 'completed' | 'due' | 'overdue' | 'needs_action';

export interface TodayTask {
  id: string;
  label: string;
  location?: string;
  due: string;
  status: TaskStatus;
  tab: Tab;
  icon: LucideIcon;
}

export interface ComplianceSummary {
  pct: number;
  completed: number;
  missing: number;
  overdue: number;
  total: number;
  insideLabel: string;
  /** 0.5 one-status view: Not started/In progress/Needs action/Complete. */
  status: ComplianceStatus;
  statusLabel: string;
  statusTone: 'good' | 'warn' | 'bad';
}

/** True when any dated entry falls within `days` before (and incl.) `today`. */
function doneWithin(entries: { date?: string }[], today: string, days: number): boolean {
  const start = new Date(`${today}T12:00:00`).getTime() - (days - 1) * 86400000;
  return entries.some((e) => {
    if (!e.date) return false;
    const t = new Date(`${e.date.slice(0, 10)}T12:00:00`).getTime();
    return t >= start && t <= new Date(`${today}T12:00:00`).getTime();
  });
}

export function buildTodayTasks(today = format(new Date(), 'yyyy-MM-dd')): TodayTask[] {
  // Non-trading today (declared closure or non-opening weekday, incl.
  // opening days set in Settings without a setup config): tasks are
  // paused, not missed.
  if (!isTradingToday(today)) return [];
  // Setup-generated configuration (null for pre-wizard venues: legacy
  // behaviour below is unchanged for them).
  const config = loadSetupConfig();
  const tasks: TodayTask[] = [];

  // Temperature checks — one per unit
  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  for (const u of units) {
    const logged = Boolean(latestTempRecord(records, u.id, today)?.temperature);
    tasks.push({
      id: `temp-${u.id}`,
      label: 'Temperature check',
      location: u.name,
      due: 'Daily',
      status: logged ? 'completed' : 'due',
      tab: 'temps',
      icon: Thermometer,
    });
  }

  // Daily diary (unless the generated configuration excludes it)
  if (!config || hasGeneratedTask(config, 'diary')) {
    const diary = load<Record<string, DiaryEntry>>(STORAGE_KEYS.diaryChecks, {});
    // Complete only when ALL opening + closing checks are done.
    const diaryDone = diaryComplete(diary[today]);
    tasks.push({
      id: 'diary',
      label: 'Daily diary',
      location: 'Opening & closing',
      due: 'Daily',
      status: diaryDone ? 'completed' : 'due',
      tab: 'diary',
      icon: ClipboardCheck,
    });
  }

  // Cleaning, at the cadence setup generated (high risk adds a weekly deep clean)
  const cleaning = load<{ date: string; task?: string }[]>(STORAGE_KEYS.cleaningLog, []);
  if (!config || hasGeneratedTask(config, 'cleaning')) {
    const cleaningToday = cleaning.filter((c) => c.date === today).length;
    tasks.push({
      id: 'cleaning',
      label: 'Cleaning log',
      location: 'Daily tasks',
      due: 'Daily',
      status: cleaningToday > 0 ? 'completed' : 'due',
      tab: 'cleaning',
      icon: SprayCan,
    });
  }
  if (hasGeneratedTask(config, 'cleaning-deep')) {
    const deep = cleaning.filter((c) => /deep/i.test(c.task ?? ''));
    tasks.push({
      id: 'cleaning-deep',
      label: 'Weekly deep clean',
      location: 'Log a "deep clean" entry',
      due: 'Weekly',
      status: doneWithin(deep, today, 7) ? 'completed' : 'due',
      tab: 'cleaning',
      icon: SprayCan,
    });
  }

  // Weekly process validation generated from the wizard's process answers.
  // Cooking + reheating share the weekly cooking checks, so they surface
  // as one Today task; cooling has its own weekly checks.
  if (hasGeneratedTask(config, 'cooking') || hasGeneratedTask(config, 'reheating')) {
    const checks = load<({ date: string } & CookingAttemptLike)[]>(STORAGE_KEYS.weeklyCookingChecks, [])
      .filter((c) => weeklyCookingCheckStatus(c) === 'pass');
    const both = hasGeneratedTask(config, 'cooking') && hasGeneratedTask(config, 'reheating');
    tasks.push({
      id: 'cooking',
      label: both ? 'Cooking & reheating validation' : hasGeneratedTask(config, 'cooking') ? 'Cooking validation' : 'Reheating validation',
      location: 'Weekly check',
      due: 'Weekly',
      status: doneWithin(checks, today, 7) ? 'completed' : 'due',
      tab: 'cooking',
      icon: Flame,
    });
  }
  if (hasGeneratedTask(config, 'cooling')) {
    const checks = load<({ date: string } & CoolingAttemptLike)[]>(STORAGE_KEYS.weeklyCoolingChecks, [])
      .filter((c) => weeklyCoolingCheckStatus(c) === 'pass');
    tasks.push({
      id: 'cooling',
      label: 'Cooling validation',
      location: 'Weekly check',
      due: 'Weekly',
      status: doneWithin(checks, today, 7) ? 'completed' : 'due',
      tab: 'cooling',
      icon: Snowflake,
    });
  }
  if (hasGeneratedTask(config, 'calibration')) {
    const calibrations = load<{ date: string }[]>(STORAGE_KEYS.calibrations, []);
    tasks.push({
      id: 'calibration',
      label: 'Thermometer calibration',
      location: 'Monthly check',
      due: 'Monthly',
      status: doneWithin(calibrations, today, 30) ? 'completed' : 'due',
      tab: 'calibration',
      icon: Thermometer,
    });
  }
  // As-needed / keep-up-to-date required records (allergens, suppliers,
  // staff, complaints, incidents) live in the generated configuration but
  // are not daily Today tasks.

  // 4-week review (overdue only). With a generated configuration and no
  // review yet, the clock starts at setup so a new venue is prompted
  // 4 weeks after "Generate my tasks", not immediately.
  const reviews = load<{ periodEnd?: string; date?: string }[]>(STORAGE_KEYS.reviews, []);
  // Newest review by date, not last in stored (possibly unsorted) order.
  const reviewAnchor = newestReviewDate(reviews)
    ?? (hasGeneratedTask(config, 'review') ? config!.generatedAt.slice(0, 10) : undefined);
  if (reviewAnchor) {
    const days = Math.floor((new Date(`${today}T12:00:00`).getTime() - new Date(`${reviewAnchor.slice(0, 10)}T12:00:00`).getTime()) / 86400000);
    if (days > 28) {
      tasks.push({
        id: 'review',
        label: '4-week review',
        location: `${days} days overdue`,
        due: 'Overdue',
        status: 'overdue',
        tab: 'review',
        icon: CalendarCheck,
      });
    }
  }

  return tasks;
}

export function computeCompliance(tasks: TodayTask[]): ComplianceSummary {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const overdue = tasks.filter((t) => t.status === 'overdue').length;
  const missing = tasks.filter((t) => t.status === 'due' || t.status === 'needs_action').length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  let insideLabel = 'Start';
  if (total === 0) insideLabel = 'Set up';
  else if (pct >= 100) insideLabel = 'All done';
  else if (pct >= 50) insideLabel = 'Good';
  else if (pct > 0) insideLabel = 'In progress';

  let statusLabel = 'No tasks set up yet';
  let statusTone: 'good' | 'warn' | 'bad' = 'warn';
  if (total > 0) {
    if (overdue > 0) { statusLabel = `${overdue} task${overdue > 1 ? 's' : ''} overdue`; statusTone = 'bad'; }
    else if (missing > 0) { statusLabel = `${missing} check${missing > 1 ? 's' : ''} left today`; statusTone = 'warn'; }
    else { statusLabel = "You're doing great!"; statusTone = 'good'; }
  }

  return {
    pct, completed, missing, overdue, total, insideLabel,
    status: complianceStatusFromStatuses(tasks.map((t) => t.status)),
    statusLabel, statusTone,
  };
}
