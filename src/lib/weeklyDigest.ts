import { load, loadStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { loadClosedRanges, openDatesBetween, shiftDate } from './closedDays';
import { expiryAlerts, loadCertificates, type Certificate } from './expiry';
import { listCorrectiveActions, type CorrectiveAction } from './correctiveActions';
import {
  assignmentCounts, documentAlerts, loadDocuments, loadTrainingAssignments,
  type AdminDocument, type TrainingAssignment,
} from './chompAdmin';
import { equipmentCounts, loadEquipment, type EquipmentItem } from './equipment';
import { formatNzDate } from './nzDate';
import type { Unit, TemperatureRecord } from '../temp-log/types';

/**
 * Weekly owner digest: a last-7-days, single-venue summary generated
 * on-device from this device's records. It is NOT emailed anywhere —
 * the owner shares/copies the plain text themselves.
 */

export interface WeeklyDigestInput {
  today: string; // yyyy-MM-dd
  venue: string;
  /** Open (not closed) dates in the 7-day window, yyyy-MM-dd. */
  openDates: string[];
  units: Pick<Unit, 'id' | 'minTemp' | 'maxTemp'>[];
  tempRecords: Pick<TemperatureRecord, 'unitId' | 'date' | 'temperature'>[];
  diary: Record<string, { openingChecks?: boolean[]; closingChecks?: boolean[] } | undefined>;
  cleaningDates: string[];
  deliveryDates: string[];
  corrective: Pick<CorrectiveAction, 'date' | 'followUpNeeded'>[];
  assignments: TrainingAssignment[];
  staffNames: Record<string, string>;
  certificates: Certificate[];
  documents: AdminDocument[];
  equipment: EquipmentItem[];
  verifierScore: number;
  verifierLabel: string;
}

export interface WeeklyDigest {
  from: string;
  to: string;
  venue: string;
  openDays: number;
  checksExpected: number;
  checksDone: number;
  checksMissed: number;
  /** Null when nothing was expected (no units set up / closed all week). */
  checksPct: number | null;
  tempsOutOfRange: number;
  correctiveOpen: number;
  correctiveClosed: number;
  deliveries: number;
  trainingPending: number;
  trainingOverdue: number;
  trainingDueSoon: number;
  trainingOverdueNames: string[];
  expiring: string[];
  equipmentOverdue: number;
  equipmentDueSoon: number;
  verifierScore: number;
  verifierLabel: string;
}

export function computeWeeklyDigest(input: WeeklyDigestInput): WeeklyDigest {
  const from = shiftDate(input.today, -6);
  const inWindow = (date: string) => date >= from && date <= input.today;

  // Same expected-checks model as the verifier score: per open day,
  // one temp check per unit + diary + cleaning.
  const perDay = input.units.length + 2;
  const checksExpected = input.units.length === 0 ? 0 : input.openDates.length * perDay;
  let checksDone = 0;
  for (const day of input.openDates) {
    checksDone += input.units.filter((u) =>
      input.tempRecords.some((r) => r.unitId === u.id && r.date === day && r.temperature),
    ).length;
    const d = input.diary[day];
    if (d && (d.openingChecks?.some(Boolean) || d.closingChecks?.some(Boolean))) checksDone += 1;
    if (input.cleaningDates.includes(day)) checksDone += 1;
  }

  const tempsOutOfRange = input.tempRecords.filter((r) => {
    if (!inWindow(r.date) || !r.temperature) return false;
    const unit = input.units.find((u) => u.id === r.unitId);
    const value = parseFloat(r.temperature);
    return !!unit && !Number.isNaN(value) && (value < unit.minTemp || value > unit.maxTemp);
  }).length;

  const correctiveInWindow = input.corrective.filter((a) => inWindow(a.date));
  const training = assignmentCounts(input.assignments, input.today);
  const overdueNames = input.assignments
    .filter((a) => a.status === 'pending' && a.dueDate && a.dueDate < input.today)
    .map((a) => `${input.staffNames[a.staffId] ?? 'Staff'} — ${a.topic} (due ${formatNzDate(a.dueDate)})`);

  const expiring = [
    ...expiryAlerts(input.certificates, input.today).map((e) => e.message),
    ...documentAlerts(input.documents, input.today).map((e) => e.message),
  ];
  const equipment = equipmentCounts(input.equipment, input.today);

  return {
    from, to: input.today, venue: input.venue,
    openDays: input.openDates.length,
    checksExpected, checksDone,
    checksMissed: Math.max(0, checksExpected - checksDone),
    checksPct: checksExpected === 0 ? null : Math.round((checksDone / checksExpected) * 100),
    tempsOutOfRange,
    correctiveOpen: correctiveInWindow.filter((a) => a.followUpNeeded).length,
    correctiveClosed: correctiveInWindow.filter((a) => !a.followUpNeeded).length,
    deliveries: input.deliveryDates.filter(inWindow).length,
    trainingPending: training.pending,
    trainingOverdue: training.overdue,
    trainingDueSoon: training.dueSoon,
    trainingOverdueNames: overdueNames,
    expiring,
    equipmentOverdue: equipment.overdue,
    equipmentDueSoon: equipment.dueSoon,
    verifierScore: input.verifierScore,
    verifierLabel: input.verifierLabel,
  };
}

/** Plain-text digest for share/copy. NZ dates throughout. */
export function formatWeeklyDigestText(d: WeeklyDigest): string {
  const lines: string[] = [
    `Kaio weekly summary${d.venue ? ` — ${d.venue}` : ''}`,
    `${formatNzDate(d.from)} to ${formatNzDate(d.to)} (${d.openDays} open day${d.openDays === 1 ? '' : 's'})`,
    '',
    d.checksPct === null
      ? 'Checks: no daily checks set up yet, so there is nothing to score.'
      : `Checks: ${d.checksDone} of ${d.checksExpected} done (${d.checksPct}%), ${d.checksMissed} missed.`,
    `Temperatures out of range: ${d.tempsOutOfRange}.`,
    `Corrective actions this week: ${d.correctiveOpen} still need follow-up, ${d.correctiveClosed} with no follow-up needed.`,
    `Deliveries recorded: ${d.deliveries}.`,
    `Training: ${d.trainingPending} assignment${d.trainingPending === 1 ? '' : 's'} pending (${d.trainingOverdue} overdue, ${d.trainingDueSoon} due within 7 days).`,
  ];
  for (const name of d.trainingOverdueNames.slice(0, 5)) lines.push(`  Overdue: ${name}`);
  if (d.expiring.length === 0) {
    lines.push('Certificates/documents: nothing expired or expiring in the next 30 days.');
  } else {
    lines.push(`Certificates/documents needing attention: ${d.expiring.length}.`);
    for (const message of d.expiring.slice(0, 5)) lines.push(`  ${message}`);
  }
  lines.push(
    `Equipment service: ${d.equipmentOverdue} overdue, ${d.equipmentDueSoon} due within 30 days.`,
    `Verifier readiness: ${d.verifierScore}/100 (${d.verifierLabel}).`,
    '',
    'Generated on this device from its Kaio records. Kaio does not email this summary — share it from here if you want someone else to see it.',
  );
  return lines.join('\n');
}

/**
 * Gather the digest from this device's stores. The verifier score is
 * passed in by the caller (verifierScore.ts pulls in component types,
 * which would make this pure lib untestable in Node).
 */
export function gatherWeeklyDigest(
  today: string,
  verifier: { score: number; label: string } = { score: 0, label: 'Not scored' },
): WeeklyDigest {
  const from = shiftDate(today, -6);
  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const deliveries = load<{ date: string }[]>(STORAGE_KEYS.deliveries, []);
  const receiving = load<{ date: string }[]>('kaio-chomp-receiving-sending-v1', []);
  const staff = load<{ id: string; name: string }[]>(STORAGE_KEYS.staffList, []);
  return computeWeeklyDigest({
    today,
    venue: loadStr(STORAGE_KEYS.venueTitle).trim(),
    openDates: openDatesBetween(from, today, loadClosedRanges()),
    units: Array.isArray(units) ? units : [],
    tempRecords: load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []),
    diary: load(STORAGE_KEYS.diaryChecks, {}),
    cleaningDates: load<{ date: string }[]>(STORAGE_KEYS.cleaningLog, []).map((c) => c.date),
    deliveryDates: [...(Array.isArray(deliveries) ? deliveries : []),
      ...(Array.isArray(receiving) ? receiving : [])].map((d) => d.date),
    corrective: listCorrectiveActions(),
    assignments: loadTrainingAssignments(),
    staffNames: Object.fromEntries((Array.isArray(staff) ? staff : []).map((s) => [s.id, s.name])),
    certificates: loadCertificates(),
    documents: loadDocuments(),
    equipment: loadEquipment(),
    verifierScore: verifier.score,
    verifierLabel: verifier.label,
  });
}
