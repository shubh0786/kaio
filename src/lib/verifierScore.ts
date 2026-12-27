import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { DiaryEntry } from '../components/DailyDiary';
import type { Tab } from './nav';
import { loadClosedRanges, openDatesBetween, shiftDate } from './closedDays';
import { expiryAlerts, loadCertificates } from './expiry';
import { analyseTrends } from './trends';
import { backupStatus } from './backupStatus';
import { pinsEnabled } from './pinAuth';

/**
 * Verifier readiness score (0–100) with a plain-English fix list.
 * Advisory only — it never changes records. Weighting is transparent:
 *
 *   Daily records, last 30 open days ....... 40
 *   Corrective follow-ups closed ........... 15
 *   Certificates in date ................... 15
 *   No temperature trend warnings .......... 10
 *   Backup recency ......................... 10
 *   PIN sign-off enabled ................... 10
 *
 * Closed days are excluded from the records window, so holidays and
 * shutdowns never drag the score down.
 */

export const SCORE_WEIGHTS = {
  records: 40,
  corrective: 15,
  certificates: 15,
  trends: 10,
  backup: 10,
  pin: 10,
} as const;

export interface ScoreInput {
  /** Expected daily checks over the window (open days only). 0 = not set up. */
  expectedChecks: number;
  completedChecks: number;
  openDays: number;
  windowDays: number;
  openFollowUps: number;
  expiredCerts: number;
  expiringCerts: number;
  certsRecorded: number;
  trendBad: number;
  trendWarn: number;
  backup: 'fresh' | 'stale' | 'never';
  pinOn: boolean;
}

export interface ScoreFix {
  id: string;
  message: string;
  tab?: Tab;
  points: number; // points this fix would recover (approx.)
}

export interface ScoreComponent {
  id: keyof typeof SCORE_WEIGHTS;
  label: string;
  earned: number;
  max: number;
}

