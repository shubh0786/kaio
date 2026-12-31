import { format, parseISO, isValid } from 'date-fns';
import { load, loadStr } from './storage';
import { isDemoVenueActive } from './demoMode';
import { STORAGE_KEYS } from './storageKeys';
import { loadPdfTools, lastAutoTableY, addDetailTable, type PdfDoc } from './exportPdf';
import { filterAuditTrail, listAuditTrail, auditModuleLabel, verifyAuditTrail, type AuditChainVerification, type AuditEntry } from './auditTrail';
import { closedDatesBetween, isClosedDay, loadClosedRanges, type ClosedRange } from './closedDays';
import { isOpeningDay, loadSetupConfig } from './setupConfig';
import { listCorrectiveActions } from './correctiveActions';
import { loadCertificates, CATEGORY_LABELS, expiryInfo } from './expiry';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { describeTempAmendment } from '../temp-log/tempSecurity';
import { assessReceivingItem, groupedDeliverySummary, listChompRecords, receivingCategoryLabel, receivingIssues, type ReceivingSendingRecord } from './chompRecords';
import {
  cookingQualifyingCount, coolingQualifyingCount,
  diaryComplete, isCookingProven, isCoolingProven, reviewsOverdueCount,
  weeklyCookingCheckStatus, weeklyCoolingCheckStatus,
  type CookingAttemptLike, type CoolingAttemptLike,
} from './recordsStatus';
import {
  allergenStateCounts, allergenStateLabel, calibrationPairOk, parseNumber,
} from './mpiRules';

export interface PackSection {
  id: string;
  label: string;
  count: number;
  detail?: string;
}

/** One full-detail record table for the PDF (rows already capped). */
export interface PackDetailTable {
  id: string;
  title: string;
  head: string[];
  rows: string[][];
  /** Records in range before the row cap — > rows.length means truncated. */
  total: number;
}

export interface VerificationPackOptions {
  /** Deliberately include names/symptoms/contacts. Default: minimized. */
  includeSensitiveDetails?: boolean;
}

export interface VerificationPack {
  business: string;
  /** True when generated from demo data; PDF is labelled SAMPLE. */
  isDemo?: boolean;
  includeSensitiveDetails?: boolean;
  /** Exact personal-data fields present/absent, shown before export. */
  personalDataNotice?: string;
  from: string;
  to: string;
  sections: PackSection[];
  /** Per-section record detail, in display order; empty sections omitted. */
  details: PackDetailTable[];
  /** Uncapped (M12): every missing day, formatted for display. */
  missingDays: string[];
  closedDays: string[];
  /** Closed ranges overlapping the period, with declared-at (M13). */
  closedRanges?: ClosedRange[];
  auditEntries: AuditEntry[];
  /**
   * Audit hash-chain verification at pack generation (whole trail, not
   * just this period). The head hash printed in the PDF is the external
   * anchor: a later rewrite of the on-device chain cannot match it.
   */
  auditChain?: AuditChainVerification;
  correctiveActions: number;
  reviewsOverdue: number;
  totalRecords: number;
}

/**
 * Per-section row caps for the PDF detail tables. Sized so a normal
 * 4-week verification period fits in full; longer ranges show the most
 * recent rows with a truncation note (see addDetailTable).
 */
export const PACK_ROW_CAPS = {
  temps: 500,
  diary: 200,
  cleaning: 300,
  maintenance: 200,
  corrective: 200,
  certificates: 100,
  suppliers: 100,
  deliveries: 300,
  training: 200,
  complaints: 100,
  sickness: 100,
  incidents: 100,
  calibration: 200,
  reviews: 60,
  allergens: 200,
  cooking: 100,
  cooling: 100,
  closed: 200,
  audit: 200,
} as const;

/** Local calendar date (yyyy-MM-dd) for a date or datetime string. */
function datePart(dateStr: string | undefined): string {
  if (typeof dateStr !== 'string' || !dateStr) return '';
  if (dateStr.length <= 10) return dateStr;
  const d = parseISO(dateStr);
  return isValid(d) ? format(d, 'yyyy-MM-dd') : dateStr.slice(0, 10);
}

function inRange(dateStr: string | undefined, from: string, to: string): boolean {
  const d = datePart(dateStr);
  return d !== '' && d >= from && d <= to;
}

function fmtDate(dateStr: string | undefined): string {
  const d = parseISO(datePart(dateStr));
  return isValid(d) ? format(d, 'd MMM yyyy') : dateStr || '—';
}

function fmtDateTime(dateStr: string | undefined): string {
  if (!dateStr) return '—';
  const d = parseISO(dateStr);
  if (!isValid(d)) return dateStr;
  return dateStr.length > 10 ? format(d, 'd MMM yyyy HH:mm') : format(d, 'd MMM yyyy');
}

