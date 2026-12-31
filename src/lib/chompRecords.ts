import { load, save } from './storage';
import { appendAudit } from './auditTrail';
import type { SignOff } from './pinAuth';

/**
 * Chomp-parity records that had no home in the existing modules
 * (workstream 2/3). Self-contained: own `kaio-` localStorage keys, own
 * validation/assessment rules, audit via the shared append-only trail.
 * The coordinator wires `ChompRecords` into nav; nothing here touches
 * App/Settings/Verify/storageKeys.
 *
 * Already covered elsewhere (not duplicated as primary records, but the
 * explicit Chomp-format forms below complement them):
 *  - Pest toggle + notes: DailyDiary weekly checks.
 *  - Basic maintenance task log: CleaningMaintenance.
 *  - Cooling start/mid/end proving attempts: CoolingRecords.
 *  - Ice-point + boiling-point calibration: Calibration (altitude was missing).
 */

export const CHOMP_KEYS = {
  receivingSending: 'kaio-chomp-receiving-sending-v1',
  diaryTopics: 'kaio-chomp-diary-topics-v1',
  pestChecks: 'kaio-chomp-pest-checks-v1',
  maintenance: 'kaio-chomp-maintenance-v1',
  foodRecalls: 'kaio-chomp-food-recalls-v1',
  hotHolding: 'kaio-chomp-hot-holding-v1',
  reheating: 'kaio-chomp-reheating-v1',
  cooling: 'kaio-chomp-cooling-3stage-v1',
  meatPoultry: 'kaio-chomp-meat-poultry-weekly-v1',
  calibration: 'kaio-chomp-calibration-v1',
} as const;

export type ChompKind = keyof typeof CHOMP_KEYS;

export const CHOMP_KIND_LABELS: Record<ChompKind, string> = {
  receivingSending: 'Receiving & Sending',
  diaryTopics: 'Diary Topic',
  pestChecks: 'Pest Check',
  maintenance: 'Maintenance Log',
  foodRecalls: 'Food Recall',
  hotHolding: 'Hot Holding',
  reheating: 'Reheating',
  cooling: 'Cooling (3-stage)',
  meatPoultry: 'Meat / Poultry Weekly Batch',
  calibration: 'Calibration',
};

interface BaseRecord {
  id: string;
  date: string; // yyyy-MM-dd
  recorder: string;
  signed: boolean;
  createdAt: string; // ISO
  /** Last edit stamp (E1); absent on never-edited/legacy records. */
  editedAt?: string; // ISO
  editedBy?: string;
}

export type StorageClass = 'chilled' | 'frozen' | 'hot' | 'dry' | 'live-shellfish' | 'ambient';

export const RECEIVING_CATEGORIES: { value: Exclude<StorageClass,'ambient'>; label: string; limit: string }[] = [
  { value: 'chilled', label: 'Chilled', limit: '≤5°C' },
  { value: 'frozen', label: 'Frozen', limit: 'Frozen firm' },
  { value: 'hot', label: 'Hot', limit: '≥60°C' },
  { value: 'dry', label: 'Dry', limit: 'No temp' },
  { value: 'live-shellfish', label: 'Live Shellfish', limit: '≤10°C' },
];

export const RECEIVING_UNITS = ['packs','boxes','kg','g','L','ml','each','cases','trays','bags'] as const;

/** One-tap corrective bundles shown automatically when anything is out of limit. */
export const RECEIVING_CORRECTIVE_ACTIONS = [
  'Rejected / returned to supplier',
  'Discarded',
  'Rapid-chilled and rechecked',
  'Quarantined — manager notified',
  'Supplier notified',
] as const;

export interface ReceivingItem {
  id: string;
  name: string;
  storageClass: StorageClass;
  /** °C; required chilled/hot/live shellfish, optional frozen, null dry. */
  tempC: number | null;
  quantity: string;
  /** Batch / lot for traceability (optional — not every delivery is labelled). */
  batch?: string;
  unit?: string;
  /** Frozen only: is it frozen firm / solid? null = not answered. */
  frozenFirm?: boolean | null;
  /** Expected-order link: quantity ordered, and item condition on arrival. */
  expectedQuantity?: string;
  condition?: 'ok' | 'short' | 'damaged' | 'missing';
}