export interface VerifierScore {
  score: number;
  label: string;
  components: ScoreComponent[];
  fixes: ScoreFix[];
  input: ScoreInput;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function computeVerifierScore(input: ScoreInput): VerifierScore {
  const fixes: ScoreFix[] = [];
  const components: ScoreComponent[] = [];
  const add = (id: keyof typeof SCORE_WEIGHTS, label: string, earned: number) => {
    components.push({ id, label, earned: round1(Math.max(0, Math.min(SCORE_WEIGHTS[id], earned))), max: SCORE_WEIGHTS[id] });
  };

  // Daily records (40)
  if (input.expectedChecks <= 0) {
    add('records', 'Daily records (last 30 open days)', 0);
    fixes.push({
      id: 'setup',
      message: 'Set up your fridges/freezers so daily checks can be recorded.',
      tab: 'temps',
      points: SCORE_WEIGHTS.records,
    });
  } else {
    const ratio = Math.min(1, input.completedChecks / input.expectedChecks);
    add('records', 'Daily records (last 30 open days)', SCORE_WEIGHTS.records * ratio);
    if (ratio < 0.98) {
      const missing = input.expectedChecks - input.completedChecks;
      fixes.push({
        id: 'records',
        message: `${missing} daily check${missing === 1 ? '' : 's'} missing in the last ${input.windowDays} days (${input.openDays} open days). Keep temps, diary and cleaning logged every open day.`,
        tab: 'today',
        points: round1(SCORE_WEIGHTS.records * (1 - ratio)),
      });
    }
  }

  // Corrective follow-ups (15): −5 per open follow-up
  add('corrective', 'Corrective follow-ups closed', SCORE_WEIGHTS.corrective - input.openFollowUps * 5);
  if (input.openFollowUps > 0) {
    fixes.push({
      id: 'corrective',
      message: `Close out ${input.openFollowUps} corrective action${input.openFollowUps === 1 ? '' : 's'} still marked as needing follow-up.`,
      tab: 'temps',
      points: Math.min(SCORE_WEIGHTS.corrective, input.openFollowUps * 5),
    });
  }

  // Certificates (15): expired −7.5, expiring soon −2.5; none recorded = half
  if (input.certsRecorded === 0) {
    add('certificates', 'Certificates in date', SCORE_WEIGHTS.certificates / 2);
    fixes.push({
      id: 'certs-none',
      message: 'Add supplier certificates, staff training and venue registration expiry dates in Trust & verifier.',
      tab: 'verify',
      points: SCORE_WEIGHTS.certificates / 2,
    });
  } else {
    const lost = input.expiredCerts * 7.5 + input.expiringCerts * 2.5;
    add('certificates', 'Certificates in date', SCORE_WEIGHTS.certificates - lost);
    if (input.expiredCerts > 0) {
      fixes.push({
        id: 'certs-expired',
        message: `Renew ${input.expiredCerts} expired certificate${input.expiredCerts === 1 ? '' : 's'} before verification.`,
        tab: 'verify',
        points: Math.min(SCORE_WEIGHTS.certificates, input.expiredCerts * 7.5),
      });
    }
    if (input.expiringCerts > 0) {
      fixes.push({
        id: 'certs-soon',
        message: `${input.expiringCerts} certificate${input.expiringCerts === 1 ? '' : 's'} expire within 30 days — book renewals now.`,
        tab: 'verify',
        points: Math.min(SCORE_WEIGHTS.certificates, input.expiringCerts * 2.5),
      });
    }
  }

  // Trend warnings (10): bad −5, warn −2.5
  const trendLost = input.trendBad * 5 + input.trendWarn * 2.5;
  add('trends', 'No temperature trend warnings', SCORE_WEIGHTS.trends - trendLost);
  if (input.trendBad + input.trendWarn > 0) {
    fixes.push({
      id: 'trends',
      message: `Check ${input.trendBad + input.trendWarn} unit${input.trendBad + input.trendWarn === 1 ? '' : 's'} with temperature trend warnings on Home.`,
      tab: 'today',
      points: Math.min(SCORE_WEIGHTS.trends, trendLost),
    });
  }

  // Backup (10)
  add('backup', 'Backup recency', input.backup === 'fresh' ? 10 : input.backup === 'stale' ? 4 : 0);
  if (input.backup !== 'fresh') {
    fixes.push({
      id: 'backup',
      message: input.backup === 'never'
        ? 'Back up your records — they live on this device only.'
        : 'Back up again — your last backup is over a week old.',
      tab: 'settings',
      points: input.backup === 'never' ? 10 : 6,
    });
  }

  // PIN sign-off (10)
  add('pin', 'PIN sign-off enabled', input.pinOn ? 10 : 0);
  if (!input.pinOn) {
    fixes.push({
      id: 'pin',
      message: 'Turn on PIN sign-off in Trust & verifier so records show who recorded them.',
      tab: 'settings',
      points: 10,
    });
  }

  const score = Math.round(components.reduce((s, c) => s + c.earned, 0));
  const label = score >= 90 ? 'Verifier ready' : score >= 75 ? 'Nearly there' : score >= 50 ? 'Needs work' : 'Not ready yet';
  fixes.sort((a, b) => b.points - a.points);
  return { score, label, components, fixes, input };
}

/**
 * Gather real local data and score it. Records window: the 30 days before
 * today (today is still in progress), closed days excluded. Expected checks
 * per open day = one temp per unit + diary + cleaning.
 */
export function gatherVerifierScore(today: string): VerifierScore {
  const windowDays = 30;
  const from = shiftDate(today, -windowDays);
  const to = shiftDate(today, -1);
  const ranges = loadClosedRanges();
  const openDays = openDatesBetween(from, to, ranges);

  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const diary = load<Record<string, DiaryEntry>>(STORAGE_KEYS.diaryChecks, {});
  const cleaning = load<{ date: string }[]>(STORAGE_KEYS.cleaningLog, []);

  const perDay = units.length + 2; // temps + diary + cleaning
  const expectedChecks = units.length === 0 ? 0 : openDays.length * perDay;
  let completedChecks = 0;
  for (const day of openDays) {
    completedChecks += units.filter((u) =>
      records.some((r) => r.unitId === u.id && r.date === day && r.temperature),
    ).length;
    const d = diary[day];
    if (d && (d.openingChecks?.some(Boolean) || d.closingChecks?.some(Boolean))) completedChecks += 1;
    if (cleaning.some((c) => c.date === day)) completedChecks += 1;
  }

  const certs = loadCertificates();
  const alerts = expiryAlerts(certs, today);
  const trends = analyseTrends(units, records, today);
  const bk = backupStatus();

  return computeVerifierScore({
    expectedChecks,
    completedChecks,
    openDays: openDays.length,
    windowDays,
    openFollowUps: records.filter((r) => {
      const unit = units.find((u) => u.id === r.unitId);
      const v = parseFloat(r.temperature);
      return unit && r.date >= from && !Number.isNaN(v) &&
        (v < unit.minTemp || v > unit.maxTemp) && !r.correctiveAction;
    }).length,
    expiredCerts: alerts.filter((a) => a.state === 'expired').length,
    expiringCerts: alerts.filter((a) => a.state === 'due-soon').length,
    certsRecorded: certs.length,
    trendBad: trends.filter((t) => t.severity === 'bad').length,
    trendWarn: trends.filter((t) => t.severity === 'warn').length,
    backup: bk.never ? 'never' : bk.stale ? 'stale' : 'fresh',
    pinOn: pinsEnabled(),
  });
}
