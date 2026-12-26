export interface Unit {
  id: string;
  name: string;
  minTemp: number;
  maxTemp: number;
}

export interface TemperatureRecord {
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
