import { differenceInDays, format } from 'date-fns';
import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { DiaryEntryLike as DiaryEntry } from './recordsStatus';
import { diaryComplete, daysSinceNewestReview, isTradingToday } from './recordsStatus';
import { latestTempRecord } from '../temp-log/tempSecurity';
import {
  complianceStatusFromCounts, parseNumber, type ComplianceStatus,
} from './mpiRules';

export type { ComplianceStatus };

interface ReviewSummary {
  periodEnd?: string;
  date?: string;
}

interface TrainingRecord {
  date: string;
}

export interface DashboardStats {
  /** Non-trading day (closure / non-opening weekday): daily checks paused. */
  closedToday: boolean;
  tempUnits: number;
  tempsLogged: number;
  /** 0.5 one-status views (mpiRules). tempsStatus is Needs action when
   *  any logged unit is outside its range (fridges: above 5°C). */
  tempsStatus: ComplianceStatus;
  diaryStatus: ComplianceStatus;
  /** Temps + diary combined through the same one-status calculation. */
  overallStatus: ComplianceStatus;
  diaryDone: boolean;
  cleaningToday: number;
  deliveriesToday: number;
  reviewOverdue: boolean;
  daysSinceReview: number;
  staffCount: number;
  recentTraining: number;
  suppliers: number;
  incidents: number;
  complaints: number;
}

export function computeDashboardStats(today = format(new Date(), 'yyyy-MM-dd'), _refresh = 0): DashboardStats {
  void _refresh;
  const tempUnits = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const tempRecords = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const tempsLogged = tempUnits.filter((u) =>
    Boolean(latestTempRecord(tempRecords, u.id, today)?.temperature),
  ).length;

  const diary = load<Record<string, DiaryEntry>>(STORAGE_KEYS.diaryChecks, {});
  // Complete only when ALL opening + closing checks are done.
  const diaryDone = diaryComplete(diary[today]);
  const diaryStarted = Boolean(
    diary[today]?.openingChecks?.some(Boolean) || diary[today]?.closingChecks?.some(Boolean),
  );
  const tempsOutOfRange = tempUnits.filter((u) => {
    const value = parseNumber(latestTempRecord(tempRecords, u.id, today)?.temperature);
    return value !== null && (value < u.minTemp || value > u.maxTemp);
  }).length;
  const tempsStatus = complianceStatusFromCounts({
    total: tempUnits.length, completed: tempsLogged, needsAction: tempsOutOfRange,
  });
  const diaryStatus = complianceStatusFromCounts({
    total: 1, completed: diaryDone ? 1 : 0, started: diaryStarted,
  });
  const overallStatus = complianceStatusFromCounts({
    total: tempUnits.length + 1,
    completed: tempsLogged + (diaryDone ? 1 : 0),
    needsAction: tempsOutOfRange,
    started: diaryStarted || tempsLogged > 0,
  });

  const cleaning = load<{ date: string }[]>(STORAGE_KEYS.cleaningLog, []);
  const cleaningToday = cleaning.filter((c) => c.date === today).length;

  const deliveries = load<{ date: string }[]>(STORAGE_KEYS.deliveries, []);
  const receiving = load<{ date: string }[]>('kaio-chomp-receiving-sending-v1', []);
  const deliveriesToday = [...deliveries, ...(Array.isArray(receiving) ? receiving : [])].filter((d) => d.date === today).length;

  const reviews = load<ReviewSummary[]>(STORAGE_KEYS.reviews, []);
  // Newest review by date (stored order may be unsorted), as of `today`.
  const daysSinceReview = daysSinceNewestReview(reviews, today) ?? 999;
  const reviewOverdue = daysSinceReview > 28;

  const staff = load<unknown[]>(STORAGE_KEYS.staffList, []);
  const training = load<TrainingRecord[]>(STORAGE_KEYS.trainingRecords, []);
  const recentTraining = training.filter((t) => differenceInDays(new Date(), new Date(t.date)) < 90).length;

  return {
    closedToday: !isTradingToday(today),
    tempUnits: tempUnits.length,
    tempsLogged,
    tempsStatus,
    diaryStatus,
    overallStatus,
    diaryDone,
    cleaningToday,
    deliveriesToday,
    reviewOverdue,
    daysSinceReview,
    staffCount: staff.length,
    recentTraining,
    suppliers: load<unknown[]>(STORAGE_KEYS.suppliers, []).length,
    incidents: load<unknown[]>(STORAGE_KEYS.incidents, []).length,
    complaints: load<unknown[]>(STORAGE_KEYS.complaints, []).length,
  };
}
