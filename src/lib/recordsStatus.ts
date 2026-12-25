import { differenceInDays, format } from 'date-fns';
import { load } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import { CHOMP_KEYS } from './chompRecords';
import { CHOMP_ADMIN_KEYS } from './chompAdmin';
import type { BadgeStatus } from '../components/StatusBadge';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { DiaryEntry } from '../components/DailyDiary';
import type { Tab } from './nav';

export interface RecordStatus {
  lastUpdated?: string;
  status?: BadgeStatus;
  /** Number of entries behind this row (0 when nothing recorded yet). */
  count: number;
}

function latestDate(dates: (string | undefined)[]): string | undefined {
  const valid = dates.filter(Boolean) as string[];
  if (!valid.length) return undefined;
  return valid.sort().reverse()[0];
}

const list = <T,>(key: string): T[] => {
  const v = load<T[]>(key, []);
  return Array.isArray(v) ? v : [];
};

export function getRecordStatus(id: Tab, today = format(new Date(), 'yyyy-MM-dd')): RecordStatus {
  switch (id) {
    case 'temps': {
      const units = list<Unit>(STORAGE_KEYS.tempUnits);
      const records = list<TemperatureRecord>(STORAGE_KEYS.tempRecords);
      const lastUpdated = latestDate(records.map((r) => r.date));
      if (!units.length) return { lastUpdated, count: records.length };
      const logged = units.filter((u) =>
        records.some((r) => r.unitId === u.id && r.date === today && r.temperature),
      ).length;
      return { lastUpdated, count: records.length, status: logged === units.length ? 'completed' : 'due' };
    }
    case 'diary': {
      const diary = load<Record<string, DiaryEntry>>(STORAGE_KEYS.diaryChecks, {});
      const dates = Object.keys(diary);
      const lastUpdated = latestDate(dates);
      const t = diary[today];
      const done = t ? (t.openingChecks?.some(Boolean) || t.closingChecks?.some(Boolean)) : false;
      return { lastUpdated, count: dates.length, status: done ? 'completed' : 'due' };
    }
    case 'cleaning': {
      const log = list<{ date: string }>(STORAGE_KEYS.cleaningLog);
      const maintenance = list<{ date: string }>(STORAGE_KEYS.maintenanceLog);
      const lastUpdated = latestDate([...log, ...maintenance].map((c) => c.date));
      const todayCount = log.filter((c) => c.date === today).length;
      return {
        lastUpdated,
        count: log.length + maintenance.length,
        status: todayCount > 0 ? 'completed' : 'due',
      };
    }
    case 'cooking':
    case 'proven': {
      // One data set, two views: prove/validate (cooking) and the read-only
      // proven-methods audit (proven). Same count either way.
      const checks = list<{ date: string }>(STORAGE_KEYS.weeklyCookingChecks);
      const methods = list<{ attempts?: { date: string }[] }>(STORAGE_KEYS.cookingMethods);
      const lastUpdated = latestDate([
        ...checks.map((c) => c.date),
        ...methods.flatMap((m) => m.attempts?.map((a) => a.date) ?? []),
      ]);
      const count = methods.length + checks.length;
      if (!methods.length) return { lastUpdated, count };
      return { lastUpdated, count, status: checks.some((c) => c.date === today) ? 'completed' : 'due' };
    }
    case 'cooling': {
      const checks = list<{ date: string }>(STORAGE_KEYS.weeklyCoolingChecks);
      const methods = list<{ attempts?: { date: string }[] }>(STORAGE_KEYS.coolingMethods);
      const lastUpdated = latestDate([
        ...checks.map((c) => c.date),
        ...methods.flatMap((m) => m.attempts?.map((a) => a.date) ?? []),
      ]);
      const count = methods.length + checks.length;
      if (!methods.length) return { lastUpdated, count };
      return { lastUpdated, count, status: checks.some((c) => c.date === today) ? 'completed' : 'due' };
    }
    case 'review': {
      const reviews = list<{ periodEnd?: string; date?: string }>(STORAGE_KEYS.reviews);
      const lastUpdated = latestDate(reviews.map((r) => r.periodEnd || r.date));
      if (!reviews.length) return { lastUpdated, count: 0 };
      const last = reviews[reviews.length - 1];
      const days = differenceInDays(new Date(), new Date(last.periodEnd || last.date || today));
      return { lastUpdated, count: reviews.length, status: days > 28 ? 'overdue' : 'completed' };
    }
    case 'suppliers': {
      const deliveries = list<{ date: string }>(STORAGE_KEYS.deliveries);
      const suppliers = list<unknown>(STORAGE_KEYS.suppliers);
      return {
        lastUpdated: latestDate(deliveries.map((d) => d.date)),
        count: suppliers.length + deliveries.length,
      };
    }
    case 'staff': {
      const training = list<{ date: string }>(STORAGE_KEYS.trainingRecords);
      const sickness = list<{ date?: string }>(STORAGE_KEYS.sicknessLog);
      return {
        lastUpdated: latestDate([...training, ...sickness].map((t) => t.date)),
        count: training.length + sickness.length,
      };
    }
    case 'calibration': {
      const cal = list<{ date: string }>(STORAGE_KEYS.calibrations);
      return { lastUpdated: latestDate(cal.map((c) => c.date)), count: cal.length };
    }
    case 'complaints': {
      const rows = list<{ createdAt?: string; date?: string }>(STORAGE_KEYS.complaints);
      return { lastUpdated: latestDate(rows.map((c) => c.createdAt || c.date)), count: rows.length };
    }
    case 'incidents': {
      const rows = list<{ date: string }>(STORAGE_KEYS.incidents);
      return { lastUpdated: latestDate(rows.map((c) => c.date)), count: rows.length };
    }
    case 'allergens': {
      const items = list<unknown>(STORAGE_KEYS.menuItems);
      const outsourced = list<{ lastUpdated?: string }>(STORAGE_KEYS.outsourcedProducts);
      return {
        lastUpdated: latestDate(outsourced.map((i) => i.lastUpdated)),
        count: items.length + outsourced.length,
      };
    }
    case 'kitchen': {
      const store = load<{ tasks?: unknown[] } | null>(STORAGE_KEYS.kitchenTasks, null);
      return { count: Array.isArray(store?.tasks) ? store.tasks.length : 0 };
    }
    case 'chomp': {
      const rows = Object.values(CHOMP_KEYS).flatMap((key) => list<{ date?: string }>(key));
      return { lastUpdated: latestDate(rows.map((r) => r.date)), count: rows.length };
    }
    case 'chomp-admin': {
      const documents = list<{ expiryDate?: string; addedAt?: string }>(CHOMP_ADMIN_KEYS.documents);
      const rest = [
        CHOMP_ADMIN_KEYS.supplierExtras,
        CHOMP_ADMIN_KEYS.receivers,
        CHOMP_ADMIN_KEYS.teamAccess,
        CHOMP_ADMIN_KEYS.taskTemplates,
      ].reduce((n, key) => n + list<unknown>(key).length, 0);
      return {
        lastUpdated: latestDate(documents.map((d) => d.addedAt)),
        count: documents.length + rest,
      };
    }
    default:
      return { count: 0 };
  }
}
