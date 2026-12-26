import type { DailyNote, TemperatureRecord, Unit } from './types';

/**
 * Pure integrity helpers for the temperature log (audit H3/H4).
 *
 * No storage / React / PIN imports here on purpose: every rule that decides
 * whether a write is gated, what signature it carries, and what an import
 * may contain is unit-testable in isolation. TempLogContext and the modals
 * supply the live facts (staff mode, PIN session, manager-PIN check) and
 * append the audit entries these helpers describe.
 */

/** Structural copy of pinAuth's SignOff (avoids a storage-touching import). */
export interface TempSignOff {
  staffName: string;
  signed: boolean;
  signedAt: string; // ISO
}

/** Sane physical range for café fridge/freezer/hot-hold readings (°C). */
export const TEMP_MIN_C = -60;
export const TEMP_MAX_C = 120;
/** Bulk update may touch at most this many days (inclusive) at once. */
export const BULK_MAX_DAYS = 31;

const MAX_UNITS = 200;
const MAX_RECORDS = 20_000;
const MAX_NOTES = 5_000;
const EARLIEST_DATE = '2000-01-01';

/* ------------------------------------------------------------------ dates */

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Local today as yyyy-MM-dd (device timezone, matching the screens). */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function addDaysToDateString(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from `from` to `to` inclusive; NaN when either is invalid. */
export function inclusiveDayCount(from: string, to: string): number {
  if (!isValidDateString(from) || !isValidDateString(to)) return NaN;
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

export function eachDateString(from: string, to: string): string[] {
  const count = inclusiveDayCount(from, to);
  if (!Number.isFinite(count) || count < 1) return [];
  return Array.from({ length: count }, (_, i) => addDaysToDateString(from, i));
}

/* ------------------------------------------------------------ temperatures */

/**
 * Parse a committed temperature value. Returns the canonical string form,
 * '' for an explicit clear, or null when the value is not a sane number.
 * Intermediate typing states ('-', '3.') are NOT valid here — callers that
 * write on every keystroke handle those separately and never audit them.
 */
export function parseTemperature(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < TEMP_MIN_C || value > TEMP_MAX_C) return null;
    return String(value);
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < TEMP_MIN_C || n > TEMP_MAX_C) return null;
  return String(n);
}

export function isIntermediateTempInput(value: string): boolean {
  return /^-?\d*\.?\d*$/.test(value.trim());
}

/* ------------------------------------------------------- import (H3) ---- */

export interface SanitizedTempImport {
  units?: Unit[];
  records?: TemperatureRecord[];
  notes?: DailyNote[];
  counts: { units: number; records: number; notes: number };
}

export type TempImportResult =
  | { ok: true; data: SanitizedTempImport }
  | { ok: false; error: string };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length <= max ? t : null;
}

/**
 * Validate + sanitise a temperature backup file, all-or-nothing.
 *
 * - Any malformed entry rejects the WHOLE file (no partial replace).
 * - Signature authority never survives import: `signed`, `signedAt` and any
 *   forged signature fields are stripped, records land `signed: false`,
 *   `imported: true`, with `enteredAt` set to the import time. The original
 *   recorder name is preserved as a plain (unsigned) attribution.
 * - Temperatures must be numeric and in a sane range; dates must be real
 *   yyyy-MM-dd, not absurdly past, and not in the future (one day of grace
 *   for a backup exported in a timezone ahead of this device).
 * - Every record's unitId must exist in the imported units, or in the
 *   current units when the file carries no units of its own.
 * - Unknown fields are dropped (allowlist construction), duplicates and
 *   oversized datasets are rejected.
 */