/**
 * Simple grouped delivery check (Frozen solid? / one named chilled probe
 * ≤5°C + use-by + packaging / dry counted). Present only when the delivery
 * was checked group-by-group; per-item exceptions stay on the items.
 */
export interface GroupedDeliveryCheck {
  /** Frozen group solid? true = Yes, false = Problem, null = unanswered. */
  frozenSolid: boolean | null;
  /** The ONE chilled item probed, named for the verifier. */
  chilledProbeItemId: string;
  chilledProbeItemName: string;
  chilledTempC: number | null;
  chilledUseByOk: boolean | null;
  chilledPackagingOk: boolean | null;
  /** Over-5°C recheck due in 2 or 4 hours; null when within limit. */
  recheckHours: 2 | 4 | null;
  dryCounted: boolean;
  /** Who completed the grouped check, and when (ISO). */
  completedBy: string;
  completedAt: string;
}

export interface ReceivingSendingRecord extends BaseRecord {
  direction: 'receiving' | 'sending';
  /** Stored supplier id when picked from the dropdown, else ''. */
  supplierId: string;
  supplierName: string;
  items: ReceivingItem[];
  /** Explicit Chomp Yes/No. null = not answered yet (invalid to save). */
  problems: boolean | null;
  problemDetail: string;
  correctiveAction: string;
  photoDataUrl: string;
  orderId?: string;
  orderReference?: string;
  groupedDelivery?: GroupedDeliveryCheck;
}

export const DIARY_TOPICS = [
  'Opening checks',
  'Closing checks',
  'Cleaning',
  'Maintenance',
  'Pest control',
  'Staff sickness / training',
  'Supplier / delivery issue',
  'Equipment fault',
  'Customer complaint',
  'Food recall',
  'Temperature problem',
  'Other',
] as const;
export type DiaryTopic = (typeof DIARY_TOPICS)[number];

export interface DiaryTopicRecord extends BaseRecord {
  topic: DiaryTopic | '';
  note: string;
  actionTaken: string;
}

export interface PestCheckRecord extends BaseRecord {
  signsOfPests: boolean | null;
  detail: string;
  correctiveAction: string;
}

export interface MaintenanceRecord extends BaseRecord {
  areaOrEquipment: string;
  issue: string;
  actionTaken: string;
  status: 'open' | 'done';
  completedBy: string;
}

export interface FoodRecallRecord extends BaseRecord {
  product: string;
  batchOrLot: string;
  supplierName: string;
  reason: string;
  quantityOnHand: string;
  actionTaken: string; // removed / quarantined / returned / destroyed …
  notified: string; // supplier / MPI / customers …
  status: 'open' | 'closed';
}

export interface HotHoldingRecord extends BaseRecord {
  food: string;
  time: string; // HH:mm
  tempC: number | null;
  correctiveAction: string;
}

export interface ReheatingRecord extends BaseRecord {
  food: string;
  method: string;
  tempC: number | null;
  correctiveAction: string;
}

export interface CoolingRecord extends BaseRecord {
  food: string;
  /** Stage 1: 60°C → 21°C within 2h. Stage 2: 21°C → 5°C within a further 4h. */
  startTempC: number | null;
  startTime: string;
  midTempC: number | null;
  midTime: string;
  endTempC: number | null;
  endTime: string;
  correctiveAction: string;
}

export interface MeatPoultryRecord extends BaseRecord {
  product: string;
  protein: 'meat' | 'poultry';
  batch: string;
  tempC: number | null;
  correctiveAction: string;
}

export type CalibrationMethod = 'ice-point' | 'boiling-point' | 'boiling-altitude';

