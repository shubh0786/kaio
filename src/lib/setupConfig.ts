import { load, save, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit } from '../temp-log/types';
import { FRIDGE_MAX_C } from './mpiRules';

/**
 * Setup-wizard answers -> persisted configuration -> generated tasks.
 *
 * The wizard used to collect business type, opening days and food
 * processes and then throw them away ("Generate my tasks" only seeded
 * equipment + staff). This module is the single place those answers are
 * turned into (a) the records a venue is expected to keep and (b) the
 * task configuration Today / Guided checks read back, so the three
 * surfaces can never drift apart.
 *
 * Risk-category presets are a SCAFFOLD: low / medium / high hospitality
 * templates with the records each category is expected to keep. They are
 * labelled "Draft — pending MPI detail" everywhere they surface and must
 * be checked against the current MPI Food Control Plan template for the
 * venue's actual scope before being relied on for verification.
 */

export const RISK_PRESET_DRAFT_LABEL = 'Draft — pending MPI detail';

/** Subset of nav's Tab used by required records (kept local so this module stays test-compilable without the router). */
export type RecordTab =
  | 'temps' | 'diary' | 'cleaning' | 'cooking' | 'cooling' | 'allergens'
  | 'calibration' | 'suppliers' | 'staff' | 'complaints' | 'incidents' | 'review';

export type RiskCategory = 'low' | 'medium' | 'high';
export type OpeningDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export type Cadence =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | '4-weekly'
  | 'on-delivery'
  | 'as-needed'
  | 'keep-up-to-date';

export interface SetupProcesses {
  cooks: boolean;
  cools: boolean;
  reheats: boolean;
  displays: boolean;
}

export type RecordId =
  | 'temperatures'
  | 'diary'
  | 'cleaning'
  | 'cleaning-deep'
  | 'cooking'
  | 'cooling'
  | 'reheating'
  | 'allergens'
  | 'calibration'
  | 'suppliers'
  | 'staff'
  | 'complaints'
  | 'incidents'
  | 'review';

export interface RequiredRecord {
  id: RecordId;
  label: string;
  cadence: Cadence;
  tab: RecordTab;
  detail: string;
}

export interface GeneratedTask {
  id: string;
  /** Record this task satisfies; temperature tasks expand one per unit. */
  kind: RecordId;
  label: string;
  location?: string;
  cadence: Cadence;
  tab: RecordTab;
  /** Weekdays the task is expected (daily/weekly tasks only run then). */
  openingDays: OpeningDay[];
}

export interface SetupConfig {
  version: 1;
  businessType: string;
  openingDays: OpeningDay[];
  processes: SetupProcesses;
  riskCategory: RiskCategory;
  /** Always true until the presets are checked against MPI detail. */
  riskPresetDraft: true;
  cleaningCadence: 'daily' | 'daily + weekly deep clean';
  requiredRecords: RequiredRecord[];
  generatedTasks: GeneratedTask[];
  generatedAt: string; // ISO timestamp of the "Generate my tasks" run
}

export interface RiskPreset {
  id: RiskCategory;
  label: string;
  description: string;
  /** Template records for the category, before process gating. */
  records: RequiredRecord[];
}

const rec = (
  id: RecordId,
  label: string,
  cadence: Cadence,
  tab: RecordTab,
  detail: string,
): RequiredRecord => ({ id, label, cadence, tab, detail });

const BASE_RECORDS: RequiredRecord[] = [
  rec('diary', 'Daily diary', 'daily', 'diary', 'Opening & closing checks each trading day'),
  rec('cleaning', 'Cleaning log', 'daily', 'cleaning', 'Daily cleaning tasks'),
  rec('suppliers', 'Suppliers & deliveries', 'on-delivery', 'suppliers', 'Check and record each delivery'),
  rec('staff', 'Staff training & sickness', 'as-needed', 'staff', 'Training records; sick staff stood down'),
  rec('complaints', 'Customer complaints', 'as-needed', 'complaints', 'Record and act on complaints'),
  rec('incidents', 'Incidents', 'as-needed', 'incidents', 'Record anything that goes wrong'),
  rec('review', '4-week review', '4-weekly', 'review', 'Periodic Food Control Plan review'),
];

