/**
 * Today compliance counting (pure, unit-testable — no storage/DOM).
 *
 * The single definition of "due" used everywhere a due count is shown
 * (Today progress + Start button + Due Checks list, Today's checks
 * filter): every task not yet completed. "Overdue" is the subset of due
 * tasks past their window — never a separate, additive count. Guided
 * checks walk individual steps (each fridge, each diary line) plus
 * open/skip reminders, so guided step counts are never labelled "due".
 */

import {
  complianceStatusFromStatuses, type ComplianceStatus,
} from './mpiRules';

export type { ComplianceStatus };
export type TaskStatus = 'completed' | 'due' | 'overdue' | 'needs_action';

export interface ComplianceSummary {
  pct: number;
  completed: number;
  missing: number;
  overdue: number;
  /** Due incl. overdue (= total - completed); the one due count. */
  remaining: number;
  total: number;
  insideLabel: string;
  /** 0.5 one-status view: Not started/In progress/Needs action/Complete. */
  status: ComplianceStatus;
  statusLabel: string;
  statusTone: 'good' | 'warn' | 'bad';
}

export function isDueTask(task: { status: TaskStatus }): boolean {
  return task.status !== 'completed';
}

/** Due tasks (incl. overdue) in list order — the Due Checks list. */
export function dueTodayTasks<T extends { status: TaskStatus }>(tasks: T[]): T[] {
  return tasks.filter(isDueTask);
}

export function computeCompliance(tasks: { status: TaskStatus }[]): ComplianceSummary {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const overdue = tasks.filter((t) => t.status === 'overdue').length;
  const missing = tasks.filter((t) => t.status === 'due' || t.status === 'needs_action').length;
  const remaining = dueTodayTasks(tasks).length;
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
    pct, completed, missing, overdue, remaining, total, insideLabel,
    status: complianceStatusFromStatuses(tasks.map((t) => t.status)),
    statusLabel, statusTone,
  };
}