export interface CalibrationCheckRecord extends BaseRecord {
  thermometerId: string;
  method: CalibrationMethod;
  readingC: number | null;
  /** Metres above sea level; only for boiling-altitude. */
  altitudeM: number | null;
  expectedC: number;
  accurate: boolean;
  actionTaken: string;
}

export type ChompRecord =
  | ReceivingSendingRecord
  | DiaryTopicRecord
  | PestCheckRecord
  | MaintenanceRecord
  | FoodRecallRecord
  | HotHoldingRecord
  | ReheatingRecord
  | CoolingRecord
  | MeatPoultryRecord
  | CalibrationCheckRecord;

/* ---------------- assessment rules (pure, tested) ---------------- */

/** Chilled ≤5°C, live shellfish ≤10°C, hot ≥60°C, frozen = firm, dry: no temp. */
export function assessReceivingItem(item: ReceivingItem): 'pass' | 'fail' | 'na' {
  switch (item.storageClass) {
    case 'dry': case 'ambient': return 'na';
    case 'frozen':
      if (item.frozenFirm === true) return 'pass';
      if (item.frozenFirm === false) return 'fail';
      // Legacy records recorded a frozen temperature instead of firmness.
      return item.tempC === null ? 'na' : item.tempC <= -18 ? 'pass' : 'fail';
    case 'chilled': return item.tempC === null ? 'na' : item.tempC <= 5 ? 'pass' : 'fail';
    case 'live-shellfish': return item.tempC === null ? 'na' : item.tempC <= 10 ? 'pass' : 'fail';
    case 'hot': return item.tempC === null ? 'na' : item.tempC >= 60 ? 'pass' : 'fail';
  }
}

export function receivingCategoryLabel(c: StorageClass): string {
  return RECEIVING_CATEGORIES.find((x) => x.value === c)?.label ?? 'Dry';
}

/** Human-readable out-of-limit issues, used to auto-open corrective + photo. */
export function receivingIssues(items: ReceivingItem[]): string[] {
  const named = items.filter((i) => i.name.trim());
  // A grouped frozen answer stamps every frozen item; report it once.
  const notFirm = named.filter((i) => i.storageClass === 'frozen' && i.condition !== 'missing'
    && assessReceivingItem(i) === 'fail');
  const frozenIssue = notFirm.length > 1
    ? [`Frozen not solid: ${notFirm.map((i) => i.name.trim()).join(', ')}`]
    : [];
  return [...frozenIssue, ...named.flatMap((i) => {
    const name = i.name.trim();
    const issues: string[] = [];
    if (assessReceivingItem(i) === 'fail' && i.condition !== 'missing') {
      if (i.storageClass === 'frozen') {
        if (notFirm.length === 1) issues.push(`${name}: not frozen firm`);
      } else {
        const limit = i.storageClass === 'chilled' ? 'above 5°C' : i.storageClass === 'live-shellfish' ? 'above 10°C' : 'below 60°C';
        issues.push(`${name}: ${i.tempC}°C (${limit})`);
      }
    }
    if (i.condition === 'damaged') issues.push(`${name}: damaged`);
    if (i.condition === 'missing') issues.push(`${name}: missing (expected ${i.expectedQuantity ?? i.quantity} ${i.unit ?? ''})`.trim());
    if (i.condition === 'short' || (i.expectedQuantity && Number(i.quantity || 0) < Number(i.expectedQuantity))) {
      if (i.condition !== 'missing') issues.push(`${name}: short — received ${i.quantity || 0} of ${i.expectedQuantity ?? '?'} ${i.unit ?? ''}`.trim());
    }
    return issues;
  })];
}

