/**
 * MPI record-completeness rules shared by the training, sickness,
 * complaints and missed-task forms. Pure validators (no storage, no DOM)
 * so the mandatory-field rules are unit-testable; components own the UI.
 * Legacy records missing the new fields stay readable — these rules gate
 * new saves only, they never rewrite history.
 * Thresholds (e.g. the 48-hour sickness return) come from mpiRules
 * (MPI Template Food Control Plan S39-00006), never restated here.
 */

import { earliestSicknessReturnDate, sicknessReturnDateOk } from './mpiRules';

const blank = (v: string | null | undefined): boolean => !v || v.trim() === '';

/* ------------------------------------------------------------------ */
/* Training: trainer + trainee signatures                              */
/* ------------------------------------------------------------------ */

export interface TrainingSignatureInput {
  staffId: string;
  topic: string;
  date: string; // yyyy-MM-dd
  /** Trainee (the person trained) signature — typed name. */
  traineeSignature: string;
  /** Trainer (the person who delivered/verified training) signature. */
  trainerSignature: string;
}

/** Error message for the form, or null when the record may save. */
export function validateTrainingRecord(input: TrainingSignatureInput): string | null {
  if (blank(input.staffId)) return 'Choose the staff member who was trained.';
  if (blank(input.topic)) return 'Choose a training topic.';
  if (blank(input.date)) return 'Enter the training date.';
  if (blank(input.traineeSignature)) return 'Trainee signature is required — the person trained signs their name.';
  if (blank(input.trainerSignature)) return 'Trainer signature is required — the person who trained them signs their name.';
  return null;
}

/* ------------------------------------------------------------------ */
/* Sickness: return-to-work date                                       */
/* ------------------------------------------------------------------ */

export interface SicknessInput {
  name: string;
  symptoms: string;
  date: string; // yyyy-MM-dd, first sick / reported date
  /** yyyy-MM-dd the person returned (cleared) to work; '' = not back yet. */
  returnDate?: string;
}

export function validateSicknessRecord(input: SicknessInput): string | null {
  if (blank(input.name)) return 'Enter the staff member’s name.';
  if (blank(input.date)) return 'Enter the sickness date.';
  if (!blank(input.returnDate) && (input.returnDate as string) < input.date) {
    return 'Return-to-work date cannot be before the sickness date.';
  }
  // 48-hour rule (S39-00006): date-only records gate on sickness date
  // + 2 days as a minimum; staff must also be 48h symptom-free.
  if (!blank(input.returnDate) && !sicknessReturnDateOk(input.date, input.returnDate)) {
    const earliest = earliestSicknessReturnDate(input.date);
    return `Return-to-work must be at least 48 hours after symptoms stop${earliest ? ` — earliest return date ${earliest}` : ''}.`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Complaints: batch/lot + suspected cause                             */
/* ------------------------------------------------------------------ */

export interface ComplaintInput {
  customerName: string;
  complaint: string;
  affectedFood: string;
  /** Batch/lot of the affected food; "unknown" is an explicit answer. */
  batchLot: string;
  /** Suspected cause; "not yet known" is an explicit answer. */
  cause: string;
}

export type ComplaintErrors = Partial<Record<keyof ComplaintInput, string>>;

export function validateComplaint(input: ComplaintInput): ComplaintErrors {
  const errors: ComplaintErrors = {};
  if (blank(input.customerName)) errors.customerName = 'Customer name is required.';
  if (blank(input.complaint)) errors.complaint = 'Complaint description is required.';
  if (blank(input.affectedFood)) errors.affectedFood = 'Affected food is required.';
  if (blank(input.batchLot)) {
    errors.batchLot = 'Batch/lot is required — write “unknown” if it cannot be traced.';
  }
  if (blank(input.cause)) {
    errors.cause = 'Suspected cause is required — write “not yet known” while investigating.';
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Missed tasks: manager reason + late flag                            */
/* ------------------------------------------------------------------ */

export interface MissedCompletionInput {
  /** ISO due timestamp/date of the missed check. */
  due: string;
  /** yyyy-MM-dd the task was actually performed. */
  performedDate: string;
  /** Why it was missed / completed late — manager's explanation. */
  managerReason: string;
  /** Only a manager may complete a missed (overdue) check. */
  isManager: boolean;
  /** ISO timestamp the completion is being entered (defaults to now). */
  enteredAt?: string;
}

export interface MissedCompletion {
  /** Performed after the due date. */
  late: boolean;
  /** Entered after the due date, even if performed on the due date. */
  lateEntry: boolean;
}

const datePart = (iso: string): string => iso.slice(0, 10);

/**
 * Gate + flags for completing a missed check. Returns an error message
 * string when the completion must be refused, otherwise the late flags
 * to store on the record so a verifier can see it was not on time.
 */
export function missedTaskCompletion(
  input: MissedCompletionInput,
): MissedCompletion | string {
  if (!input.isManager) return 'Only a manager can complete a missed check.';
  if (blank(input.performedDate)) return 'Enter the date the task was performed.';
  if (blank(input.managerReason)) {
    return 'Manager reason is required — say why this check was missed or completed late.';
  }
  const dueDate = datePart(input.due);
  const enteredDate = datePart(input.enteredAt ?? new Date().toISOString());
  if (input.performedDate > enteredDate) return 'Performed date cannot be in the future.';
  return {
    late: !!dueDate && input.performedDate > dueDate,
    lateEntry: !!dueDate && enteredDate > dueDate,
  };
}
