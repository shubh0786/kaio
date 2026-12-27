import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { SignOff } from './pinAuth';
import { appendAuditChecked } from './auditTrail';
import { smartTempChips } from './tempChips';
import { toast } from './toast';

/** Pure-ish helpers for the one-screen chiller grid (unit-testable). */

export function isInRange(temp: number, unit: Unit): boolean {
  return temp >= unit.minTemp && temp <= unit.maxTemp;
}

/**
 * Tap-chip values: smart decimal chips centred on the unit's normal range
 * (see lib/tempChips). Kept under the old name for existing callers.
 */
export function carouselValues(unit: Unit): number[] {
  return smartTempChips(unit);
}

export interface GridEntry {
  unit: Unit;
  temperature: number;
}

export interface GridSaveResult {
  saved: GridEntry[];
  failed: GridEntry[];
  /**
   * False when the temperature records themselves could not be written.
   * Then `saved`/`failed` are empty, no audit entries were appended, and
   * the caller must not advance or claim anything was recorded.
   */
  persisted: boolean;
  /**
   * False when records saved but at least one audit entry could not be
   * written (already surfaced to the user by the audit trail).
   */
  auditPersisted: boolean;
  /** Oldest audit entries evicted by this save (cap reached). */
  auditEvicted: number;
}

/**
 * Save one record per filled unit. Out-of-range units are still recorded
 * (with a pending corrective note) and returned in `failed` so the caller
 * MUST route them through the corrective-action flow — never silently.
 * Re-saving a unit already recorded today appends an audit-trail edit entry.
 *
 * Write order (M14): records first, audit second, both results checked.
 * The trail must never claim a record that was not persisted; if the
 * record write fails nothing is audited and `persisted` is false.
 */
export function saveGridEntries(entries: GridEntry[], date: string, signOff: SignOff): GridSaveResult {
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const saved: GridEntry[] = [];
  const failed: GridEntry[] = [];
  const auditDetails: { refId: string; action: 'create' | 'edit'; detail: string }[] = [];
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
    auditDetails.push({
      refId: `${entry.unit.id}-${date}`,
      action: existing ? 'edit' : 'create',
      detail: existing
        ? `${entry.unit.name}: ${existing.temperature}°C → ${entry.temperature}°C (chiller grid)`
        : `${entry.unit.name}: ${entry.temperature}°C recorded (chiller grid)${ok ? '' : ' — out of range'}`,
    });
    (ok ? saved : failed).push(entry);
  }

  if (!entries.length) {
    return { saved, failed, persisted: true, auditPersisted: true, auditEvicted: 0 };
  }

  if (!save(STORAGE_KEYS.tempRecords, next)) {
    toast.error(
      'Temperatures could not be saved on this device — nothing was recorded. ' +
      'Ask a manager to download a backup export and free up space, then enter them again.',
      { duration: 8000 },
    );
    return { saved: [], failed: [], persisted: false, auditPersisted: false, auditEvicted: 0 };
  }

  let auditPersisted = true;
  let auditEvicted = 0;
  for (const audit of auditDetails) {
    const result = appendAuditChecked(signOff, 'temps', audit.refId, audit.action, audit.detail);
    if (!result.saved) auditPersisted = false;
    auditEvicted += result.evicted;
  }
  return { saved, failed, persisted: true, auditPersisted, auditEvicted };
}