/** One-line grouped-check summary (audit, history, Verification Pack). */
export function groupedDeliverySummary(rec: ReceivingSendingRecord): string {
  const g = rec.groupedDelivery;
  if (!g) return '';
  const named = rec.items.filter((i) => i.name.trim());
  const count = (classes: StorageClass[]) =>
    named.filter((i) => classes.includes(i.storageClass) && i.condition !== 'missing').length;
  const bits: string[] = [];
  if (count(['frozen'])) bits.push(`Frozen (${count(['frozen'])}) solid: ${g.frozenSolid === null ? 'not answered' : g.frozenSolid ? 'yes' : 'PROBLEM'}`);
  if (count(['chilled'])) {
    bits.push(`Chilled (${count(['chilled'])}) probe ${g.chilledProbeItemName || '—'}: ${g.chilledTempC === null ? 'no temp' : `${g.chilledTempC}°C (limit ≤5°C)`}, use-by ${g.chilledUseByOk === null ? 'not answered' : g.chilledUseByOk ? 'OK' : 'NOT OK'}, packaging ${g.chilledPackagingOk === null ? 'not answered' : g.chilledPackagingOk ? 'OK' : 'NOT OK'}${g.recheckHours ? `, recheck in ${g.recheckHours} hours` : ''}`);
  }
  if (count(['dry', 'ambient'])) bits.push(`Dry (${count(['dry', 'ambient'])}) counted: ${g.dryCounted ? 'yes' : 'no'}`);
  if (g.completedBy || g.completedAt) bits.push(`done by ${g.completedBy || '—'}${g.completedAt ? ` at ${g.completedAt}` : ''}`);
  return bits.join('; ');
}

/** Temperature picker chips centred on each category limit. */
export function receivingTempChips(c: StorageClass): number[] {
  switch (c) {
    case 'chilled': return [0,1,2,3,4,5,6,7,8];
    case 'live-shellfish': return [2,4,6,8,10,12,14];
    case 'hot': return [50,55,58,60,65,70,75];
    case 'frozen': return [-22,-20,-18,-15,-12];
    default: return [];
  }
}

/** Hot holding must stay at or above 60°C. */
export const assessHotHolding = (tempC: number | null): 'pass' | 'fail' | 'na' =>
  tempC === null ? 'na' : tempC >= 60 ? 'pass' : 'fail';

/** Reheat rapidly to at least 75°C (once only). */
export const assessReheating = (tempC: number | null): 'pass' | 'fail' | 'na' =>
  tempC === null ? 'na' : tempC >= 75 ? 'pass' : 'fail';

/** Weekly meat/poultry batch check: core temp at least 75°C. */
export const assessMeatPoultry = assessReheating;

/**
 * Boiling point falls ~1°C per 285 m of altitude, so a thermometer that
 * reads 97°C in boiling water at 855 m is accurate, not faulty.
 */
export function boilingPointAtAltitude(altitudeM: number): number {
  return Math.round((100 - altitudeM / 285) * 10) / 10;
}

export function calibrationExpectedC(method: CalibrationMethod, altitudeM: number | null): number {
  if (method === 'ice-point') return 0;
  if (method === 'boiling-altitude') return boilingPointAtAltitude(altitudeM ?? 0);
  return 100;
}

/** Within ±1°C of expected (matches the existing Calibration module). */
export function assessCalibration(
  method: CalibrationMethod,
  readingC: number | null,
  altitudeM: number | null,
): { expectedC: number; accurate: boolean } {
  const expectedC = calibrationExpectedC(method, altitudeM);
  return { expectedC, accurate: readingC !== null && Math.abs(readingC - expectedC) <= 1 };
}

function minutesBetween(from: string, to: string): number | null {
  const parse = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = parse(from);
  const b = parse(to);
  if (a === null || b === null) return null;
  // Cooling can run past midnight.
  return b >= a ? b - a : b + 24 * 60 - a;
}

export interface CoolingAssessment {
  stage1Minutes: number | null;
  stage2Minutes: number | null;
  /** 60→21°C in ≤2h and 21→5°C in ≤4h more, with temps actually reached. */
  pass: boolean;
  problems: string[];
}

