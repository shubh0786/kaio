/** Central registry of localStorage keys used by Kaio. These are logical
 * keys: beta builds store them under a `beta:` physical prefix (see
 * storageNamespace.ts); live builds use them exactly as written. */
import { listCurrentKaioEntries } from './storageNamespace';
export const STORAGE_PREFIXES = ['cafe-', 'kaio-'] as const;

export const STORAGE_KEYS = {
  recorder: 'cafe-recorder',
  theme: 'cafe-theme',
  design: 'kaio-design',
  homeMode: 'kaio-home-mode',
  venueTitle: 'kaio-venue-title',
  tempUnits: 'cafe-tl-units',
  tempRecords: 'cafe-tl-records',
  tempNotes: 'cafe-tl-notes',
  tempScreen: 'cafe-tl-screen',
  diaryChecks: 'cafe-diary-checks',
  cleaningLog: 'cafe-cleaning-log',
  maintenanceLog: 'cafe-maintenance-log',
  staffList: 'cafe-staff-list',
  trainingRecords: 'cafe-training-records',
  quizRecords: 'kaio-quiz-records-v1',
  sicknessLog: 'cafe-sickness-log',
  suppliers: 'cafe-suppliers',
  deliveries: 'cafe-deliveries',
  complaints: 'cafe-complaints',
  incidents: 'cafe-incidents',
  reviews: 'cafe-reviews',
  menuItems: 'kaio-menu-items',
  allergens: 'kaio-allergens',
  outsourcedProducts: 'kaio-outsourced-products',
  cookingMethods: 'kaio-cooking-methods',
  weeklyCookingChecks: 'kaio-weekly-cooking-checks',
  coolingMethods: 'kaio-cooling-methods',
  weeklyCoolingChecks: 'kaio-weekly-cooling-checks',
  calibrations: 'kaio-calibrations',
  kitchenTasks: 'kaio-kitchen-tasks-v1',
  missedTasks: 'kaio-missed-tasks-v1',
  diaryMoves: 'kaio-diary-moves-v1',
  demoMode: 'kaio-demo-mode',
  setupComplete: 'kaio-setup-complete',
  lastBackupAt: 'kaio-last-backup-at',
  correctiveActions: 'kaio-corrective-actions-v1',
  certificates: 'kaio-certificates-v1',
  closedDays: 'kaio-closed-days-v1',
  schemaVersion: 'kaio-schema-version',
  staffPins: 'kaio-staff-pins-v1',
  pinEnabled: 'kaio-pin-enabled',
  pinSessionMinutes: 'kaio-pin-session-minutes',
  auditTrail: 'kaio-audit-trail-v1',
  businessType: 'kaio-business-type',
  openingDays: 'kaio-opening-days-v1',
  setupProcesses: 'kaio-setup-processes-v1',
  riskCategory: 'kaio-risk-category',
  setupConfig: 'kaio-setup-config-v1',
  taskConfig: 'kaio-task-config-v1',
  unitWalkOrder: 'kaio-unit-walk-order-v1',
  guidedSnooze: 'kaio-guided-snooze-v1',
  staffMode: 'kaio-staff-mode',
  managerPin: 'kaio-manager-pin-v1',
  opsRoster: 'kaio-ops-roster-v1',
  opsPrep: 'kaio-ops-prep-v1',
  opsPrepTemplates: 'kaio-ops-prep-templates-v1',
  opsStock: 'kaio-ops-stock-v1',
  opsLabels: 'kaio-ops-labels-v1',
  opsWaste: 'kaio-ops-waste-v1',
  equipment: 'kaio-equipment-v1',
} as const;

export function isKaioStorageKey(key: string): boolean {
  return STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Every key registered above — the allowed-keys list for restore/gather
 *  (backup.ts adds its documented legacy/module keys on top of this). */
export const KNOWN_STORAGE_KEYS: ReadonlySet<string> = new Set(Object.values(STORAGE_KEYS));

export function isKnownStorageKey(key: string): boolean {
  return KNOWN_STORAGE_KEYS.has(key);
}

/**
 * Keys whose values are stored as plain strings (via saveStr/loadStr), not
 * JSON. Everything else Kaio stores is JSON (via save/load). Backup/restore
 * relies on this split to round-trip values without corrupting either kind —
 * e.g. the business name in `kaio-venue-title` is a plain string, so reading
 * it with the JSON loader returns the fallback instead of the name.
 */
export const RAW_STRING_STORAGE_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.recorder,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.design,
  STORAGE_KEYS.homeMode,
  STORAGE_KEYS.venueTitle,
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.setupComplete,
  STORAGE_KEYS.lastBackupAt,
  STORAGE_KEYS.schemaVersion,
  STORAGE_KEYS.pinEnabled,
  STORAGE_KEYS.pinSessionMinutes,
  STORAGE_KEYS.businessType,
  STORAGE_KEYS.riskCategory,
  STORAGE_KEYS.staffMode,
]);

// Keys that can exist without the user having any real records yet.
const NON_DATA_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.theme,
  STORAGE_KEYS.design,
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.setupComplete,
  STORAGE_KEYS.schemaVersion,
  STORAGE_KEYS.staffMode,
  STORAGE_KEYS.managerPin,
  'kaio-build', // cache-bust marker from index.html, not user data
]);

/**
 * True when this device already holds Kaio data (e.g. from before the setup
 * wizard existed). Such users must never be forced through setup, whose
 * defaults would overwrite their equipment, staff and records.
 */
export function hasExistingKaioData(): boolean {
  try {
    // Namespace-aware: beta must not treat live records as its own
    // existing data (or vice versa) on the shared origin.
    for (const [key, value] of listCurrentKaioEntries()) {
      if (NON_DATA_KEYS.has(key)) continue;
      if (value && !['[]', '{}', 'null', '""'].includes(value.trim())) return true;
    }
  } catch {
    return false;
  }
  return false;
}
