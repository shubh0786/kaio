import { format } from 'date-fns';
import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { isValidDateStr } from './openingDays';

export interface CorrectiveAction {
  id: string;
  module: string;       // 'temps' | 'deliveries' | 'cooking' | ...
  refId: string;        // e.g. `${unitId}-${date}`
  date: string;         // yyyy-MM-dd
  whatHappened: string;
  actionTaken: string;
  foodAtRisk: boolean;
  foodDiscarded: boolean;
  /**
   * How the food was made safe (moved / discarded / no food affected…).
   * Mandatory on new records (correctiveCanSave); absent on legacy rows.
   */
  foodMadeSafe?: string;
  /**
   * What will stop this happening again. Mandatory on new records;
   * absent on legacy rows.
   */
  preventRecurrence?: string;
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
  /**
   * Idempotency key for actions mirrored from another record (B4), e.g.
   * `delivery:<deliveryId>`. Saving the same source twice returns the
   * existing register entry instead of duplicating evidence. Absent on
   * actions entered directly on the corrective screen.
   */
  sourceKey?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Crash-subset sanitizer: stored/imported rows that are not recognisable
 * corrective actions (or carry an impossible date) are dropped from the
 * register view rather than crashing summaries/exports downstream (B5).
 * Unknown extra fields on valid rows are preserved.
 */
export function sanitizeCorrectiveActions(value: unknown): CorrectiveAction[] {
  if (!Array.isArray(value)) return [];
  const out: CorrectiveAction[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    if (!str(raw.id) || !str(raw.module) || !str(raw.refId)) continue;
    if (!isValidDateStr(raw.date)) continue;
    if (!str(raw.whatHappened).trim() || !str(raw.actionTaken).trim()) continue;
    const rec = { ...(raw as unknown as CorrectiveAction) };
    rec.foodAtRisk = raw.foodAtRisk === true;
    rec.foodDiscarded = raw.foodDiscarded === true;
    rec.followUpNeeded = raw.followUpNeeded === true;
    rec.handledBy = str(raw.handledBy);
    if (typeof raw.recheckTemperature !== 'number' || !Number.isFinite(raw.recheckTemperature)) {
      delete rec.recheckTemperature;
    }
    out.push(rec);
  }
  return out;
}

export function listCorrectiveActions(): CorrectiveAction[] {
  return sanitizeCorrectiveActions(load<unknown>(STORAGE_KEYS.correctiveActions, []));
}

export function saveCorrectiveAction(a: Omit<CorrectiveAction, 'id' | 'createdAt'>): CorrectiveAction {
  const all = listCorrectiveActions();
  // Mirrored actions (deliveries etc.) save idempotently by sourceKey:
  // a double-tap or re-save must not duplicate the register entry.
  if (a.sourceKey) {
    const existing = all.find((x) => x.sourceKey === a.sourceKey);
    if (existing) return existing;
  }
  const rec: CorrectiveAction = {
    ...a,
    whatHappened: a.whatHappened.trim(),
    actionTaken: a.actionTaken.trim(),
    handledBy: a.handledBy.trim(),
    // An impossible date would poison every date-sorted export; the
    // action happened when it was recorded, so fall back to today.
    date: isValidDateStr(a.date) ? a.date : todayComplianceDate(),
    id: `ca-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  save(STORAGE_KEYS.correctiveActions, [rec, ...all]);
  return rec;
}

/**
 * Keep a mirrored corrective entry in sync when its source record is
 * edited (E1): update the register copy in place (id/createdAt and any
 * follow-up fields preserved), create it when an edit introduces a
 * problem, or remove it when an edit shows there was no problem — the
 * audit trail keeps the before/after either way.
 */
export function syncMirroredCorrectiveAction(
  sourceKey: string,
  entry: Omit<CorrectiveAction, 'id' | 'createdAt'> | null,
): 'created' | 'updated' | 'removed' | 'none' {
  const all = listCorrectiveActions();
  const existing = all.find((x) => x.sourceKey === sourceKey);
  if (!entry) {
    if (!existing) return 'none';
    save(STORAGE_KEYS.correctiveActions, all.filter((x) => x.sourceKey !== sourceKey));
    return 'removed';
  }
  if (!existing) {
    saveCorrectiveAction(entry);
    return 'created';
  }
  const updated: CorrectiveAction = {
    ...existing,
    ...entry,
    id: existing.id,
    createdAt: existing.createdAt,
    whatHappened: entry.whatHappened.trim(),
    actionTaken: entry.actionTaken.trim(),
    handledBy: entry.handledBy.trim(),
    date: isValidDateStr(entry.date) ? entry.date : existing.date,
  };
  save(STORAGE_KEYS.correctiveActions, all.map((x) => (x.sourceKey === sourceKey ? updated : x)));
  return 'updated';
}

/* ------------------------------------------------------------------ */
/* Delivery problems -> unified register (B4)                          */
/*                                                                     */
/* Delivery receiving used to keep its corrective action as free text  */
/* on the delivery record only, invisible to the corrective register,  */
/* exceptions and follow-up tracking. The delivery record still keeps  */
/* its embedded copy (existing exports read it), but the same action   */
/* is now also written here, keyed by delivery id.                     */
/* ------------------------------------------------------------------ */

export interface DeliveryCorrectiveInput {
  deliveryId: string;
  date: string; // yyyy-MM-dd
  supplierName: string;
  itemsReceived: string;
  /** Human-readable failed checks, e.g. ['Temperature not acceptable']. */
  problems: string[];
  accepted: boolean;
  /** Staff-entered corrective action text. Required when problems exist. */
  correctiveAction: string;
  handledBy: string;
}

/**
 * Build the register entry for a problem delivery, or null when there
 * is nothing to record (no problems) or staff have not said what they
 * did — a problem delivery without a corrective action must not save.
 * Nothing is invented: foodMadeSafe/preventRecurrence stay unset (the
 * staff text is the action taken), except that a rejected delivery was
 * by definition not put into stock.
 */
export function deliveryCorrectiveAction(
  input: DeliveryCorrectiveInput,
): Omit<CorrectiveAction, 'id' | 'createdAt'> | null {
  const problems = input.problems.map((p) => p.trim()).filter(Boolean);
  const actionTaken = input.correctiveAction.trim();
  if (!problems.length || !actionTaken || !input.deliveryId) return null;
  return {
    module: 'deliveries',
    refId: input.deliveryId,
    sourceKey: `delivery:${input.deliveryId}`,
    date: input.date,
    whatHappened:
      `Delivery problem (${input.supplierName || 'supplier'}): ${problems.join('; ')}` +
      (input.itemsReceived.trim() ? ` — ${input.itemsReceived.trim()}` : ''),
    actionTaken,
    foodAtRisk: true,
    foodDiscarded: !input.accepted,
    ...(input.accepted
      ? {}
      : { foodMadeSafe: 'Rejected / returned to supplier — not put into stock' }),
    handledBy: input.handledBy,
    // Accepted despite a problem still needs a manager follow-up;
    // a rejected delivery is closed out by the rejection itself.
    followUpNeeded: input.accepted,
  };
}

export function correctiveSummary(refId?: string): string {
  const all = listCorrectiveActions();
  const items = refId ? all.filter((a) => a.refId === refId) : all;
  if (!items.length) return '';
  const a = items[0];
  const recheck = a.recheckTemperature !== undefined && Number.isFinite(a.recheckTemperature)
    ? ` Recheck: ${a.recheckTemperature.toFixed(1)}°C.` : '';
  const madeSafe = a.foodMadeSafe ? ` Food made safe: ${a.foodMadeSafe}.` : '';
  const prevent = a.preventRecurrence ? ` Prevent recurrence: ${a.preventRecurrence}.` : '';
  return `What happened: ${a.whatHappened}. Action: ${a.actionTaken}. Food at risk: ${a.foodAtRisk ? 'yes' : 'no'}. Food discarded: ${a.foodDiscarded ? 'yes' : 'no'}.${madeSafe}${prevent} Handled by: ${a.handledBy}. Follow-up: ${a.followUpNeeded ? 'yes' : 'no'}.${recheck}`;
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

/** Mandatory MPI answers, offered as one-tap chips (staff still choose). */
export const FOOD_MADE_SAFE_OPTIONS = [
  'No food affected',
  'Moved food to a safe unit',
  'Discarded affected food',
  'Rapidly chilled / reheated safely',
  'Isolated food — manager to decide',
];

export const PREVENT_RECURRENCE_OPTIONS = [
  'Retrained staff on this check',
  'Checked door / seal / settings',
  'Technician booked',
  'Extra checks scheduled',
  'Reduced stock / improved airflow',
  'Manager follow-up booked',
];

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
  /** '' in every suggestion/previous draft: staff answer for THIS failure. */
  foodMadeSafe: string;
  preventRecurrence: string;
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
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Not cooling — moved stock',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Food discarded',
    whatHappened: 'Unit not reaching temperature',
    actionTaken: 'Discarded affected food',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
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
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Stock freezing risk — moved stock',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Moved stock to another unit',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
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
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Unit fault — called technician',
    whatHappened: 'Unit fault / needs service',
    actionTaken: 'Called technician',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
  },
  {
    label: 'Food discarded',
    whatHappened: 'Other',
    actionTaken: 'Discarded affected food',
    foodAtRisk: null,
    foodDiscarded: null,
    followUpNeeded: null,
    foodMadeSafe: '',
    preventRecurrence: '',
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
      // Made-safe / prevent-recurrence are not copied either: last time's
      // prevention does not prove this failure was dealt with.
      foodMadeSafe: '',
      preventRecurrence: '',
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
  /** How the food was made safe. '' = not answered; mandatory to save. */
  foodMadeSafe: string;
  /** What stops this happening again. '' = not answered; mandatory. */
  preventRecurrence: string;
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
 * whether food was at risk (and, if so, whether it was discarded), how
 * the food was made safe, what will prevent recurrence, entered the
 * recheck temperature taken after the action, and answered the
 * follow-up question — unless the recheck is still out of range, in
 * which case follow-up is forced on (see effectiveFollowUpNeeded).
 */
export function correctiveCanSave(a: CorrectiveAnswers): boolean {
  if (!a.whatHappened || !a.actionTaken || !a.handledBy) return false;
  if (a.foodAtRisk === null) return false;
  if (a.foodAtRisk && a.foodDiscarded === null) return false;
  if (!a.foodMadeSafe?.trim() || !a.preventRecurrence?.trim()) return false;
  if (parseRecheckTemperature(a.recheckTemperature) === null) return false;
  if (!recheckStillOutOfRange(a) && a.followUpNeeded === null) return false;
  return true;
}

/** Follow-up is mandatory while the recheck is still out of range. */
export function effectiveFollowUpNeeded(a: CorrectiveAnswers): boolean {
  return recheckStillOutOfRange(a) ? true : a.followUpNeeded === true;
}