export function assessCooling(r: Pick<CoolingRecord, 'startTempC' | 'startTime' | 'midTempC' | 'midTime' | 'endTempC' | 'endTime'>): CoolingAssessment {
  const stage1Minutes = minutesBetween(r.startTime, r.midTime);
  const stage2Minutes = minutesBetween(r.midTime, r.endTime);
  const problems: string[] = [];
  if (r.midTempC === null || r.midTempC > 21) problems.push('Stage 1 did not reach 21°C');
  if (stage1Minutes === null || stage1Minutes > 120) problems.push('Stage 1 took over 2 hours (or times missing)');
  if (r.endTempC === null || r.endTempC > 5) problems.push('Stage 2 did not reach 5°C');
  if (stage2Minutes === null || stage2Minutes > 240) problems.push('Stage 2 took over 4 hours (or times missing)');
  return { stage1Minutes, stage2Minutes, pass: problems.length === 0, problems };
}

/* ---------------- validation (pure, tested) ---------------- */

const blank = (s: string) => !s.trim();

export function validateRecord(kind: ChompKind, r: ChompRecord): string[] {
  const errors: string[] = [];
  if (blank(r.date)) errors.push('Date is required');
  switch (kind) {
    case 'receivingSending': {
      const rec = r as ReceivingSendingRecord;
      if (blank(rec.supplierName)) errors.push('Supplier is required');
      const named = rec.items.filter((i) => !blank(i.name));
      if (!named.length) errors.push('Add at least one item');
      const grouped = rec.groupedDelivery;
      for (const item of named) {
        const label = receivingCategoryLabel(item.storageClass);
        // Grouped flow answers temperature/firmness once per group (below),
        // so per-item temp/firm is not required — the probe item carries it.
        if (!grouped && item.condition !== 'missing' && ['chilled','hot','live-shellfish'].includes(item.storageClass) && item.tempC === null) {
          errors.push(`Temperature required for ${label} item "${item.name.trim()}"`);
        }
        if (!grouped && item.condition !== 'missing' && item.storageClass === 'frozen' && item.frozenFirm == null && item.tempC === null) {
          errors.push(`Answer Frozen firm? Yes or No for "${item.name.trim()}"`);
        }
        if (item.condition === 'missing') { if (blank(item.quantity)) item.quantity = '0'; }
        else if (blank(item.quantity)) errors.push(`Quantity received required for "${item.name.trim()}"`);
      }
      const issues = receivingIssues(named);
      if (grouped) {
        const presentIn = (classes: StorageClass[]) =>
          named.filter((i) => classes.includes(i.storageClass) && i.condition !== 'missing');
        if (presentIn(['frozen']).length && grouped.frozenSolid === null) {
          errors.push('Answer Frozen solid? Yes or Problem');
        }
        if (grouped.frozenSolid === false && !issues.some((i) => /frozen/i.test(i))) {
          issues.push('Frozen not solid');
        }
        const chilled = presentIn(['chilled']);
        if (chilled.length) {
          const probe = chilled.find((i) => i.id === grouped.chilledProbeItemId);
          if (!probe) errors.push('Choose the one chilled item you probed');
          if (grouped.chilledTempC === null) {
            errors.push(`Probe temperature required for chilled item "${grouped.chilledProbeItemName || probe?.name.trim() || ''}" (limit ≤5°C)`);
          } else if (grouped.chilledTempC > 5) {
            const label = `${grouped.chilledProbeItemName || probe?.name.trim() || 'Chilled probe'}: ${grouped.chilledTempC}°C (above 5°C)`;
            if (!issues.some((i) => i.includes('above 5°C'))) issues.push(label);
            if (grouped.recheckHours !== 2 && grouped.recheckHours !== 4) {
              errors.push('Chilled over 5°C — choose a recheck in 2 or 4 hours');
            }
          }
          if (grouped.chilledUseByOk === null) errors.push('Answer Chilled use-by OK? Yes or No');
          if (grouped.chilledUseByOk === false) issues.push('Chilled use-by not OK');
          if (grouped.chilledPackagingOk === null) errors.push('Answer Chilled packaging OK? Yes or No');
          if (grouped.chilledPackagingOk === false) issues.push('Chilled packaging not OK');
        }
        if (presentIn(['dry', 'ambient']).length && !grouped.dryCounted) {
          errors.push('Confirm the dry items were counted');
        }
        if (blank(grouped.completedBy) || blank(grouped.completedAt)) {
          errors.push('Grouped check needs who completed it and when');
        }
      }
      if (rec.problems === null) errors.push('Answer Anything wrong? Yes or No');
      if (issues.length && rec.problems !== true) {
        errors.push(`Anything wrong must be Yes — ${issues.join('; ')}`);
      }
      if (rec.problems || issues.length) {
        if (blank(rec.problemDetail) && !issues.length) errors.push('Describe what was wrong');
        if (blank(rec.correctiveAction)) errors.push('Corrective action is required when anything is wrong / out of limit');
        if (blank(rec.photoDataUrl)) errors.push('Photo evidence is required when anything is wrong / out of limit');
      }
      break;
    }
    case 'diaryTopics': {
      const rec = r as DiaryTopicRecord;
      if (!rec.topic) errors.push('Choose a diary topic');
      if (blank(rec.note)) errors.push('Note is required');
      break;
    }
    case 'pestChecks': {
      const rec = r as PestCheckRecord;
      if (rec.signsOfPests === null) errors.push('Answer Signs of pests: Yes or No');
      if (rec.signsOfPests) {
        if (blank(rec.detail)) errors.push('Describe the pest signs');
        if (blank(rec.correctiveAction)) errors.push('Corrective action is required');
      }
      break;
    }
    case 'maintenance': {
      const rec = r as MaintenanceRecord;
      if (blank(rec.areaOrEquipment)) errors.push('Area / equipment is required');
      if (blank(rec.issue)) errors.push('Issue / task is required');
      if (rec.status === 'done' && blank(rec.actionTaken)) errors.push('Action taken is required to mark done');
      break;
    }
    case 'foodRecalls': {
      const rec = r as FoodRecallRecord;
      if (blank(rec.product)) errors.push('Product is required');
      if (blank(rec.reason)) errors.push('Recall reason is required');
      if (blank(rec.actionTaken)) errors.push('Action taken is required');
      break;
    }
    case 'hotHolding': {
      const rec = r as HotHoldingRecord;
      if (blank(rec.food)) errors.push('Food is required');
      if (rec.tempC === null) errors.push('Temperature is required');
      if (assessHotHolding(rec.tempC) === 'fail' && blank(rec.correctiveAction)) {
        errors.push('Corrective action is required below 60°C');
      }
      break;
    }
    case 'reheating': {
      const rec = r as ReheatingRecord;
      if (blank(rec.food)) errors.push('Food is required');
      if (rec.tempC === null) errors.push('Temperature is required');
      if (assessReheating(rec.tempC) === 'fail' && blank(rec.correctiveAction)) {
        errors.push('Corrective action is required below 75°C');
      }
      break;
    }
    case 'cooling': {
      const rec = r as CoolingRecord;
      if (blank(rec.food)) errors.push('Food is required');
      if (rec.startTempC === null || rec.midTempC === null || rec.endTempC === null) {
        errors.push('All three stage temperatures are required');
      }
      if (!rec.startTime || !rec.midTime || !rec.endTime) errors.push('All three stage times are required');
      if (!assessCooling(rec).pass && blank(rec.correctiveAction)) {
        errors.push('Corrective action is required when cooling misses a stage');
      }
      break;
    }
    case 'meatPoultry': {
      const rec = r as MeatPoultryRecord;
      if (blank(rec.product)) errors.push('Product is required');
      if (rec.tempC === null) errors.push('Temperature is required');
      if (assessMeatPoultry(rec.tempC) === 'fail' && blank(rec.correctiveAction)) {
        errors.push('Corrective action is required below 75°C');
      }
      break;
    }
    case 'calibration': {
      const rec = r as CalibrationCheckRecord;
      if (blank(rec.thermometerId)) errors.push('Thermometer ID is required');
      if (rec.readingC === null) errors.push('Reading is required');
      if (rec.method === 'boiling-altitude' && (rec.altitudeM === null || rec.altitudeM < 0)) {
        errors.push('Altitude (m) is required for the altitude method');
      }
      if (rec.readingC !== null && !assessCalibration(rec.method, rec.readingC, rec.altitudeM).accurate && blank(rec.actionTaken)) {
        errors.push('Action taken is required when the thermometer is inaccurate');
      }
      break;
    }
  }
  return errors;
}