export function sanitizeTempImport(
  data: unknown,
  currentUnits: Unit[],
  opts: { today: string; nowISO: string },
): TempImportResult {
  const fail = (error: string): TempImportResult => ({ ok: false, error });
  if (!isPlainObject(data)) return fail('Backup file is not a temperature backup object.');
  const { units: rawUnits, records: rawRecords, notes: rawNotes } = data;
  if (rawUnits === undefined && rawRecords === undefined && rawNotes === undefined) {
    return fail('Backup file contains no units, records or notes.');
  }
  const maxDate = addDaysToDateString(opts.today, 1);
  const dateOk = (d: unknown): d is string =>
    isValidDateString(d) && d >= EARLIEST_DATE && d <= maxDate;

  let units: Unit[] | undefined;
  if (rawUnits !== undefined) {
    if (!Array.isArray(rawUnits) || rawUnits.length > MAX_UNITS) {
      return fail('Backup units are missing or too many.');
    }
    units = [];
    const seen = new Set<string>();
    for (const raw of rawUnits) {
      if (!isPlainObject(raw)) return fail('A unit in the backup is malformed.');
      const id = cleanText(raw.id, 100);
      const name = cleanText(raw.name, 100);
      if (!id || !name) return fail('A unit in the backup has no id or name.');
      if (seen.has(id)) return fail(`Duplicate unit id "${id}" in backup.`);
      seen.add(id);
      const minTemp = raw.minTemp === undefined ? 0 : raw.minTemp;
      const maxTemp = raw.maxTemp === undefined ? 5 : raw.maxTemp;
      if (
        typeof minTemp !== 'number' || typeof maxTemp !== 'number' ||
        !Number.isFinite(minTemp) || !Number.isFinite(maxTemp) ||
        minTemp < TEMP_MIN_C || maxTemp > TEMP_MAX_C || minTemp > maxTemp
      ) return fail(`Unit "${name}" has an invalid safe range.`);
      units.push({ id, name, minTemp, maxTemp });
    }
  }

  let records: TemperatureRecord[] | undefined;
  if (rawRecords !== undefined) {
    if (!Array.isArray(rawRecords) || rawRecords.length > MAX_RECORDS) {
      return fail('Backup records are missing or too many.');
    }
    const knownUnitIds = new Set((units ?? currentUnits).map((u) => u.id));
    records = [];
    const seen = new Set<string>();
    for (const raw of rawRecords) {
      if (!isPlainObject(raw)) return fail('A temperature record in the backup is malformed.');
      const unitId = cleanText(raw.unitId, 100);
      if (!unitId || !knownUnitIds.has(unitId)) {
        return fail('A temperature record refers to a unit that is not in the backup.');
      }
      if (!dateOk(raw.date)) return fail(`A temperature record has an invalid or future date (${String(raw.date)}).`);
      const key = `${unitId}|${raw.date}`;
      if (seen.has(key)) return fail('Backup contains duplicate records for the same unit and day.');
      seen.add(key);
      // '' is allowed only as the corrective-action shell the app itself
      // creates; anything non-empty must be a sane number.
      const temperature = parseTemperature(raw.temperature ?? '');
      if (temperature === null) {
        return fail(`A temperature record for ${raw.date} is not a valid temperature.`);
      }
      const recorder = raw.recorder === undefined ? undefined : cleanText(raw.recorder, 100);
      if (recorder === null) return fail('A temperature record has an invalid recorder name.');
      const correctiveAction =
        raw.correctiveAction === undefined ? undefined : cleanText(raw.correctiveAction, 500);
      if (correctiveAction === null) return fail('A temperature record has an invalid corrective action.');
      records.push({
        unitId,
        date: raw.date,
        temperature,
        ...(correctiveAction ? { correctiveAction } : {}),
        ...(recorder ? { recorder } : {}),
        // Authority is stripped, never imported.
        signed: false,
        imported: true,
        enteredAt: opts.nowISO,
      });
    }
  }

  let notes: DailyNote[] | undefined;
  if (rawNotes !== undefined) {
    if (!Array.isArray(rawNotes) || rawNotes.length > MAX_NOTES) {
      return fail('Backup notes are missing or too many.');
    }
    notes = [];
    const seen = new Set<string>();
    for (const raw of rawNotes) {
      if (!isPlainObject(raw)) return fail('A note in the backup is malformed.');
      if (!dateOk(raw.date)) return fail('A note in the backup has an invalid or future date.');
      if (seen.has(raw.date)) return fail('Backup contains duplicate notes for the same day.');
      seen.add(raw.date);
      const note = cleanText(raw.note ?? '', 2000);
      const recorder = cleanText(raw.recorder ?? '', 100);
      if (note === null || recorder === null) return fail('A note in the backup is malformed.');
      notes.push({ date: raw.date, note, recorder, imported: true, enteredAt: opts.nowISO });
    }
  }

  return {
    ok: true,
    data: {
      ...(units !== undefined ? { units } : {}),
      ...(records !== undefined ? { records } : {}),
      ...(notes !== undefined ? { notes } : {}),
      counts: {
        units: units?.length ?? 0,
        records: records?.length ?? 0,
        notes: notes?.length ?? 0,
      },
    },
  };
}

