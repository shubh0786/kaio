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
  return `What happened: ${a.whatHappened}. Action: ${a.actionTaken}. Food discarded: ${a.foodDiscarded ? 'yes' : 'no'}. Handled by: ${a.handledBy}. Follow-up: ${a.followUpNeeded ? 'yes' : 'no'}.`;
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
  foodAtRisk: boolean;
  foodDiscarded: boolean;
  followUpNeeded: boolean;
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
    foodAtRisk: false,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Not cooling — moved stock',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: true,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: true,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Food discarded',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Discarded affected food',
    foodAtRisk: true,
    foodDiscarded: true,
    followUpNeeded: true,
  },
];

const TOO_COLD: CorrectiveSuggestion[] = [
  {
    label: 'Too cold — adjusted & rechecked',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Adjusted unit temperature',
    foodAtRisk: false,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Stock freezing risk — moved stock',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: true,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: false,
    foodDiscarded: false,
    followUpNeeded: true,
  },
];

const GENERIC: CorrectiveSuggestion[] = [
  {
    label: 'Monitored and rechecked',
    whatHappened: 'Other',
    actionTaken: 'Monitored and rechecked',
    foodAtRisk: false,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: true,
    foodDiscarded: false,
    followUpNeeded: true,
  },
  {
    label: 'Food discarded',
    whatHappened: 'Other',
    actionTaken: 'Discarded affected food',
    foodAtRisk: true,
    foodDiscarded: true,
    followUpNeeded: true,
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
      foodAtRisk: prev.foodAtRisk,
      foodDiscarded: prev.foodDiscarded,
      followUpNeeded: prev.followUpNeeded,
    },
    label: `${prev.whatHappened} → ${prev.actionTaken}`,
    date: prev.date,
    sameDay: prev.date === today,
  };
}
