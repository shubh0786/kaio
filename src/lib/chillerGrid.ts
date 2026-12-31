import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import type { SignOff } from './pinAuth';
import { appendAuditChecked } from './auditTrail';
import { smartTempChips } from './tempChips';
import { toast } from './toast';
import {
  appendTempRecord, latestTempRecord, newTempRecordId, tempRecordHistory,
} from '../temp-log/tempSecurity';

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

export interface GridDuplicate {
  unit: Unit;
  /** Temperature that was attempted but NOT recorded. */
  temperature: number;
  /** Temperature already on record for this unit/date, left untouched. */
  existingTemperature: string;
}

export interface GridSaveResult {
  saved: GridEntry[];
  failed: GridEntry[];
  /**
   * Entries refused because the unit already has a temperature recorded
   * for this date (or appeared twice in one batch). The existing record
   * is never overwritten and no audit entry is written for a duplicate:
   * re-recording an already-logged unit would fabricate a second reading.
   */
  duplicates: GridDuplicate[];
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
 * A unit already recorded for this date is refused as a duplicate (see
 * `duplicates`): the first reading stands, corrections go through the
 * records edit path with its own audit trail, never a silent re-record.
 *
 * Write order (M14): records first, audit second, both results checked.
 * The trail must never claim a record that was not persisted; if the
 * record write fails nothing is audited and `persisted` is false.
 */
export function saveGridEntries(entries: GridEntry[], date: string, signOff: SignOff): GridSaveResult {
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const saved: GridEntry[] = [];
  const failed: GridEntry[] = [];
  const duplicates: GridDuplicate[] = [];
  const auditDetails: { refId: string; action: 'create' | 'edit'; detail: string }[] = [];
  let next = [...records];

  for (const entry of entries) {
    // Latest entry wins (K03): a cleared tombstone latest means the unit
    // can be recorded again; an earlier reading under a later one does not.
    const existing = latestTempRecord(next, entry.unit.id, date);
    if (existing && existing.temperature) {
      duplicates.push({ unit: entry.unit, temperature: entry.temperature, existingTemperature: existing.temperature });
      continue;
    }
    const ok = isInRange(entry.temperature, entry.unit);
    const rec: TemperatureRecord = {
      id: newTempRecordId(),
      unitId: entry.unit.id,
      date,
      temperature: String(entry.temperature),
      correctiveAction: ok ? undefined : 'Corrective action pending',
      recorder: signOff.staffName || undefined,
      signed: signOff.signed,
      signedAt: signOff.signedAt,
      enteredAt: new Date().toISOString(),
    };
    // Append to history, never filter-replace it. Sole exception mirrors
    // TempLogContext: filling a lone empty placeholder shell replaces
    // that shell; a tombstone over real history is kept and appended to.
    next = existing && tempRecordHistory(next, entry.unit.id, date).length === 1
      ? next.map((r) => (r === existing ? rec : r))
      : appendTempRecord(next, rec);
    auditDetails.push({
      refId: `${entry.unit.id}-${date}`,
      action: existing ? 'edit' : 'create',
      detail: `${entry.unit.name}: ${entry.temperature}°C recorded (chiller grid)${ok ? '' : ' — out of range'}`,
    });
    (ok ? saved : failed).push(entry);
  }

  if (!saved.length && !failed.length) {
    // Nothing new to write (no entries, or every entry was a duplicate):
    // do not rewrite records or audit a reading that was not taken.
    return { saved, failed, duplicates, persisted: true, auditPersisted: true, auditEvicted: 0 };
  }

  if (!save(STORAGE_KEYS.tempRecords, next)) {
    toast.error(
      'Temperatures could not be saved on this device — nothing was recorded. ' +
      'Free up space on this device, then enter them again.',
      { duration: 8000 },
    );
    return { saved: [], failed: [], duplicates, persisted: false, auditPersisted: false, auditEvicted: 0 };
  }

  let auditPersisted = true;
  let auditEvicted = 0;
  for (const audit of auditDetails) {
    const result = appendAuditChecked(signOff, 'temps', audit.refId, audit.action, audit.detail);
    if (!result.saved) auditPersisted = false;
    auditEvicted += result.evicted;
  }
  return { saved, failed, duplicates, persisted: true, auditPersisted, auditEvicted };
}