/* ------------------------------------------------- export signature (H3) - */

export interface ExportSignature {
  /** True only when a live PIN session backs the export. */
  signed: boolean;
  /** Name printed in the Name row (session identity, else the recorder). */
  name: string;
  /** Plain-language signature line for Excel/PDF. Never a typed claim. */
  line: string;
}

/**
 * The only authority an export may claim is a live PIN session. A free-typed
 * name is never a signature: without a session the export is labelled
 * unsigned, generated by the current recorder.
 */
export function exportSignatureLine(
  session: TempSignOff | null,
  recorder: string,
  now: Date = new Date(),
): ExportSignature {
  if (session?.signed && session.staffName.trim()) {
    const name = session.staffName.trim();
    return {
      signed: true,
      name,
      line: `Signed via PIN by ${name} at ${now.toISOString()}`,
    };
  }
  const name = recorder.trim() || 'unknown recorder';
  return {
    signed: false,
    name,
    line: `Unsigned export — generated by ${name}`,
  };
}

/* ---------------------------------------------- single-record writes (H4) - */

export interface TempWriteClassification {
  /** Value actually changes (or a new non-empty record is created). */
  changed: boolean;
  isCreate: boolean;
  isDelete: boolean;
  isBackfill: boolean;
  /** PIN sign-off (or explicit unsigned confirm when no PINs exist) needed. */
  needsGate: boolean;
  /** A late/edit reason is required. */
  needsReason: boolean;
}

/**
 * Friction only where integrity is at stake:
 * - today + new record, or today + own unsigned record edit  -> light
 * - any non-today date (backfill / history edit / future)    -> gate + reason
 * - editing/clearing a PIN-signed record, or someone else's  -> gate + reason
 */
export function classifyTempWrite(args: {
  existing: TemperatureRecord | undefined;
  date: string;
  today: string;
  newValue: string;
  recorder: string;
  sessionName?: string;
}): TempWriteClassification {
  const { existing, date, today, recorder, sessionName } = args;
  const oldValue = existing?.temperature ?? '';
  // Compare canonically so retyping 3.0 over 3 is not an "edit".
  const newValue = parseTemperature(args.newValue) ?? args.newValue.trim();
  const changed = newValue !== (parseTemperature(oldValue) ?? oldValue);
  const isCreate = !existing && newValue !== '';
  const isDelete = !!existing && oldValue !== '' && newValue === '';
  const isBackfill = date !== today;
  if (!changed) {
    return { changed, isCreate, isDelete, isBackfill, needsGate: false, needsReason: false };
  }
  const editorNames = new Set(
    [recorder.trim(), (sessionName ?? '').trim()].filter(Boolean),
  );
  const ownUnsigned =
    !!existing && !existing.signed &&
    (!existing.recorder || editorNames.has(existing.recorder.trim()));
  const light = !isBackfill && (isCreate || ownUnsigned || (!existing && newValue === ''));
  return {
    changed,
    isCreate,
    isDelete,
    isBackfill,
    needsGate: !light,
    needsReason: !light,
  };
}

