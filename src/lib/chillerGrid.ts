import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { SignOff } from './pinAuth';
import { appendAudit } from './auditTrail';

/** Pure-ish helpers for the one-screen chiller grid (unit-testable). */

export function isInRange(temp: number, unit: Unit): boolean {
  return temp >= unit.minTemp && temp <= unit.maxTemp;
}

/**
 * Tap-carousel values centred on the unit's critical limit (its max temp:
 * 5°C fridge, 2°C chiller, −18°C freezer), ±4 in 1° steps.
 */
export function carouselValues(unit: Unit): number[] {
  const centre = unit.maxTemp;
  return Array.from({ length: 9 }, (_, i) => centre - 4 + i);
}

export interface GridEntry {
  unit: Unit;
  temperature: number;
}

export interface GridSaveResult {
  saved: GridEntry[];
  failed: GridEntry[];
}

/**
 * Save one record per filled unit. Out-of-range units are still recorded
 * (with a pending corrective note) and returned in `failed` so the caller
 * MUST route them through the corrective-action flow — never silently.
 * Re-saving a unit already recorded today appends an audit-trail edit entry.
 */
export function saveGridEntries(entries: GridEntry[], date: string, signOff: SignOff): GridSaveResult {
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const saved: GridEntry[] = [];
  const failed: GridEntry[] = [];
  let next = [...records];

  for (const entry of entries) {
    const ok = isInRange(entry.temperature, entry.unit);
    const existing = next.find((r) => r.unitId === entry.unit.id && r.date === date);
    const rec: TemperatureRecord = {
      unitId: entry.unit.id,
      date,
      temperature: String(entry.temperature),
      correctiveAction: ok ? undefined : 'Corrective action pending',
      recorder: signOff.staffName || undefined,
      signed: signOff.signed,
      signedAt: signOff.signedAt,
    };
    next = [...next.filter((r) => !(r.unitId === entry.unit.id && r.date === date)), rec];
    appendAudit(
      signOff,
      'temps',
      `${entry.unit.id}-${date}`,
      existing ? 'edit' : 'create',
      existing
        ? `${entry.unit.name}: ${existing.temperature}°C → ${entry.temperature}°C (chiller grid)`
        : `${entry.unit.name}: ${entry.temperature}°C recorded (chiller grid)${ok ? '' : ' — out of range'}`,
    );
    (ok ? saved : failed).push(entry);
  }

  save(STORAGE_KEYS.tempRecords, next);
  return { saved, failed };
}