/** One-line summary for lists + audit detail. */
export function summariseRecord(kind: ChompKind, r: ChompRecord): string {
  switch (kind) {
    case 'receivingSending': {
      const rec = r as ReceivingSendingRecord;
      const items = rec.items.filter((i) => i.name.trim()).map((i) => {
        const bits = [receivingCategoryLabel(i.storageClass)];
        if (i.expectedQuantity?.trim()) bits.push(`expected ${i.expectedQuantity.trim()}${i.unit ? ` ${i.unit}` : ''}, received ${i.quantity?.trim() || 0}`);
        else if (i.quantity?.trim()) bits.push(`${i.quantity.trim()}${i.unit ? ` ${i.unit}` : ''}`);
        if (i.condition && i.condition !== 'ok') bits.push(i.condition.toUpperCase());
        if (i.batch?.trim()) bits.push(`batch ${i.batch.trim()}`);
        if (i.storageClass === 'frozen' && i.frozenFirm != null) bits.push(i.frozenFirm ? 'frozen firm' : 'NOT frozen firm');
        if (i.tempC !== null && i.tempC !== undefined) bits.push(`${i.tempC}°C`);
        const verdict = assessReceivingItem(i);
        if (verdict === 'fail') bits.push('OUT OF LIMIT');
        return `${i.name.trim()} (${bits.join(', ')})`;
      }).join(', ');
      const groupedSummary = groupedDeliverySummary(rec);
      return `${rec.direction === 'receiving' ? 'Received from' : 'Sent to'} ${rec.supplierName}${rec.orderReference ? ` (order ${rec.orderReference})` : rec.orderId ? ' (expected order)' : ''}: ${items}${groupedSummary ? ` — grouped check: ${groupedSummary}` : ''}${rec.problems ? ` — anything wrong: ${rec.problemDetail || receivingIssues(rec.items).join('; ') || 'yes'}; corrective: ${rec.correctiveAction}` : ' — nothing wrong'}`;
    }
    case 'diaryTopics': { const rec = r as DiaryTopicRecord; return `${rec.topic}: ${rec.note}`; }
    case 'pestChecks': { const rec = r as PestCheckRecord; return rec.signsOfPests ? `Pest signs: ${rec.detail}` : 'No signs of pests'; }
    case 'maintenance': { const rec = r as MaintenanceRecord; return `${rec.areaOrEquipment}: ${rec.issue} (${rec.status})`; }
    case 'foodRecalls': { const rec = r as FoodRecallRecord; return `Recall ${rec.product}${rec.batchOrLot ? ` batch ${rec.batchOrLot}` : ''}: ${rec.reason} (${rec.status})`; }
    case 'hotHolding': { const rec = r as HotHoldingRecord; return `Hot holding ${rec.food}: ${rec.tempC}°C`; }
    case 'reheating': { const rec = r as ReheatingRecord; return `Reheated ${rec.food}: ${rec.tempC}°C`; }
    case 'cooling': { const rec = r as CoolingRecord; return `Cooling ${rec.food}: ${rec.startTempC}°C → ${rec.midTempC}°C → ${rec.endTempC}°C (${assessCooling(rec).pass ? 'pass' : 'missed stage'})`; }
    case 'meatPoultry': { const rec = r as MeatPoultryRecord; return `Weekly ${rec.protein} batch ${rec.product}: ${rec.tempC}°C`; }
    case 'calibration': { const rec = r as CalibrationCheckRecord; return `Calibration ${rec.thermometerId} (${rec.method}): read ${rec.readingC}°C, expected ${rec.expectedC}°C — ${rec.accurate ? 'accurate' : 'inaccurate'}`; }
  }
}

