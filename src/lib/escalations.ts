import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Manager escalations — per-task escalation levels on top of the
 * aggregate overdue summary in reminders.ts.
 *
 * reminders.ts answers "how bad is today overall?"; this module answers
 * "which specific checks need a manager's attention, and how urgently?".
 * The level/build functions are pure (pass `now` in) so they are unit
 * tested without a clock or storage. Only the acknowledge/snooze
 * persistence and `managerAlertList()` touch localStorage.
 *
 * Deliberately does NOT import todayTasks.ts / reminders.ts: those pull
 * in React components and icons, which would break the node:test compile
 * (tsconfig.test.json has no JSX). Today tasks are adapted structurally
 * via `todayTasksToEscalationTasks()` instead — callers pass the result
 * of buildTodayTasks() in.
 *
 * Local only, like everything in Kaio: acknowledging/snoozing affects
 * this device only, and notifications (reminders.ts) only fire while
 * the app is open. Copy must never imply server push.
 */

/** Acknowledge/snooze state, keyed by task id. kaio- prefix so backups include it. */
export const ESCALATION_ACKS_KEY = 'kaio-escalation-acks';

/** due_soon starts this long before the due time. */
export const DUE_SOON_WITHIN_MS = 60 * 60_000;
/** Past due by more than this (but ≤ critical) is `escalated`. */
export const ESCALATED_AFTER_MS = 2 * 3_600_000;
/** Past due by more than this — or into the next calendar day — is `critical`. */
export const CRITICAL_AFTER_MS = 6 * 3_600_000;

/** Default snooze offered by the UI. */
export const DEFAULT_SNOOZE_MINUTES = 60;

export type EscalationLevel = 'ok' | 'due_soon' | 'overdue' | 'escalated' | 'critical';

export const ESCALATION_LEVEL_RANK: Record<EscalationLevel, number> = {
  ok: 0,
  due_soon: 1,
  overdue: 2,
  escalated: 3,
  critical: 4,
};

export const ESCALATION_LEVEL_LABELS: Record<EscalationLevel, string> = {
  ok: 'OK',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  escalated: 'Escalated',
  critical: 'Critical',
};

/** Anything with a due time that can escalate. */
export interface EscalationTaskInput {
  id: string;
  label: string;
  location?: string;
  /** Due time as epoch ms, a Date, or a parseable date string. */
  dueAt: number | string | Date;
  completed?: boolean;
  /** App tab that fixes this task, if any (passed through for navigation). */
  tab?: string;
  /** Where the task came from, e.g. 'today' | 'missed'. Passed through. */
  source?: string;
}

export interface EscalationAck {
  /** When the manager acknowledged this task (epoch ms). */
  acknowledgedAt?: number;
  /**
   * Level at acknowledgement time. If the task later escalates past this
   * level it counts as unacknowledged again — an ack must not silence a
   * check that has since become critical.
   */
  acknowledgedLevel?: EscalationLevel;
  /** Hidden from the alert list until this time (epoch ms). */
  snoozedUntil?: number;
}

export type EscalationAcks = Record<string, EscalationAck>;

export interface Escalation {
  id: string;
  label: string;
  location?: string;
  tab?: string;
  source?: string;
  /** Normalised due time (epoch ms). */
  dueAt: number;
  level: EscalationLevel;
  /** ms past due; ≤ 0 when not yet due. */
  overdueMs: number;
  /** ms until due; ≤ 0 when already due/past due. */
  dueInMs: number;
  /** True only while the ack covers the current level (see EscalationAck). */
  acknowledged: boolean;
  acknowledgedAt?: number;
  snoozedUntil?: number;
}

function toMs(value: number | string | Date): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

function isNextCalendarDay(dueMs: number, nowMs: number): boolean {
  const due = new Date(dueMs);
  const now = new Date(nowMs);
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  const nowDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return nowDay > dueDay;
}

/**
 * Escalation level for one task at `now`. Pure.
 *
 *  ok         completed, unparseable due time, or due in > 60 min
 *  due_soon   due within 60 min (including exactly at the due time)
 *  overdue    past due by > 0 and ≤ 2 h, same calendar day
 *  escalated  past due by > 2 h and ≤ 6 h, same calendar day
 *  critical   past due by > 6 h, or still undone on a later calendar day
 */
export function escalationLevel(
  dueAt: number | string | Date,
  now: Date | number = new Date(),
  completed = false,
): EscalationLevel {
  if (completed) return 'ok';
  const dueMs = toMs(dueAt);
  const nowMs = toMs(now);
  if (!Number.isFinite(dueMs) || !Number.isFinite(nowMs)) return 'ok';

  const overdueMs = nowMs - dueMs;
  if (overdueMs <= 0) {
    return overdueMs >= -DUE_SOON_WITHIN_MS ? 'due_soon' : 'ok';
  }
  if (overdueMs > CRITICAL_AFTER_MS || isNextCalendarDay(dueMs, nowMs)) return 'critical';
  if (overdueMs > ESCALATED_AFTER_MS) return 'escalated';
  return 'overdue';
}