/** Keep one runaway note from producing a page-long table cell. */
function clip(text: string | undefined, max = 400): string {
  const t = (typeof text === 'string' ? text : '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const yesNo = (v: boolean | undefined): string => (v ? 'Yes' : 'No');

/**
 * Build a capped detail table from chronologically-sorted rows, keeping the
 * most recent `cap` rows. Returns null when there is nothing to show, so
 * empty sections stay out of the PDF (the summary still reports their 0).
 */
function detailTable(
  id: keyof typeof PACK_ROW_CAPS,
  title: string,
  head: string[],
  rows: string[][],
): PackDetailTable | null {
  if (rows.length === 0) return null;
  const cap = PACK_ROW_CAPS[id];
  return { id, title, head, rows: rows.slice(-cap), total: rows.length };
}

const byDate = <T,>(get: (item: T) => string | undefined) =>
  (a: T, b: T) => datePart(get(a)).localeCompare(datePart(get(b)));

// Local record shapes (mirrors of the component-level interfaces).
interface CleaningEntry { date: string; task: string; cleanedBy: string }
interface MaintenanceEntry { date: string; task: string; completedBy: string }
interface DiaryEntry {
  openingChecks?: boolean[];
  closingChecks?: boolean[];
  notes?: string;
  weeklyCleaningDone?: boolean;
  weeklyMaintenanceDone?: boolean;
  pestActivity?: boolean;
  pestNotes?: string;
  recorder?: string;
}
interface TrainingRecord {
  staffName: string; topic: string; date: string; competent: boolean;
  employeeSigned?: string; supervisorSigned?: string;
  traineeSignature?: string; trainerSignature?: string;
}
interface Supplier {
  id: string; name: string; contactPerson?: string; phone?: string; email?: string;
  productsSupplied?: string; approved?: boolean;
  registrationNumber?: string; registrationType?: string; registrationVerified?: boolean;
}
interface DeliveryRecord {
  id?: string;
  date: string; supplierId: string; itemsReceived?: string;
  tempRequired?: boolean; temperature?: string; tempOk?: boolean;
  conditionOk?: boolean; packagingIntact?: boolean; useByDateOk?: boolean;
  accepted?: boolean; correctiveAction?: string; recordedBy?: string;
}
interface Complaint {
  customerName?: string; purchaseDate?: string; affectedFood?: string;
  batchLot?: string; cause?: string;
  complaint?: string; actionTaken?: string; prevention?: string;
  recordedBy?: string; createdAt?: string; date?: string;
}
interface Incident {
  date: string; whatWentWrong?: string; fixAction?: string;
  preventionAction?: string; foodSafety?: string; recordedBy?: string;
}
interface CalibrationRecord {
  date: string; thermometerId?: string; icePointReading?: string;
  boilingPointReading?: string; isAccurate?: boolean;
  actionTaken?: string; recorder?: string;
}
interface Review {
  periodStart?: string; periodEnd?: string; date?: string;
  answers?: Record<string, boolean>; details?: Record<string, string>;
  councilApproval?: boolean; councilNotes?: string; signedBy?: string;
}
interface MenuItem { name: string; category?: string; allergens?: string[]; mayContain?: string[]; allergensAssessed?: boolean; notes?: string }
interface CookingMethodRow { id?: string; dishName?: string; method?: string; attempts?: (CookingAttemptLike & { date?: string })[]; provenDate?: string }
interface CoolingMethodRow { id?: string; dishName?: string; method?: string; attempts?: (CoolingAttemptLike & { date?: string })[]; provenDate?: string }
interface WeeklyCookingRow extends CookingAttemptLike { dishId?: string; date?: string }
interface WeeklyCoolingRow extends CoolingAttemptLike { dishId?: string; date?: string }

/** Load a record list, dropping non-object rows (M15 shape guard). */
function rows<T>(key: string): T[] {
  const value = load<unknown>(key, []);
  if (!Array.isArray(value)) return [];
  return value.filter(
    (r): r is T => Boolean(r) && typeof r === 'object' && !Array.isArray(r),
  );
}

export interface MissingDaysInput {
  from: string;
  to: string;
  /** yyyy-MM-dd; future days are never missing. */
  today: string;
  closedRanges: ClosedRange[];
  /** Equipment units expected to have a temperature each open day. */
  unitIds: string[];
  tempRecords: { unitId?: unknown; date?: unknown; temperature?: unknown }[];
  diary: Record<string, DiaryEntry | undefined>;
  /** Whether a daily diary entry is expected (setup-generated or legacy). */
  diaryExpected: boolean;
  /** Non-trading weekdays from setup; default: every day trades. */
  isOpenDay?: (date: string) => boolean;
}

/**
 * M12 expected-checks missing logic (re-audit 2026-12-27). A day counts
 * as missing when an EXPECTED check is incomplete — not merely when no
 * record exists. Previously any single (even blank) temperature record or
 * diary key cleared the whole day, and the count was capped at 60.
 * Expected: a non-blank temperature for every configured unit, and a
 * diary entry with ALL opening and closing checks done (K05).
 * Closed and non-trading days are excluded; the result is uncapped.
 */
export function computeMissingDays(input: MissingDaysInput): string[] {
  const { from, to, today, closedRanges, unitIds, tempRecords, diary, diaryExpected } = input;
  const isOpenDay = input.isOpenDay ?? (() => true);
  const tempsExpected = unitIds.length > 0;
  if (!tempsExpected && !diaryExpected) return [];

  const recordedUnitsByDay = new Map<string, Set<string>>();
  for (const r of tempRecords) {
    if (!r || typeof r !== 'object') continue;
    const day = datePart(typeof r.date === 'string' ? r.date : undefined);
    const temp = typeof r.temperature === 'string' || typeof r.temperature === 'number'
      ? String(r.temperature).trim()
      : '';
    if (!day || !temp || typeof r.unitId !== 'string') continue;
    const set = recordedUnitsByDay.get(day) ?? new Set<string>();
    set.add(r.unitId);
    recordedUnitsByDay.set(day, set);
  }

  const missing: string[] = [];
  let cur = parseISO(from);
  const end = parseISO(to);
  if (!isValid(cur) || !isValid(end)) return [];
  while (cur <= end) {
    const day = format(cur, 'yyyy-MM-dd');
    if (day <= today && isOpenDay(day) && !isClosedDay(day, closedRanges)) {
      const tempsDone = !tempsExpected ||
        unitIds.every((id) => recordedUnitsByDay.get(day)?.has(id));
      const diaryDone = !diaryExpected || diaryComplete(diary[day]);
      if (!tempsDone || !diaryDone) missing.push(day);
    }
    cur = new Date(cur.getTime() + 86400000);
    if (missing.length > 3660) break; // safety, mirrors datesBetween
  }
  return missing;
}

export function gatherPack(from: string, to: string, options: VerificationPackOptions = {}): VerificationPack {
  const includeSensitiveDetails = options.includeSensitiveDetails === true;
  // Venue title is stored as a plain string (saveStr), not JSON.
  const rawTitle = loadStr(STORAGE_KEYS.venueTitle).trim();
  const business = (rawTitle.startsWith('"') ? load<string>(STORAGE_KEYS.venueTitle, rawTitle) : rawTitle) || 'Kaio venue';

  const tempRecords = rows<TemperatureRecord>(STORAGE_KEYS.tempRecords);
  // History order within a day: original first, amendments/rechecks
  // after (enteredAt when both carry one; stored order otherwise).
  const tempIn = tempRecords.filter((r) => inRange(r.date, from, to)).sort((a, b) => {
    const byDay = datePart(a.date).localeCompare(datePart(b.date));
    if (byDay) return byDay;
    return a.enteredAt && b.enteredAt ? a.enteredAt.localeCompare(b.enteredAt) : 0;
  });
  const tempAmendments = tempIn.filter((r) => r.amendment).length;
  const units = rows<Unit>(STORAGE_KEYS.tempUnits).filter((u) => typeof u.id === 'string');
  const unitById = new Map(units.map((u) => [u.id, u]));

  const cleaning = rows<CleaningEntry>(STORAGE_KEYS.cleaningLog);
  const cleaningIn = cleaning.filter((c) => inRange(c.date, from, to)).sort(byDate((c) => c.date));
  const maintenance = rows<MaintenanceEntry>(STORAGE_KEYS.maintenanceLog);
  const maintenanceIn = maintenance.filter((m) => inRange(m.date, from, to)).sort(byDate((m) => m.date));

  const diaryRaw = load<unknown>(STORAGE_KEYS.diaryChecks, {});
  const diary: Record<string, DiaryEntry> =
    diaryRaw && typeof diaryRaw === 'object' && !Array.isArray(diaryRaw)
      ? (diaryRaw as Record<string, DiaryEntry>)
      : {};
  const diaryDays = Object.keys(diary).filter((d) => inRange(d, from, to)).sort();

  const training = rows<TrainingRecord>(STORAGE_KEYS.trainingRecords);
  const trainingIn = training.filter((t) => inRange(t.date, from, to)).sort(byDate((t) => t.date));

  const sickness = rows<{ name?: string; symptoms?: string; date?: string; actionTaken?: string; returnDate?: string }>(STORAGE_KEYS.sicknessLog);
  const sicknessIn = sickness.filter((r) => inRange(r.date, from, to)).sort(byDate((r) => r.date));

  const deliveries = rows<DeliveryRecord>(STORAGE_KEYS.deliveries);
  const deliveriesIn = deliveries.filter((d) => inRange(d.date, from, to)).sort(byDate((d) => d.date));
  const receiving = listChompRecords<ReceivingSendingRecord>('receivingSending')
    .filter((r) => inRange(r.date, from, to)).sort(byDate((r) => r.date));
  const suppliers = rows<Supplier>(STORAGE_KEYS.suppliers);
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));

  const menuItems = rows<MenuItem>(STORAGE_KEYS.menuItems);
  const cookingMethods = rows<CookingMethodRow>(STORAGE_KEYS.cookingMethods);
  const weeklyCooking = rows<WeeklyCookingRow>(STORAGE_KEYS.weeklyCookingChecks)
    .filter((c) => inRange(c.date, from, to));
  const coolingMethods = rows<CoolingMethodRow>(STORAGE_KEYS.coolingMethods);
  const weeklyCooling = rows<WeeklyCoolingRow>(STORAGE_KEYS.weeklyCoolingChecks)
    .filter((c) => inRange(c.date, from, to));
  const diaryCompleteDays = diaryDays.filter((d) => diaryComplete(diary[d])).length;
  // K02 four states (mpiRules); counts sum to menuItems.length so the
  // section count, detail breakdown and detail-table total reconcile.
  const allergenCounts = allergenStateCounts(menuItems);
  const allergensNotAssessed = allergenCounts['not-assessed'];

  const incidents = rows<Incident>(STORAGE_KEYS.incidents);
  const incidentsIn = incidents.filter((i) => inRange(i.date, from, to)).sort(byDate((i) => i.date));

  const complaints = rows<Complaint>(STORAGE_KEYS.complaints);
  const complaintsIn = complaints
    .filter((c) => inRange(c.createdAt || c.date, from, to))
    .sort(byDate((c) => c.createdAt || c.date));

  const calibrations = rows<CalibrationRecord>(STORAGE_KEYS.calibrations);
  const calIn = calibrations.filter((c) => inRange(c.date, from, to)).sort(byDate((c) => c.date));

  const reviews = rows<Review>(STORAGE_KEYS.reviews);
  const reviewsIn = reviews
    .filter((r) => inRange(r.periodEnd || r.date, from, to))
    .sort(byDate((r) => r.periodEnd || r.date));
  // Overdue is a property of the NEWEST review only (0/1) — old reviews
  // in history are not each "overdue", and stored order may be unsorted.
  const reviewsOverdue = reviewsOverdueCount(reviews, format(new Date(), 'yyyy-MM-dd'));

  const certificates = loadCertificates()
    .filter((c) => typeof c?.name === 'string' && typeof c?.expiryDate === 'string')
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  // --- Corrective actions: dedicated records plus actions embedded in
  // other records. A temperature/delivery record's embedded text is a
  // copy of the dedicated record (same refId; deliveries also carry
  // sourceKey `delivery:<id>`), so skip it when that record exists —
  // counting both double-counts one action.
  const dedicated = listCorrectiveActions().filter((a) => inRange(a.date, from, to));
  const dedicatedRefs = new Set<string>();
  for (const a of dedicated) {
    dedicatedRefs.add(a.refId);
    if (a.sourceKey?.startsWith('delivery:')) dedicatedRefs.add(a.sourceKey.slice('delivery:'.length));
  }
  interface CorrectiveRow { date: string; cells: string[] }
  const correctiveRows: CorrectiveRow[] = dedicated.map((a) => ({
    date: a.date,
    cells: [
      fmtDate(a.date),
      auditModuleLabel(a.module),
      clip(a.whatHappened),
      clip(a.actionTaken),
      a.foodAtRisk ? (a.foodDiscarded ? 'Yes — discarded' : 'At risk, not discarded') : 'No',
      yesNo(a.followUpNeeded),
      `${a.handledBy || '—'}${a.signed ? ' (PIN)' : ''}`,
    ],
  }));
  const embedded = (
    date: string, source: string, what: string, action: string | undefined, who: string,
  ) => {
    if (!action?.trim()) return;
    correctiveRows.push({
      date,
      cells: [fmtDate(date), source, clip(what), clip(action), '—', '—', who || '—'],
    });
  };
  for (const r of tempIn) {
    if (dedicatedRefs.has(`${r.unitId}-${r.date}`)) continue;
    embedded(r.date, 'Temperatures', `${unitById.get(r.unitId)?.name || r.unitId} at ${r.temperature || '—'}°C`, r.correctiveAction, r.recorder || '');
  }
  for (const d of deliveriesIn) {
    if (d.id && dedicatedRefs.has(d.id)) continue;
    embedded(d.date, 'Deliveries', d.itemsReceived || 'Delivery', d.correctiveAction, d.recordedBy || '');
  }
  for (const r of receiving) {
    if (r.id && dedicatedRefs.has(r.id)) continue;
    embedded(r.date, 'Delivery receiving',
      `${r.supplierName}: ${r.problemDetail || receivingIssues(r.items).join('; ') || 'anything wrong'}`,
      r.correctiveAction, `${r.recorder || ''}${r.signed ? ' (PIN)' : ''}`);
  }
  for (const c of calIn) {
    embedded(c.date, 'Calibration', `Thermometer ${c.thermometerId || '—'}`, c.actionTaken, c.recorder || '');
  }
  for (const c of complaintsIn) {
    embedded(datePart(c.createdAt || c.date), 'Complaints', c.complaint || c.affectedFood || 'Complaint', c.actionTaken, c.recordedBy || '');
  }
  for (const i of incidentsIn) {
    embedded(i.date, 'Incidents', i.whatWentWrong || 'Incident', i.fixAction, i.recordedBy || '');
  }
  correctiveRows.sort((a, b) => a.date.localeCompare(b.date));
  const correctiveActions = correctiveRows.length;

  const auditIn = filterAuditTrail(listAuditTrail(), {}).filter((e) => inRange(e.at, from, to));
  const closedRangesAll = loadClosedRanges();
  const closedRanges = closedRangesAll.filter((r) => r.from <= to && r.to >= from);
  const closedDays = closedDatesBetween(from, to, closedRangesAll).map((d) => format(parseISO(d), 'd MMM yyyy'));

  const sections: PackSection[] = [
    { id: 'temps', label: 'Temperature logs', count: tempIn.length, detail: `${units.length} equipment units${tempAmendments ? ` · ${tempAmendments} amended/cleared (originals kept)` : ''}` },
    { id: 'cleaning', label: 'Cleaning records', count: cleaningIn.length },
    { id: 'maintenance', label: 'Maintenance records', count: maintenanceIn.length },
    { id: 'diary', label: 'Daily diary', count: diaryCompleteDays, detail: `complete days of ${diaryDays.length} recorded` },
    { id: 'staff', label: 'Staff training', count: trainingIn.length },
    { id: 'sickness', label: 'Staff sickness', count: sicknessIn.length, detail: includeSensitiveDetails ? 'names and symptoms included by choice' : 'minimized: dates/action/return only, no names or symptoms' },
    { id: 'suppliers', label: 'Suppliers & deliveries', count: deliveriesIn.length + receiving.length, detail: `${suppliers.length} suppliers` },
    { id: 'certificates', label: 'Certificates', count: certificates.length, detail: 'current, by expiry' },
    { id: 'allergens', label: 'Allergen records', count: allergenCounts.total, detail: `menu items · ${allergensNotAssessed} not assessed · ${allergenCounts['reviewed-none']} reviewed-none · ${allergenCounts.contains} contains · ${allergenCounts['may-contain']} may contain` },
    { id: 'cooking', label: 'Cooking validation', count: cookingMethods.length, detail: `${cookingMethods.filter((m) => isCookingProven(m.attempts)).length} proven methods · ${weeklyCooking.length} weekly checks in period` },
    { id: 'cooling', label: 'Cooling validation', count: coolingMethods.length, detail: `${coolingMethods.filter((m) => isCoolingProven(m.attempts)).length} proven methods · ${weeklyCooling.length} weekly checks in period` },
    { id: 'incidents', label: 'Incidents', count: incidentsIn.length },
    { id: 'complaints', label: 'Complaints', count: complaintsIn.length },
    { id: 'corrective', label: 'Corrective actions', count: correctiveActions },
    { id: 'calibration', label: 'Calibration', count: calIn.length },
    { id: 'reviews', label: '4-week reviews', count: reviewsIn.length },
    { id: 'audit', label: 'Audit trail entries', count: auditIn.length, detail: 'edits & corrective actions' },
  ];

  // --- Detail tables -------------------------------------------------------
  const today = format(new Date(), 'yyyy-MM-dd');
  const checkCount = (checks: boolean[] | undefined, fallbackTotal: number) => {
    const list = Array.isArray(checks) ? checks : [];
    return `${list.filter(Boolean).length}/${list.length || fallbackTotal}`;
  };

  const details = [
    detailTable('temps', 'Temperature logs',
      ['Date', 'Unit', 'Target', 'Recorded', 'Status', 'Recorder', 'Corrective action', 'Amendment (original kept)'],
      tempIn.map((r) => {
        const unit = unitById.get(r.unitId);
        const value = parseFloat(r.temperature);
        const status = !r.temperature || Number.isNaN(value)
          ? (r.amendment ? 'Cleared' : 'Not recorded')
          : unit
            ? (value >= unit.minTemp && value <= unit.maxTemp ? 'In range' : 'OUT OF RANGE')
            : '—';
        return [
          fmtDate(r.date),
          unit?.name || r.unitId || '—',
          unit ? `${unit.minTemp} to ${unit.maxTemp}°C` : '—',
          r.temperature ? `${r.temperature}°C` : '—',
          status,
          `${r.recorder || '—'}${r.signed ? ' (PIN)' : ''}`,
          clip(r.correctiveAction),
          // E3: original value/recorder/time + editor + reason, printed
          // even in the minimized pack (recorder names already remain).
          clip(describeTempAmendment(r)) || '—',
        ];
      })),
    detailTable('diary', 'Daily diary',
      ['Date', 'Opening', 'Closing', 'Weekly clean / maint.', 'Pest activity', 'Notes', 'Recorder'],
      diaryDays.map((d) => {
        const e = diary[d] || {};
        const notes = [e.notes, e.pestNotes ? `Pest: ${e.pestNotes}` : ''].filter(Boolean).join(' ');
        return [
          fmtDate(d),
          checkCount(e.openingChecks, 3),
          checkCount(e.closingChecks, 5),
          `${yesNo(e.weeklyCleaningDone)} / ${yesNo(e.weeklyMaintenanceDone)}`,
          yesNo(e.pestActivity),
          clip(notes),
          e.recorder || '—',
        ];
      })),
    detailTable('cleaning', 'Cleaning records',
      ['Date', 'Task', 'Cleaned by'],
      cleaningIn.map((c) => [fmtDate(c.date), clip(c.task), c.cleanedBy || '—'])),
    detailTable('maintenance', 'Maintenance records',
      ['Date', 'Task', 'Completed by'],
      maintenanceIn.map((m) => [fmtDate(m.date), clip(m.task), m.completedBy || '—'])),
    detailTable('corrective', 'Corrective actions',
      ['Date', 'Source', 'What happened', 'Action taken', 'Food at risk', 'Follow-up', 'Handled by'],
      correctiveRows.map((r) => r.cells)),
    detailTable('certificates', 'Certificates',
      ['Certificate', 'Category', 'Holder', 'Expiry', 'Status'],
      certificates.map((c) => {
        const info = expiryInfo(c, today);
        return [
          c.name,
          CATEGORY_LABELS[c.category] || c.category,
          c.holder || '—',
          fmtDate(c.expiryDate),
          info.state === 'expired' ? 'EXPIRED' : info.state === 'due-soon' ? `Due in ${info.daysLeft}d` : 'Valid',
        ];
      })),
    detailTable('suppliers', 'Suppliers',
      ['Supplier', 'Products supplied', 'Approved', 'Registration', 'Contact'],
      [...suppliers]
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map((s) => [
          s.name || '—',
          clip(s.productsSupplied),
          yesNo(s.approved),
          [s.registrationType, s.registrationNumber].filter(Boolean).join(' ') +
            (s.registrationNumber ? (s.registrationVerified ? ' (verified)' : ' (not verified)') : '') || '—',
          includeSensitiveDetails ? ([s.contactPerson, s.phone, s.email].filter(Boolean).join(' · ') || '—') : 'Withheld (minimized pack)',
        ])),
    detailTable('deliveries', 'Deliveries & receiving checks',
      ['Date', 'Supplier', 'Items (category, qty, batch, temp)', 'Anything wrong / checks', 'Corrective action', 'Recorded by'],
      [
        ...deliveriesIn.map((d) => ({
          date: d.date,
          cells: [
            fmtDate(d.date),
            supplierById.get(d.supplierId)?.name || '—',
            clip(d.itemsReceived) + (d.tempRequired && d.temperature ? ` (${d.temperature}°C)` : ''),
            [
              d.conditionOk === false && 'condition',
              d.packagingIntact === false && 'packaging',
              d.useByDateOk === false && 'use-by',
              d.tempRequired && d.tempOk === false && 'temperature',
            ].filter(Boolean).join(', ') || 'All OK',
            clip(d.correctiveAction),
            d.recordedBy || '—',
          ],
        })),
        ...receiving.map((r) => ({
          date: r.date,
          cells: [
            fmtDate(r.date),
            `${r.direction === 'sending' ? 'Sent to ' : ''}${r.supplierName || '—'}${r.orderReference ? ` (order ${r.orderReference})` : r.orderId ? ' (expected order)' : ''}`,
            clip(r.items.filter((i) => i.name?.trim()).map((i) => {
              const bits = [receivingCategoryLabel(i.storageClass)];
              if (i.expectedQuantity) bits.push(`expected ${i.expectedQuantity}${i.unit ? ` ${i.unit}` : ''}, received ${i.quantity || 0}`);
              else if (i.quantity) bits.push(`${i.quantity}${i.unit ? ` ${i.unit}` : ''}`);
              if (i.condition && i.condition !== 'ok') bits.push(i.condition.toUpperCase());
              if (i.batch) bits.push(`batch ${i.batch}`);
              if (i.storageClass === 'frozen' && i.frozenFirm != null) bits.push(i.frozenFirm ? 'frozen firm' : 'NOT frozen firm');
              if (i.tempC !== null && i.tempC !== undefined) bits.push(`${i.tempC}°C`);
              if (assessReceivingItem(i) === 'fail') bits.push('OUT OF LIMIT');
              return `${i.name} (${bits.join(', ')})`;
            }).join('; ')),
            clip(`${r.problems ? (r.problemDetail || receivingIssues(r.items).join('; ') || 'Yes') : 'No — nothing wrong'}${groupedDeliverySummary(r) ? ` · Grouped check: ${groupedDeliverySummary(r)}` : ''}`),
            clip(r.correctiveAction),
            `${r.recorder || '—'}${r.signed ? ' (PIN)' : ''}${r.photoDataUrl ? ' · photo' : ''}`,
          ],
        })),
      ].sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.cells)),
    detailTable('training', 'Staff training',
      ['Date', 'Staff member', 'Topic', 'Competent', 'Signed (trainee / trainer)'],
      trainingIn.map((t) => [
        fmtDate(t.date),
        t.staffName || '—',
        clip(t.topic),
        yesNo(t.competent),
        [t.traineeSignature || t.employeeSigned, t.trainerSignature || t.supervisorSigned].filter(Boolean).join(' / ') || '—',
      ])),
    detailTable('sickness', includeSensitiveDetails ? 'Staff sickness (sensitive details included)' : 'Staff sickness (minimized)',
      includeSensitiveDetails ? ['Date', 'Staff member', 'Symptoms', 'Action taken', 'Return to work'] : ['Date', 'Action taken', 'Return to work'],
      sicknessIn.map((r) => includeSensitiveDetails
        ? [fmtDate(r.date), r.name || '—', clip(r.symptoms), clip(r.actionTaken), r.returnDate ? fmtDate(r.returnDate) : 'Not recorded']
        : [fmtDate(r.date), clip(r.actionTaken), r.returnDate ? fmtDate(r.returnDate) : 'Not recorded'])),
    detailTable('complaints', 'Customer complaints',
      ['Date', 'Customer', 'Food', 'Batch/lot', 'Complaint', 'Suspected cause', 'Action taken', 'Prevention', 'Recorded by'],
      complaintsIn.map((c) => [
        fmtDateTime(c.purchaseDate || c.createdAt || c.date),
        includeSensitiveDetails ? (c.customerName || '—') : 'Withheld (minimized pack)',
        clip(c.affectedFood),
        clip(c.batchLot),
        clip(c.complaint),
        clip(c.cause),
        clip(c.actionTaken),
        clip(c.prevention),
        c.recordedBy || '—',
      ])),
    detailTable('incidents', 'Incidents',
      ['Date', 'What went wrong', 'Fix action', 'Prevention', 'Food safety', 'Recorded by'],
      incidentsIn.map((i) => [
        fmtDate(i.date),
        clip(i.whatWentWrong),
        clip(i.fixAction),
        clip(i.preventionAction),
        clip(i.foodSafety),
        i.recordedBy || '—',
      ])),
    detailTable('calibration', 'Thermometer calibration',
      ['Date', 'Thermometer', 'Ice point', 'Boiling point', 'Accurate', 'Action taken', 'Recorder'],
      calIn.map((c) => [
        fmtDate(c.date),
        c.thermometerId || '—',
        c.icePointReading ? `${c.icePointReading}°C` : '—',
        c.boilingPointReading ? `${c.boilingPointReading}°C` : '—',
        // Derived from the readings (ice −1..1, boiling 99..101 via
        // mpiRules) when both are recorded; stored flag is only a
        // fallback for legacy rows missing a reading.
        yesNo(
          parseNumber(c.icePointReading) !== null && parseNumber(c.boilingPointReading) !== null
            ? calibrationPairOk(c.icePointReading, c.boilingPointReading)
            : c.isAccurate,
        ),
        clip(c.actionTaken),
        c.recorder || '—',
      ])),
    detailTable('reviews', '4-week reviews',
      ['Period', 'Signed by', 'Date', 'Issues flagged', 'Details', 'Council approval'],
      reviewsIn.map((r) => [
        `${fmtDate(r.periodStart)} – ${fmtDate(r.periodEnd)}`,
        r.signedBy || '—',
        fmtDate(r.date),
        String(Object.values(r.answers || {}).filter(Boolean).length),
        clip([...Object.values(r.details || {}), r.councilNotes || ''].filter(Boolean).join(' ')),
        yesNo(r.councilApproval),
      ])),
    detailTable('allergens', 'Allergen register (menu items)',
      ['Menu item', 'Category', 'Allergens', 'Notes'],
      [...menuItems]
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map((m) => [typeof m.name === 'string' && m.name ? m.name : '—', typeof m.category === 'string' ? m.category : '—', allergenStateLabel(m), clip(m.notes)])),
    detailTable('cooking', 'Cooking validation (proven methods)',
      ['Dish', 'Method', 'Consecutive qualifying proving records', 'Status', 'Proven date', 'Weekly checks in period (pass/fail/incomplete)'],
      [...cookingMethods]
        .sort((a, b) => (a.dishName || '').localeCompare(b.dishName || ''))
        .map((m) => {
          const weekly = weeklyCooking.filter((c) => c.dishId === m.id);
          return [
            m.dishName || '—',
            clip(m.method),
            `${cookingQualifyingCount(m.attempts)}/3`,
            isCookingProven(m.attempts) ? 'Proven' : 'Not proven',
            isCookingProven(m.attempts) && m.provenDate ? fmtDate(m.provenDate) : '—',
            `${weekly.filter((c) => weeklyCookingCheckStatus(c) === 'pass').length}/${weekly.filter((c) => weeklyCookingCheckStatus(c) === 'fail').length}/${weekly.filter((c) => weeklyCookingCheckStatus(c) === 'incomplete').length}`,
          ];
        })),
    detailTable('cooling', 'Cooling validation (proven methods)',
      ['Dish', 'Method', 'Consecutive qualifying attempts', 'Status', 'Proven date', 'Weekly checks in period (pass/fail/incomplete)'],
      [...coolingMethods]
        .sort((a, b) => (a.dishName || '').localeCompare(b.dishName || ''))
        .map((m) => {
          const weekly = weeklyCooling.filter((c) => c.dishId === m.id);
          return [
          m.dishName || '—',
          clip(m.method),
          `${coolingQualifyingCount(m.attempts)}/3`,
          isCoolingProven(m.attempts) ? 'Proven' : 'Not proven',
          isCoolingProven(m.attempts) && m.provenDate ? fmtDate(m.provenDate) : '—',
          `${weekly.filter((c) => weeklyCoolingCheckStatus(c) === 'pass').length}/${weekly.filter((c) => weeklyCoolingCheckStatus(c) === 'fail').length}/${weekly.filter((c) => weeklyCoolingCheckStatus(c) === 'incomplete').length}`,
          ];
        })),
    // M13: closed periods with when each closure was declared, so a
    // retrospective declaration is visible to the verifier.
    detailTable('closed', 'Closed days (declared)',
      ['Closed period', 'Reason', 'Declared'],
      closedRanges.map((r) => [
        r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`,
        clip(r.note) || '—',
        r.declaredAt ? fmtDateTime(r.declaredAt) : 'Not recorded (declared before tracking)',
      ])),
    // Audit trail is newest-first; reverse to chronological so the shared
    // cap keeps the most recent entries, then present newest first again.
    (() => {
      const table = detailTable('audit', 'Audit trail',
        ['When', 'Seq', 'Who', 'Signed', 'Module', 'Action', 'Detail'],
        [...auditIn].reverse().map((e) => [
          fmtDateTime(e.at),
          e.seq ? `#${e.seq}` : 'legacy',
          e.who,
          e.signed ? 'PIN' : 'No',
          auditModuleLabel(e.module),
          e.action,
          includeSensitiveDetails ? clip(e.detail) : 'Detail withheld in minimized pack',
        ]));
      if (table) table.rows.reverse();
      return table;
    })(),
  ].filter((t): t is PackDetailTable => t !== null);

  // M12: uncapped missing days by expected checks (see computeMissingDays).
  const setupConfig = loadSetupConfig();
  const diaryExpected = !setupConfig ||
    setupConfig.generatedTasks.some((t) => t?.kind === 'diary');
  const missingDays = computeMissingDays({
    from,
    to,
    today,
    closedRanges: closedRangesAll,
    unitIds: units.map((u) => u.id),
    tempRecords,
    diary,
    diaryExpected,
    isOpenDay: (day) => isOpeningDay(day, setupConfig),
  }).map((d) => format(parseISO(d), 'd MMM yyyy'));

  const totalRecords = sections.reduce((s, x) => s + x.count, 0);

  return {
    business, from, to, sections, details, missingDays, closedDays, closedRanges,
    isDemo: isDemoVenueActive(),
    includeSensitiveDetails,
    personalDataNotice: includeSensitiveDetails
      ? 'Sensitive details included by choice: staff sickness names/symptoms, customer complaint names, supplier contact details and audit detail text.'
      : 'Minimized pack: staff sickness names/symptoms, customer complaint names, supplier contact details and audit detail text are withheld. Staff/recorder names on compliance records remain.',
    auditEntries: auditIn, auditChain: verifyAuditTrail(),
    correctiveActions, reviewsOverdue, totalRecords,
  };
}