/* ---------------- storage + audit ---------------- */

export function listChompRecords<T extends ChompRecord>(kind: ChompKind): T[] {
  const all = load<T[]>(CHOMP_KEYS[kind], []);
  return Array.isArray(all) ? all.filter((r) => r && typeof r === 'object' && typeof r.id === 'string') : [];
}

/**
 * Validate, persist (newest first) and audit one record. Returns the
 * validation errors instead of saving when invalid; `saved:false` with no
 * errors means the storage write failed (banner raised by storage.ts).
 */
export function addChompRecord(
  kind: ChompKind,
  record: ChompRecord,
  signOff: SignOff,
): { errors: string[]; saved: boolean } {
  const errors = validateRecord(kind, record);
  if (errors.length) return { errors, saved: false };
  const stamped: ChompRecord = {
    ...record,
    recorder: signOff.staffName || record.recorder,
    signed: signOff.signed,
  };
  const saved = save(CHOMP_KEYS[kind], [stamped, ...listChompRecords(kind)]);
  if (saved) {
    appendAudit(signOff, 'chomp-records', stamped.id, 'create',
      `${CHOMP_KIND_LABELS[kind]} ${stamped.date}: ${summariseRecord(kind, stamped)}`);
  }
  return { errors: [], saved };
}

/**
 * Edit one record in place (E1): id, createdAt, list position and any
 * fields the form does not carry (order link, grouped check, legacy
 * extras) are preserved; the editor's sign-off replaces the signature
 * (an altered record never keeps the original signer's stamp) and the
 * audit detail carries before → after summaries.
 */