export interface AppliedTempWrite {
  /** Record to store, or null when the write deletes / is a no-op. */
  record: TemperatureRecord | null;
  audit: { action: 'create' | 'edit' | 'delete'; detail: string } | null;
}

function describeOriginal(existing: TemperatureRecord): string {
  const who = existing.recorder?.trim() || 'unknown recorder';
  return existing.signed
    ? `originally recorded by ${who} (PIN-signed${existing.signedAt ? ` at ${existing.signedAt}` : ''})`
    : `originally recorded by ${who} (unsigned)`;
}

/**
 * Apply one committed temperature write. The editor's sign-off REPLACES any
 * previous signature — an altered value never keeps the original signer's
 * PIN stamp; the original recorder/signature is preserved in the audit
 * detail instead. Clearing a value deletes the record outright (audited),
 * never leaving a signed shell behind.
 */
export function applyTempWrite(args: {
  existing: TemperatureRecord | undefined;
  unitId: string;
  unitName?: string;
  date: string;
  today: string;
  value: string;
  signOff: TempSignOff;
  reason?: string;
  nowISO: string;
}): AppliedTempWrite {
  const { existing, unitId, date, today, signOff, nowISO } = args;
  const label = args.unitName?.trim() || unitId;
  const reason = args.reason?.trim();
  const value = parseTemperature(args.value);
  if (value === null) throw new Error(`Invalid temperature: ${args.value}`);
  const oldValue = existing?.temperature ?? '';
  if (value === oldValue) return { record: existing ?? null, audit: null };

  if (value === '') {
    // Audited delete — including any corrective action on the record.
    if (!existing) return { record: null, audit: null };
    return {
      record: null,
      audit: {
        action: 'delete',
        detail:
          `${label} ${date}: ${oldValue}°C deleted by ${signOff.staffName || 'Recorder'}; ` +
          `${describeOriginal(existing)}` +
          (existing.correctiveAction ? `; corrective action was: ${existing.correctiveAction}` : '') +
          (reason ? `; reason: ${reason}` : ''),
      },
    };
  }

  const base: TemperatureRecord = {
    unitId,
    date,
    temperature: value,
    ...(existing?.correctiveAction ? { correctiveAction: existing.correctiveAction } : {}),
    recorder: signOff.staffName || undefined,
    signed: signOff.signed,
    ...(signOff.signed ? { signedAt: signOff.signedAt } : {}),
    enteredAt: existing?.enteredAt ?? nowISO,
    ...(existing ? { editedAt: nowISO } : {}),
    ...(reason ? { lateReason: reason } : existing?.lateReason ? { lateReason: existing.lateReason } : {}),
  };

  if (!existing || oldValue === '') {
    const late = date !== today;
    return {
      record: base,
      audit: {
        action: 'create',
        detail:
          `${label} ${date}: ${value}°C recorded by ${signOff.staffName || 'Recorder'}` +
          (late ? ` (entered ${nowISO} for a non-today date)` : '') +
          (reason ? `; reason: ${reason}` : ''),
      },
    };
  }

  return {
    record: base,
    audit: {
      action: 'edit',
      detail:
        `${label} ${date}: ${oldValue}°C → ${value}°C by ${signOff.staffName || 'Recorder'}; ` +
        `${describeOriginal(existing)}` +
        (reason ? `; reason: ${reason}` : ''),
    },
  };
}

/* ------------------------------------------------------- bulk update (H4) - */

export interface BulkValidation {
  ok: boolean;
  error?: string;
  days: number;
  /** Records that would be created or overwritten (days × units). */
  count: number;
  temperature: string;
}