/** One-line audit-chain status for the PDF summary table. */
export function auditChainPdfLine(chain: AuditChainVerification): string {
  switch (chain.status) {
    case 'valid':
      return `Verified — ${chain.chainedEntries} chained entries, head #${chain.headSeq}`;
    case 'valid-with-legacy':
      return `Verified — ${chain.chainedEntries} chained entries (head #${chain.headSeq}) plus ${chain.legacyEntries} legacy entries anchored by the chain`;
    case 'legacy-only':
      return `Legacy entries only (${chain.legacyEntries}) — recorded before hash chaining, not tamper-evident`;
    case 'empty':
      return 'No audit entries recorded';
    case 'broken':
      return `VERIFICATION FAILED — ${chain.issues[0] ?? 'chain does not verify'}`;
  }
}

export async function exportVerificationPdf(pack: VerificationPack): Promise<void> {
  const { jsPDF, autoTable } = await loadPdfTools();
  const doc: PdfDoc = new jsPDF();

  doc.setFontSize(18);
  doc.text(pack.isDemo ? 'SAMPLE — Kaio Verification Pack (demo data)' : 'Kaio Verification Pack', 14, 20);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`${pack.business}`, 14, 27);
  doc.text(`Period: ${format(parseISO(pack.from), 'd MMM yyyy')} - ${format(parseISO(pack.to), 'd MMM yyyy')}`, 14, 33);
  doc.text(`Generated: ${format(new Date(), 'dd MMM yyyy HH:mm')}`, 14, 39);
  doc.text(pack.personalDataNotice ?? 'Minimized pack: sensitive details withheld.', 14, 44, { maxWidth: 180 });
  doc.setTextColor(0);

  autoTable(doc, {
    startY: 54,
    head: [['Summary', 'Count']],
    body: [
      ['Total records', String(pack.totalRecords)],
      ['Corrective actions', String(pack.correctiveActions)],
      ['Reviews overdue', String(pack.reviewsOverdue)],
      ['Missing days', String(pack.missingDays.length)],
      ['Closed days (excluded)', String(pack.closedDays.length)],
      ['Audit trail entries', String(pack.auditEntries.length)],
      ...(pack.auditChain
        ? [
            ['Audit chain', auditChainPdfLine(pack.auditChain)],
            ...(pack.auditChain.headHash
              ? [['Audit chain head hash', pack.auditChain.headHash]]
              : []),
            ...(pack.auditChain.checkpointHash
              ? [[
                  'Audit chain checkpoint',
                  `#${pack.auditChain.checkpointSeq ?? 0} ${pack.auditChain.checkpointHash}` +
                    (pack.auditChain.evictedCount
                      ? ` (${pack.auditChain.evictedCount} oldest entries evicted by the on-device cap)`
                      : ''),
                ]]
              : []),
          ]
        : []),
    ],
    headStyles: { fillColor: [22, 163, 74] },
    styles: { fontSize: 10 },
  });

  let y = lastAutoTableY(doc, 80) + 10;
  doc.setFontSize(13);
  doc.text('Included records', 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    head: [['Record category', 'Count', 'Detail']],
    body: pack.sections.map((s) => [s.label, String(s.count), s.detail || '']),
    headStyles: { fillColor: [30, 41, 59] },
    styles: { fontSize: 10 },
  });

  y = lastAutoTableY(doc, y) + 12;
  if (pack.missingDays.length > 0) {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(13);
    doc.text('Missing record days', 14, y);
    y += 6;
    doc.setFontSize(10);
    doc.setTextColor(180, 30, 30);
    const cols = 3;
    const shown = pack.missingDays.slice(0, 30);
    shown.forEach((d, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      doc.text(d, 14 + col * 62, y + row * 6);
    });
    y += Math.ceil(shown.length / cols) * 6;
    if (pack.missingDays.length > 30) {
      doc.text(`...and ${pack.missingDays.length - 30} more`, 14, y + 2);
      y += 8;
    }
    doc.setTextColor(0);
    y += 6;
  }

  // Full record detail, one table per section that has records.
  if (pack.details.length > 0) {
    if (y > doc.internal.pageSize.getHeight() - 50) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(15);
    doc.text('Record details', 14, y);
    y += 8;
    for (const table of pack.details) {
      y = addDetailTable(doc, autoTable, y, {
        title: table.title,
        head: table.head,
        body: table.rows,
        total: table.total,
      });
    }
  }

  doc.save(`kaio-${pack.isDemo ? 'sample-' : ''}verification-pack-${pack.includeSensitiveDetails ? 'sensitive-' : 'minimized-'}${format(new Date(), 'yyyy-MM-dd')}.pdf`);
}