export function updateChompRecord(
  kind: ChompKind,
  record: ChompRecord,
  signOff: SignOff,
): { errors: string[]; saved: boolean } {
  const errors = validateRecord(kind, record);
  if (errors.length) return { errors, saved: false };
  const existing = listChompRecords(kind);
  const original = existing.find((r) => r.id === record.id);
  if (!original) return { errors: ['That record no longer exists.'], saved: false };
  const stamped = {
    ...original,
    ...record,
    id: original.id,
    createdAt: original.createdAt,
    // The edit form does not carry the order link / grouped check: an
    // empty value from the form must not erase the original link.
    ...('orderId' in original && 'orderId' in record && !record.orderId
      ? { orderId: original.orderId, orderReference: original.orderReference }
      : {}),
    ...('groupedDelivery' in original && !('groupedDelivery' in record && record.groupedDelivery)
      ? { groupedDelivery: original.groupedDelivery }
      : {}),
    recorder: signOff.staffName || record.recorder,
    signed: signOff.signed,
    editedAt: new Date().toISOString(),
    editedBy: signOff.staffName || record.recorder,
  } as ChompRecord;
  const saved = save(
    CHOMP_KEYS[kind],
    existing.map((r) => (r.id === record.id ? stamped : r)),
  );
  if (saved) {
    appendAudit(signOff, 'chomp-records', stamped.id, 'edit',
      `${CHOMP_KIND_LABELS[kind]} edited: ${summariseRecord(kind, original)} → ${summariseRecord(kind, stamped)}`);
  }
  return { errors: [], saved };
}

export function deleteChompRecord(kind: ChompKind, id: string, signOff: SignOff): boolean {
  const existing = listChompRecords(kind);
  const removed = existing.find((r) => r.id === id);
  if (!removed) return false;
  const saved = save(CHOMP_KEYS[kind], existing.filter((r) => r.id !== id));
  if (saved) {
    appendAudit(signOff, 'chomp-records', id, 'delete',
      `${CHOMP_KIND_LABELS[kind]} deleted: ${summariseRecord(kind, removed)}`);
  }
  return saved;
}

export function newRecordId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `chomp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
