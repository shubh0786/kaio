import { format } from 'date-fns';
import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

export interface CorrectiveAction {
  id: string;
  module: string;       // 'temps' | 'deliveries' | 'cooking' | ...
  refId: string;        // e.g. `${unitId}-${date}`
  date: string;         // yyyy-MM-dd
  whatHappened: string;
  actionTaken: string;
  foodAtRisk: boolean;
  foodDiscarded: boolean;
  handledBy: string;
  followUpNeeded: boolean;
  /**
   * Temperature (°C) taken when the unit was rechecked after the action.
   * Required by the corrective screen for temperature failures: a
   * corrective action without a recheck reading proves nothing.
   */
  recheckTemperature?: number;
  createdAt: string;    // ISO
  signed?: boolean;     // true when confirmed with a staff PIN
  signedAt?: string;    // ISO
}

export function listCorrectiveActions(): CorrectiveAction[] {
  return load<CorrectiveAction[]>(STORAGE_KEYS.correctiveActions, []);
}

export function saveCorrectiveAction(a: Omit<CorrectiveAction, 'id' | 'createdAt'>): CorrectiveAction {
  const all = listCorrectiveActions();
  const rec: CorrectiveAction = { ...a, id: `ca-${Date.now()}`, createdAt: new Date().toISOString() };
  save(STORAGE_KEYS.correctiveActions, [rec, ...all]);
  return rec;
}

export function correctiveSummary(refId?: string): string {
  const all = listCorrectiveActions();
  const items = refId ? all.filter((a) => a.refId === refId) : all;
  if (!items.length) return '';
  const a = items[0];
  const recheck = a.recheckTemperature !== undefined && Number.isFinite(a.recheckTemperature)
    ? ` Recheck: ${a.recheckTemperature.toFixed(1)}°C.` : '';
  return `What happened: ${a.whatHappened}. Action: ${a.actionTaken}. Food at risk: ${a.foodAtRisk ? 'yes' : 'no'}. Food discarded: ${a.foodDiscarded ? 'yes' : 'no'}. Handled by: ${a.handledBy}. Follow-up: ${a.followUpNeeded ? 'yes' : 'no'}.${recheck}`;
}