export interface BuildEscalationsOptions {
  /** Acknowledge/snooze state, usually from loadEscalationAcks(). */
  acks?: EscalationAcks;
  /** Keep `ok` tasks in the result (default: alerts only). */
  includeOk?: boolean;
  /** Keep tasks snoozed past `now` in the result (default: hidden). */
  includeSnoozed?: boolean;
}

/**
 * Build the sorted alert list from tasks. Pure: no storage, no clock
 * reads beyond the `now` argument.
 *
 * Sorted most urgent first: level rank descending, unacknowledged
 * before acknowledged within a level, then earliest due first.
 * Completed and `ok` tasks are excluded unless includeOk is set;
 * snoozed tasks are excluded until their snooze expires unless
 * includeSnoozed is set.
 */
export function buildEscalations(
  tasks: readonly EscalationTaskInput[],
  now: Date | number = new Date(),
  options: BuildEscalationsOptions = {},
): Escalation[] {
  const nowMs = toMs(now);
  const acks = options.acks ?? {};
  const result: Escalation[] = [];

  for (const task of tasks) {
    if (!task?.id) continue;
    const dueMs = toMs(task.dueAt);
    const level = escalationLevel(dueMs, nowMs, task.completed === true);
    if (level === 'ok' && !options.includeOk) continue;

    const ack = acks[task.id];
    const snoozedUntil =
      ack && typeof ack.snoozedUntil === 'number' && Number.isFinite(ack.snoozedUntil)
        ? ack.snoozedUntil
        : undefined;
    if (!options.includeSnoozed && snoozedUntil !== undefined && snoozedUntil > nowMs) continue;

    const acknowledged =
      ack?.acknowledgedAt !== undefined &&
      ESCALATION_LEVEL_RANK[ack.acknowledgedLevel ?? 'critical'] >= ESCALATION_LEVEL_RANK[level];

    result.push({
      id: task.id,
      label: task.label,
      location: task.location,
      tab: task.tab,
      source: task.source,
      dueAt: dueMs,
      level,
      overdueMs: Number.isFinite(dueMs) ? nowMs - dueMs : 0,
      dueInMs: Number.isFinite(dueMs) ? dueMs - nowMs : 0,
      acknowledged,
      acknowledgedAt: acknowledged ? ack?.acknowledgedAt : undefined,
      snoozedUntil,
    });
  }

  return result.sort(
    (a, b) =>
      ESCALATION_LEVEL_RANK[b.level] - ESCALATION_LEVEL_RANK[a.level] ||
      Number(a.acknowledged) - Number(b.acknowledged) ||
      a.dueAt - b.dueAt ||
      a.label.localeCompare(b.label),
  );
}

/* ------------------------------------------------------------------ */
/* Today-task adapter (structural — no todayTasks.ts import)           */
/* ------------------------------------------------------------------ */

/** Structural subset of todayTasks.ts TodayTask. */
export interface TodayTaskLike {
  id: string;
  label: string;
  location?: string;
  /** 'Daily' | 'Weekly' | 'Monthly' | 'Overdue' in todayTasks.ts. */
  due: string;
  status: 'completed' | 'due' | 'overdue' | 'needs_action';
  tab?: string;
}

/**
 * Daily checks have no clock time in Kaio, so they escalate from the
 * same anchor reminders.ts warns at: 2pm. Weekly/monthly checks due
 * today escalate from 6pm (reminders.ts urgent hour) rather than
 * nagging all day. The overdue 4-week review carries its age in its
 * location ("N days overdue"), which becomes its due time.
 */
export const DAILY_DUE_HOUR = 14;
export const PERIODIC_DUE_HOUR = 18;

export function todayTasksToEscalationTasks(
  tasks: readonly TodayTaskLike[],
  now: Date | number = new Date(),
): EscalationTaskInput[] {
  const nowDate = new Date(toMs(now));
  const atHour = (hour: number) =>
    new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), hour).getTime();

  return tasks.map((task) => {
    let dueAt: number;
    if (task.status === 'overdue' || task.due === 'Overdue') {
      const days = Number.parseInt(task.location ?? '', 10);
      dueAt = Number.isFinite(days) && days > 0
        ? nowDate.getTime() - days * 86_400_000
        : atHour(0) - 1; // overdue since before today: at least critical-eligible
    } else if (task.due === 'Daily') {
      dueAt = atHour(DAILY_DUE_HOUR);
    } else {
      dueAt = atHour(PERIODIC_DUE_HOUR);
    }
    return {
      id: task.id,
      label: task.label,
      location: task.location,
      dueAt,
      completed: task.status === 'completed',
      tab: task.tab,
      source: 'today',
    };
  });
}

/* ------------------------------------------------------------------ */
/* Acknowledge / snooze persistence (localStorage)                     */
/* ------------------------------------------------------------------ */

const LEVELS: ReadonlySet<string> = new Set(Object.keys(ESCALATION_LEVEL_RANK));

