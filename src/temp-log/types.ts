export interface Unit {
  id: string;
  name: string;
  minTemp: number;
  maxTemp: number;
}

/**
 * Amendment metadata (E3): when a recorded temperature is corrected or
 * cleared, the new entry carries what it replaced — original value,
 * recorder, signature and entry time — plus who amended it, when, and
 * why. The original entry also stays in history untouched; this makes
 * the amendment self-describing in the verifier pack and after a
 * backup/restore, without relying on the audit trail alone.
 */
export interface TempAmendment {
  /** Id of the entry replaced, when it had one (legacy rows may not). */
  originalRecordId?: string;
  originalTemperature: string;
  originalRecorder?: string;
  originalSigned?: boolean;
  originalSignedAt?: string; // ISO
  originalEnteredAt?: string; // ISO
  amendedBy: string;
  amendedAt: string; // ISO
  /** Reason given at the edit gate; '' only for a same-day correction
   *  by the original recorder before the record was committed. */
  reason: string;
}

export interface TemperatureRecord {
  /** Unique entry id (rechecks append a new entry; older records have none). */
  id?: string;
  unitId: string;
  date: string;
  temperature: string;
  correctiveAction?: string;
  /** Who recorded it (optional; older records have none). */
  recorder?: string;
  /** True when the recorder confirmed with their PIN. */
  signed?: boolean;
  signedAt?: string; // ISO
  /** When this record was first entered on this device (ISO). For imported
   *  records this is the import time — import never carries a signature. */
  enteredAt?: string;
  /** When the value was last edited after creation (ISO). */
  editedAt?: string;
  /** True when the record arrived via Backup & Restore import (unsigned). */
  imported?: boolean;
  /** Reason given for a late/backfilled entry or a gated edit. */
  lateReason?: string;
  /** Set when this entry amends (corrects/clears) an earlier reading. */
  amendment?: TempAmendment;
}

export interface DailyNote {
  date: string;
  note: string;
  recorder: string;
  enteredAt?: string; // ISO
  imported?: boolean;
}

export type TempScreen = 'landing' | 'logging' | 'complete' | 'records' | 'dashboard' | 'calendar';

export const ACCENT = '#0a5e5e';
export const ACCENT_LIGHT = '#0d7a7a';
export const GOLD = '#14b8a6';

export const UNIT_PRESETS = [
  { label: 'Fridge', min: 0, max: 5 },
  { label: 'Chiller', min: -2, max: 2 },
  { label: 'Freezer', min: -25, max: -18 },
] as const;

export const CHART_COLORS = ['#0a5e5e', '#14b8a6', '#0d7a7a', '#e6c66e', '#003d8f', '#d4af37', '#0050b3', '#8b6914'];
export const CONFETTI_COLORS = ['#0a5e5e', '#14b8a6', '#0d7a7a', '#e6c66e', '#ffffff', '#d4af37', '#003d8f', '#f5e6b8'];