const COOK_SERVE_RECORDS: RequiredRecord[] = [
  rec('temperatures', 'Temperature checks', 'daily', 'temps', 'Every fridge, freezer and display, daily'),
  rec('cooking', 'Cooking validation', 'weekly', 'cooking', 'Prove each cooking method, then validate weekly'),
  rec('allergens', 'Allergen matrix', 'keep-up-to-date', 'allergens', 'Menu allergens kept current'),
  rec('calibration', 'Thermometer calibration', 'monthly', 'calibration', 'Probe thermometer checked monthly'),
];

export const RISK_PRESETS: RiskPreset[] = [
  {
    id: 'low',
    label: 'Low risk',
    description: 'Pre-packaged food and drinks, little or no cooking.',
    records: [...BASE_RECORDS],
  },
  {
    id: 'medium',
    label: 'Medium risk',
    description: 'Cook and serve the same day — typical café or restaurant.',
    records: [...COOK_SERVE_RECORDS, ...BASE_RECORDS],
  },
  {
    id: 'high',
    label: 'High risk',
    description: 'Cooling and reheating, large batches, or vulnerable customers.',
    records: [
      ...COOK_SERVE_RECORDS,
      rec('cooling', 'Cooling records', 'weekly', 'cooling', 'Prove each cooling method, then validate weekly'),
      rec('reheating', 'Reheating validation', 'weekly', 'cooking', 'Reheat to a safe temperature, validated weekly'),
      rec('cleaning-deep', 'Weekly deep clean', 'weekly', 'cleaning', 'Deep clean on top of daily cleaning'),
      // High risk upgrades the staff record from as-needed to a monthly check.
      ...BASE_RECORDS.map((r) =>
        r.id === 'staff' ? { ...r, cadence: 'monthly' as Cadence, detail: 'Training & sickness checked monthly' } : r,
      ),
    ],
  },
];

export function riskPreset(id: RiskCategory): RiskPreset {
  return RISK_PRESETS.find((p) => p.id === id) ?? RISK_PRESETS[1];
}

export interface SetupAnswers {
  businessType: string;
  openingDays: OpeningDay[];
  processes: SetupProcesses;
  riskCategory: RiskCategory;
  units: Unit[];
}

/**
 * Required records = preset template, gated by what the venue actually
 * does, plus process-driven records the preset would otherwise miss
 * (e.g. a low-risk venue that cools food still needs cooling records).
 * Equipment always wins: fridges on site means temperature checks.
 */
export function requiredRecordsFor(answers: SetupAnswers): RequiredRecord[] {
  const { processes, units } = answers;
  const applicable = (r: RequiredRecord): boolean => {
    switch (r.id) {
      case 'temperatures': return units.length > 0;
      case 'cooking': return processes.cooks;
      case 'cooling': return processes.cools;
      case 'reheating': return processes.reheats;
      case 'allergens': return processes.cooks || processes.displays;
      case 'calibration': return processes.cooks || processes.cools || processes.reheats;
      default: return true;
    }
  };

  const byId = new Map<RecordId, RequiredRecord>();
  for (const r of riskPreset(answers.riskCategory).records) {
    if (applicable(r)) byId.set(r.id, r);
  }
  // Process / equipment driven additions, whatever the preset says.
  const extra = (r: RequiredRecord) => { if (applicable(r) && !byId.has(r.id)) byId.set(r.id, r); };
  extra(rec('temperatures', 'Temperature checks', 'daily', 'temps', 'Every fridge, freezer and display, daily'));
  extra(rec('cooking', 'Cooking validation', 'weekly', 'cooking', 'Prove each cooking method, then validate weekly'));
  extra(rec('cooling', 'Cooling records', 'weekly', 'cooling', 'Prove each cooling method, then validate weekly'));
  extra(rec('reheating', 'Reheating validation', 'weekly', 'cooking', 'Reheat to a safe temperature, validated weekly'));
  extra(rec('allergens', 'Allergen matrix', 'keep-up-to-date', 'allergens', 'Menu allergens kept current'));
  extra(rec('calibration', 'Thermometer calibration', 'monthly', 'calibration', 'Probe thermometer checked monthly'));

  // Stable, Today-friendly order regardless of preset composition.
  const ORDER: RecordId[] = [
    'temperatures', 'diary', 'cleaning', 'cleaning-deep', 'cooking', 'cooling',
    'reheating', 'calibration', 'allergens', 'suppliers', 'staff',
    'complaints', 'incidents', 'review',
  ];
  return ORDER.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
}

