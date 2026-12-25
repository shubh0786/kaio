import type { Unit, TemperatureRecord } from '../temp-log/types';

export type GuidedStep =
  | { kind: 'temp'; unit: Unit }
  | { kind: 'diary'; phase: 'opening' | 'closing' }
  | { kind: 'cleaning' };

export interface GuidedState {
  units: Unit[];
  records: TemperatureRecord[];
  today: string;
  hour: number;
  openingDone: boolean;
  closingDone: boolean;
  cleaningDoneToday: boolean;
  recheck: boolean;
}

export function loggedToday(records: TemperatureRecord[], unitId: string, today: string): boolean {
  return records.some((r) => r.unitId === unitId && r.date === today && r.temperature !== '');
}

export function buildGuidedQueue(s: GuidedState): GuidedStep[] {
  const steps: GuidedStep[] = [];
  for (const unit of s.units) {
    if (s.recheck || !loggedToday(s.records, unit.id, s.today)) steps.push({ kind: 'temp', unit });
  }
  if (!s.openingDone) steps.push({ kind: 'diary', phase: 'opening' });
  else if (!s.closingDone && s.hour >= 15) steps.push({ kind: 'diary', phase: 'closing' });
  if (!s.cleaningDoneToday) steps.push({ kind: 'cleaning' });
  return steps;
}

export function isOutOfRange(unit: Unit, temp: number): boolean {
  return temp < unit.minTemp || temp > unit.maxTemp;
}

/** 9 tap values centred near the unit's critical limit. */
export function tempTapValues(unit: Unit): number[] {
  const limit = unit.maxTemp;
  const step = limit <= -10 ? 1 : 1;
  const centre = limit - 1;
  return Array.from({ length: 9 }, (_, i) => centre + (i - 4) * step);
}

export function upsertTempRecord(
  records: TemperatureRecord[], unitId: string, date: string, temperature: string,
): TemperatureRecord[] {
  const i = records.findIndex((r) => r.unitId === unitId && r.date === date);
  if (i >= 0) {
    const next = [...records];
    next[i] = { ...next[i], temperature };
    return next;
  }
  return [...records, { unitId, date, temperature }];
}

export function setCorrective(
  records: TemperatureRecord[], unitId: string, date: string, action: string,
): TemperatureRecord[] {
  const i = records.findIndex((r) => r.unitId === unitId && r.date === date);
  if (i >= 0) {
    const next = [...records];
    next[i] = { ...next[i], correctiveAction: action };
    return next;
  }
  return [...records, { unitId, date, temperature: '', correctiveAction: action }];
}

export interface GuidedSummary {
  tempsLogged: number;
  inRange: number;
  corrective: number;
  otherDone: number;
  skipped: number;
}

export function summarise(
  results: { step: GuidedStep; status: 'done' | 'skipped'; outOfRange?: boolean }[],
): GuidedSummary {
  const temps = results.filter((r) => r.step.kind === 'temp' && r.status === 'done');
  return {
    tempsLogged: temps.length,
    inRange: temps.filter((r) => !r.outOfRange).length,
    corrective: temps.filter((r) => r.outOfRange).length,
    otherDone: results.filter((r) => r.step.kind !== 'temp' && r.status === 'done').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
  };
}