export function todayComplianceDate(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/* ------------------------------------------------------------------ */
/* One-tap corrective suggestions (automation move 3)                  */
/*                                                                     */
/* The detailed form stays — every field is still recorded — but the   */
/* common answers are offered as pre-built bundles and chips instead   */
/* of native selects (2 taps each). Tap a suggestion (or "same as     */
/* previous"), check it, tap Save: 2 taps instead of 5–7. Nothing is   */
/* auto-filled or auto-saved; staff still confirm what happened.       */
/* ------------------------------------------------------------------ */

export const WHAT_OPTIONS = [
  'Unit not reaching temperature',
  'Door left open',
  'Stock overload / poor airflow',
  'Power outage / unit off',
  'Unit fault / needs service',
  'Other',
];

export const ACTION_OPTIONS = [
  'Moved stock to another unit',
  'Closed door and rechecked',
  'Adjusted unit temperature',
  'Called technician',
  'Discarded affected food',
  'Monitored and rechecked',
  'Other',
];

export const WHO_OPTIONS = ['Recorder on shift', 'Manager', 'Chef', 'Other staff'];

export interface CorrectiveDraft {
  whatHappened: string;
  actionTaken: string;
  /**
   * Always null in a suggestion/previous draft: whether food was at risk
   * (and discarded, and whether follow-up is needed) must be answered by
   * staff for THIS failure. Defaulting "food at risk: no" is the unsafe
   * answer, so no bundle may pre-answer it.
   */
  foodAtRisk: boolean | null;
  foodDiscarded: boolean | null;
  followUpNeeded: boolean | null;
}

export interface CorrectiveSuggestion extends CorrectiveDraft {
  /** Short chip label, e.g. "Door left open — closed & rechecked". */
  label: string;
}

export type FailureKind = 'too-warm' | 'too-cold' | 'other';

/** Classify a temperature failure so suggestions fit what actually happened. */
export function failureKind(
  temperature?: number,
  minTemp?: number,
  maxTemp?: number,
): FailureKind {
  if (temperature === undefined || isNaN(temperature)) return 'other';
  if (maxTemp !== undefined && temperature > maxTemp) return 'too-warm';
  if (minTemp !== undefined && temperature < minTemp) return 'too-cold';
  return 'other';
}

const TOO_WARM: CorrectiveSuggestion[] = [
  {
    label: 'Door left open — closed & rechecked',
    whatHappened: 'Door left open',
    actionTaken: 'Closed door and rechecked',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Not cooling — moved stock',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Food discarded',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Discarded affected food',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
];

const TOO_COLD: CorrectiveSuggestion[] = [
  {
    label: 'Too cold — adjusted & rechecked',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Adjusted unit temperature',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Stock freezing risk — moved stock',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
];

const GENERIC: CorrectiveSuggestion[] = [
  {
    label: 'Monitored and rechecked',
    whatHappened: 'Other',
    actionTaken: 'Monitored and rechecked',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
  {
    label: 'Food discarded',
    whatHappened: 'Other',
    actionTaken: 'Discarded affected food',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
  },
];

/**
 * Suggestion bundles for a failure, most likely first. The first entry is
 * the "suggested" one the screen highlights — for a unit only just over its
 * limit that is the door/adjustment bundle; well over the limit (≥3° past
 * it) stock safety comes first.
 */
export function correctiveSuggestions(
  temperature?: number,
  minTemp?: number,
  maxTemp?: number,
): CorrectiveSuggestion[] {
  const kind = failureKind(temperature, minTemp, maxTemp);
  if (kind === 'too-warm') {
    const wellOver = temperature !== undefined && maxTemp !== undefined && temperature - maxTemp >= 3;
    return wellOver ? [TOO_WARM[1], TOO_WARM[0], ...TOO_WARM.slice(2)] : [...TOO_WARM];
  }
  if (kind === 'too-cold') return [...TOO_COLD];
  return [...GENERIC];
}

export interface PreviousCorrective {
  draft: CorrectiveDraft;
  /** e.g. "Door left open → Closed door and rechecked" */
  label: string;
  date: string;
  /** True when the previous action was recorded today (same run of failures). */
  sameDay: boolean;
}

/**
 * "Same as previous": the most recent corrective action for the same module
 * (excluding this exact record, so re-saving a unit doesn't copy itself),
 * ready to prefill in one tap. Who handled it is deliberately NOT copied —
 * the current handler stays on the new record.
 */
export function previousCorrective(
  refId: string,
  module?: string,
  list: CorrectiveAction[] = listCorrectiveActions(),
  today: string = todayComplianceDate(),
): PreviousCorrective | null {
  const prev =
    list.find((a) => a.refId !== refId && (!module || a.module === module)) ??
    list.find((a) => a.refId !== refId);
  if (!prev) return null;
  return {
    draft: {
      whatHappened: prev.whatHappened,
      actionTaken: prev.actionTaken,
      // Risk/discarded/follow-up are never copied: last time's "no food at
      // risk" says nothing about this failure.
      foodAtRisk: null,
      foodDiscarded: null,
      followUpNeeded: null,
    },
    label: `${prev.whatHappened} → ${prev.actionTaken}`,
    date: prev.date,
    sameDay: prev.date === today,
  };
}

/* ------------------------------------------------------------------ */
/* Save gate: explicit food-risk answer + a recheck reading            */
/* ------------------------------------------------------------------ */

export interface CorrectiveAnswers {
  whatHappened: string;
  actionTaken: string;
  handledBy: string;
  /** null = not answered yet. There is no safe default. */
  foodAtRisk: boolean | null;
  foodDiscarded: boolean | null;
  followUpNeeded: boolean | null;
  /** Recheck temperature as typed; '' = not taken/entered yet. */
  recheckTemperature: string;
  minTemp?: number;
  maxTemp?: number;
}

export function parseRecheckTemperature(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= -40 && n <= 60 ? n : null;
}

/** True when the recheck reading is still outside the safe range. */
export function recheckStillOutOfRange(a: CorrectiveAnswers): boolean {
  const n = parseRecheckTemperature(a.recheckTemperature);
  if (n === null) return false;
  return (a.minTemp !== undefined && n < a.minTemp) || (a.maxTemp !== undefined && n > a.maxTemp);
}

/**
 * A corrective action may save only when staff have explicitly answered
 * whether food was at risk (and, if so, whether it was discarded),
 * entered the recheck temperature taken after the action, and answered
 * the follow-up question — unless the recheck is still out of range, in
 * which case follow-up is forced on (see effectiveFollowUpNeeded).
 */
export function correctiveCanSave(a: CorrectiveAnswers): boolean {
  if (!a.whatHappened || !a.actionTaken || !a.handledBy) return false;
  if (a.foodAtRisk === null) return false;
  if (a.foodAtRisk && a.foodDiscarded === null) return false;
  if (parseRecheckTemperature(a.recheckTemperature) === null) return false;
  if (!recheckStillOutOfRange(a) && a.followUpNeeded === null) return false;
  return true;
}

/** Follow-up is mandatory while the recheck is still out of range. */
export function effectiveFollowUpNeeded(a: CorrectiveAnswers): boolean {
  return recheckStillOutOfRange(a) ? true : a.followUpNeeded === true;
}
