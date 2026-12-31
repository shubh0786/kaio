/**
 * E6 — pure temperature-status classification, extracted from
 * TempLogContext so it is unit-testable without rendering the provider.
 * Behaviour is unchanged: blank/non-numeric is 'none', the unit's
 * [minTemp, maxTemp] range is inclusive, anything outside is 'warn'.
 */
export type TempStatus = 'ok' | 'warn' | 'none';

export interface TempRange {
  minTemp: number;
  maxTemp: number;
}

export function tempStatus(unit: TempRange, temp: string): TempStatus {
  if (!temp) return 'none';
  const v = parseFloat(temp);
  if (Number.isNaN(v)) return 'none';
  return v >= unit.minTemp && v <= unit.maxTemp ? 'ok' : 'warn';
}

export function tempStatusLabel(status: TempStatus): string {
  return status === 'ok' ? 'In range' : status === 'warn' ? 'Out of range' : 'Not recorded';
}
