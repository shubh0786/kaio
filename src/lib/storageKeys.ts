/** Central registry of localStorage keys used by Kaio. */
export const STORAGE_PREFIXES = ['cafe-', 'kaio-'] as const;

export const STORAGE_KEYS = {
  recorder: 'cafe-recorder',
  theme: 'cafe-theme',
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
} as const;

export function isKaioStorageKey(key: string): boolean {
  return STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

// Keys that can exist without the user having any real records yet.
const NON_DATA_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.theme,
  STORAGE_KEYS.demoMode,
  STORAGE_KEYS.setupComplete,
]);

/**
 * True when this device already holds Kaio data (e.g. from before the setup
 * wizard existed). Such users must never be forced through setup, whose
 * defaults would overwrite their equipment, staff and records.
 */
export function hasExistingKaioData(): boolean {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isKaioStorageKey(key) || NON_DATA_KEYS.has(key)) continue;
    const value = localStorage.getItem(key);
    if (value && !['[]', '{}', 'null', '""'].includes(value.trim())) return true;
  }
  return false;
}