/** Expand required records into the concrete task configuration. */
export function generateTasks(answers: SetupAnswers, records: RequiredRecord[]): GeneratedTask[] {
  const tasks: GeneratedTask[] = [];
  for (const r of records) {
    if (r.id === 'temperatures') {
      // One daily task per piece of equipment, matching Today/Guided ids.
      for (const u of answers.units) {
        tasks.push({
          id: `temp-${u.id}`, kind: 'temperatures', label: 'Temperature check',
          location: u.name, cadence: 'daily', tab: 'temps', openingDays: answers.openingDays,
        });
      }
    } else {
      tasks.push({
        id: r.id, kind: r.id, label: r.label, cadence: r.cadence,
        tab: r.tab, openingDays: answers.openingDays,
      });
    }
  }
  return tasks;
}

export function buildSetupConfig(answers: SetupAnswers, generatedAt = new Date().toISOString()): SetupConfig {
  const requiredRecords = requiredRecordsFor(answers);
  return {
    version: 1,
    businessType: answers.businessType,
    openingDays: answers.openingDays,
    processes: answers.processes,
    riskCategory: answers.riskCategory,
    riskPresetDraft: true,
    cleaningCadence: requiredRecords.some((r) => r.id === 'cleaning-deep')
      ? 'daily + weekly deep clean'
      : 'daily',
    requiredRecords,
    generatedTasks: generateTasks(answers, requiredRecords),
    generatedAt,
  };
}

/** Equipment units the wizard seeds (shared by preview + finish). */
export function buildEquipmentUnits(fridges: number, freezers: number, displays: boolean): Unit[] {
  const units: Unit[] = [];
  for (let i = 1; i <= fridges; i++) units.push({ id: `f-${i}`, name: `Fridge ${i}`, minTemp: 0, maxTemp: FRIDGE_MAX_C });
  for (let i = 1; i <= freezers; i++) units.push({ id: `z-${i}`, name: `Freezer ${i}`, minTemp: -25, maxTemp: -18 });
  if (displays) units.push({ id: 'disp-1', name: 'Display fridge', minTemp: 0, maxTemp: FRIDGE_MAX_C });
  return units;
}

/**
 * Persist every answer under its own key (so other screens can read just
 * the piece they need) plus the full config and the generated task list.
 */
export function saveSetupConfig(config: SetupConfig): void {
  saveStr(STORAGE_KEYS.businessType, config.businessType);
  save(STORAGE_KEYS.openingDays, config.openingDays);
  save(STORAGE_KEYS.setupProcesses, config.processes);
  saveStr(STORAGE_KEYS.riskCategory, config.riskCategory);
  save(STORAGE_KEYS.setupConfig, config);
  save(STORAGE_KEYS.taskConfig, config.generatedTasks);
}

export function loadSetupConfig(): SetupConfig | null {
  const config = load<SetupConfig | null>(STORAGE_KEYS.setupConfig, null);
  if (
    !config || config.version !== 1 ||
    !Array.isArray(config.openingDays) || !Array.isArray(config.generatedTasks) ||
    !Array.isArray(config.requiredRecords) || !config.processes
  ) return null;
  return config;
}

export function hasGeneratedTask(config: SetupConfig | null, kind: RecordId): boolean {
  return !!config?.generatedTasks.some((t) => t.kind === kind);
}

const WEEKDAYS: OpeningDay[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** True when the venue trades on `date` (yyyy-MM-dd). No config = always open (legacy). */
export function isOpeningDay(date: string, config: SetupConfig | null): boolean {
  if (!config || config.openingDays.length === 0) return true;
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00`).getDay()];
  return config.openingDays.includes(weekday);
}