/** Read ack/snooze state, dropping anything malformed (hand-edited, old shape). */
export function loadEscalationAcks(): EscalationAcks {
  const raw = load<unknown>(ESCALATION_ACKS_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const acks: EscalationAcks = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const ack: EscalationAck = {};
    if (typeof v.acknowledgedAt === 'number' && Number.isFinite(v.acknowledgedAt)) {
      ack.acknowledgedAt = v.acknowledgedAt;
    }
    if (typeof v.acknowledgedLevel === 'string' && LEVELS.has(v.acknowledgedLevel)) {
      ack.acknowledgedLevel = v.acknowledgedLevel as EscalationLevel;
    }
    if (typeof v.snoozedUntil === 'number' && Number.isFinite(v.snoozedUntil)) {
      ack.snoozedUntil = v.snoozedUntil;
    }
    if (ack.acknowledgedAt !== undefined || ack.snoozedUntil !== undefined) acks[id] = ack;
  }
  return acks;
}

function saveEscalationAcks(acks: EscalationAcks): EscalationAcks {
  try {
    save(ESCALATION_ACKS_KEY, acks);
  } catch {
    // Best-effort: a failed ack write must never break the screen.
    // (storage.save already surfaces quota failures via its banner.)
  }
  return acks;
}

/**
 * Acknowledge a task at its current level. Stays acknowledged until the
 * task escalates past `level` (or is cleared). Returns the new state.
 */
export function acknowledgeEscalation(
  id: string,
  level: EscalationLevel = 'critical',
  now: Date | number = new Date(),
): EscalationAcks {
  const acks = loadEscalationAcks();
  acks[id] = { ...acks[id], acknowledgedAt: toMs(now), acknowledgedLevel: level };
  return saveEscalationAcks(acks);
}

/**
 * Snooze a task for `minutes` from `now` (default 60). The task leaves
 * the alert list until then; its level keeps rising underneath, so it
 * can come back escalated/critical. Returns the new state.
 */
export function snoozeEscalation(
  id: string,
  minutes: number = DEFAULT_SNOOZE_MINUTES,
  now: Date | number = new Date(),
): EscalationAcks {
  const acks = loadEscalationAcks();
  const safeMinutes = Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_SNOOZE_MINUTES;
  acks[id] = { ...acks[id], snoozedUntil: toMs(now) + safeMinutes * 60_000 };
  return saveEscalationAcks(acks);
}

/** Undo acknowledge + snooze for one task. Returns the new state. */
export function clearEscalationAck(id: string): EscalationAcks {
  const acks = loadEscalationAcks();
  delete acks[id];
  return saveEscalationAcks(acks);
}

/**
 * Drop ack entries for tasks that no longer exist (e.g. a missed task
 * moved to the diary), so the stored map cannot grow forever.
 * Returns the new state; writes only when something was pruned.
 */
export function pruneEscalationAcks(activeIds: Iterable<string>): EscalationAcks {
  const active = new Set(activeIds);
  const acks = loadEscalationAcks();
  let changed = false;
  for (const id of Object.keys(acks)) {
    if (!active.has(id)) {
      delete acks[id];
      changed = true;
    }
  }
  return changed ? saveEscalationAcks(acks) : acks;
}

/* ------------------------------------------------------------------ */
/* Manager alert list from storage                                     */
/* ------------------------------------------------------------------ */

interface StoredMissedCategory {
  id?: string;
  name?: string;
  tasks?: { id?: string; name?: string; due?: string }[];
}

/**
 * Missed tasks from storage (kaio-missed-tasks-v1, the list behind
 * MissedTasksAlerts) as escalation inputs. Defensive about shape:
 * entries without a usable id/due time are skipped, never thrown on.
 */
export function loadMissedEscalationTasks(): EscalationTaskInput[] {
  const categories = load<unknown>(STORAGE_KEYS.missedTasks, []);
  if (!Array.isArray(categories)) return [];
  const tasks: EscalationTaskInput[] = [];
  for (const category of categories as StoredMissedCategory[]) {
    if (!category || !Array.isArray(category.tasks)) continue;
    for (const task of category.tasks) {
      if (!task?.id || !task.due || !Number.isFinite(Date.parse(task.due))) continue;
      tasks.push({
        id: `missed-${task.id}`,
        label: task.name?.trim() || category.name?.trim() || 'Missed check',
        location: category.name?.trim() || undefined,
        dueAt: task.due,
        completed: false,
        source: 'missed',
      });
    }
  }
  return tasks;
}

/**
 * The manager alert list: stored missed tasks (plus any `extraTasks`,
 * e.g. todayTasksToEscalationTasks(buildTodayTasks()) from the UI),
 * escalated at `now`, with this device's ack/snooze state applied.
 * Snoozed tasks are hidden; acknowledged ones stay, marked, sorted
 * after unacknowledged tasks at the same level.
 */
export function managerAlertList(
  now: Date | number = new Date(),
  extraTasks: readonly EscalationTaskInput[] = [],
): Escalation[] {
  return buildEscalations([...loadMissedEscalationTasks(), ...extraTasks], now, {
    acks: loadEscalationAcks(),
  });
}

/** Count of alerts a manager still needs to act on (unacknowledged, not snoozed). */
export function unacknowledgedCount(alerts: readonly Escalation[]): number {
  return alerts.filter((a) => !a.acknowledged).length;
}