export function validateBulkUpdate(args: {
  from: string;
  to: string;
  temp: string;
  unitCount: number;
}): BulkValidation {
  const temperature = parseTemperature(args.temp);
  const days = inclusiveDayCount(args.from, args.to);
  const count = Number.isFinite(days) && days > 0 ? days * args.unitCount : 0;
  if (!isValidDateString(args.from) || !isValidDateString(args.to)) {
    return { ok: false, error: 'Choose a valid From and To date.', days: 0, count: 0, temperature: '' };
  }
  if (days < 1) {
    return { ok: false, error: 'From date must be on or before To date.', days, count: 0, temperature: '' };
  }
  if (days > BULK_MAX_DAYS) {
    return {
      ok: false,
      error: `Bulk update is capped at ${BULK_MAX_DAYS} days — this range is ${days} days. Split it into smaller ranges.`,
      days, count, temperature: '',
    };
  }
  if (args.unitCount < 1) {
    return { ok: false, error: 'No units selected.', days, count: 0, temperature: '' };
  }
  if (temperature === null || temperature === '') {
    return {
      ok: false,
      error: `Enter a temperature between ${TEMP_MIN_C}°C and ${TEMP_MAX_C}°C.`,
      days, count, temperature: '',
    };
  }
  return { ok: true, days, count, temperature };
}

export interface AppliedBulkUpdate {
  records: TemperatureRecord[];
  created: number;
  overwritten: number;
  /** Overwritten records that carried a PIN signature (now removed/replaced). */
  signaturesCleared: number;
  auditDetail: string;
}

/**
 * Apply a bulk overwrite. Every touched record is re-attributed to the
 * editor: overwritten values never retain the original signature (they are
 * signed only if the editor has a live PIN session, otherwise unsigned).
 */
export function applyBulkUpdate(args: {
  records: TemperatureRecord[];
  from: string;
  to: string;
  units: Unit[];
  temp: string;
  signOff: TempSignOff;
  reason: string;
  managerPinVerified: boolean;
  nowISO: string;
}): AppliedBulkUpdate {
  const validation = validateBulkUpdate({
    from: args.from, to: args.to, temp: args.temp, unitCount: args.units.length,
  });
  if (!validation.ok) throw new Error(validation.error);
  const dates = eachDateString(args.from, args.to);
  const next = [...args.records];
  let created = 0;
  let overwritten = 0;
  let signaturesCleared = 0;

  for (const date of dates) {
    for (const unit of args.units) {
      const i = next.findIndex((r) => r.unitId === unit.id && r.date === date);
      const existing = i >= 0 ? next[i] : undefined;
      if (existing) {
        overwritten += 1;
        if (existing.signed) signaturesCleared += 1;
      } else {
        created += 1;
      }
      const record: TemperatureRecord = {
        unitId: unit.id,
        date,
        temperature: validation.temperature,
        ...(existing?.correctiveAction ? { correctiveAction: existing.correctiveAction } : {}),
        recorder: args.signOff.staffName || undefined,
        signed: args.signOff.signed,
        ...(args.signOff.signed ? { signedAt: args.signOff.signedAt } : {}),
        enteredAt: existing?.enteredAt ?? args.nowISO,
        ...(existing ? { editedAt: args.nowISO } : {}),
        lateReason: args.reason.trim(),
      };
      if (i >= 0) next[i] = record;
      else next.push(record);
    }
  }

  const unitLabel = args.units.length === 1
    ? args.units[0].name
    : `${args.units.length} units (${args.units.map((u) => u.name).join(', ')})`;
  return {
    records: next,
    created,
    overwritten,
    signaturesCleared,
    auditDetail:
      `Bulk update ${args.from} to ${args.to} (${validation.days} day${validation.days === 1 ? '' : 's'}): ` +
      `${unitLabel} set to ${validation.temperature}°C by ${args.signOff.staffName || 'Recorder'} — ` +
      `${created} created, ${overwritten} overwritten, ${signaturesCleared} original PIN signature(s) removed; ` +
      `${args.managerPinVerified ? 'manager PIN verified' : 'no manager PIN set, explicit confirmation'}; ` +
      `reason: ${args.reason.trim()}`,
  };
}
