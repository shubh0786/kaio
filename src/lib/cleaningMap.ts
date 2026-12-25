import { load, save } from './storage';

/**
 * Cleaning visual photo map (data + persistence only; UI in
 * components/CleaningMap.tsx).
 *
 * One card per physical cleaning area, heat-coloured by how long it has
 * been since that area was last cleaned relative to its frequency:
 * green = done (comfortably inside the interval), amber = due (inside
 * the last quarter of the interval), red = overdue (past the interval,
 * or never recorded). Areas/frequencies mirror the cleaning items in
 * chompTemplate (daily-cleaning / weekly-cleaning / facility groups and
 * the closing checklist) collapsed to the eight places staff walk to.
 *
 * Storage: a single JSON object under `kaio-cleaning-map`, keyed by area
 * id, holding only the LATEST record per area. Keeping just the latest
 * before/after pair bounds localStorage use — photos are data URLs, so
 * each is capped (see MAX_CLEANING_PHOTO_CHARS) and the component
 * downscales/compresses to JPEG before handing them here; anything
 * oversized or not an image data URL is dropped (and reported), never
 * stored raw. The `kaio-` prefix means backup/restore picks the key up
 * like every other Kaio key. It is deliberately NOT in storageKeys.ts
 * yet — registering it there is a one-line follow-up for whoever wires
 * this screen into navigation.
 */

export const CLEANING_MAP_KEY = 'kaio-cleaning-map';

/**
 * Max length of a stored photo data URL (~150 KB of image once base64
 * overhead is removed). Eight areas × before+after at the cap is ~3 MB,
 * so the component compresses well under this in practice; the cap is
 * the hard guard against blowing the localStorage quota.
 */
export const MAX_CLEANING_PHOTO_CHARS = 200_000;

export type CleaningRisk = 'high' | 'medium' | 'low';
export type CleaningFrequency = 'daily' | 'weekly';
export type CleaningAreaStatus = 'done' | 'due' | 'overdue';

export interface CleaningArea {
  id: string;
  label: string;
  risk: CleaningRisk;
  frequency: CleaningFrequency;
  /** What "clean" means here, shown on the card / photo prompt. */
  hint: string;
}

/**
 * The eight areas, in walk order (cooking line → prep → cold storage →
 * floors/facilities → front of house → dry store). High-risk areas are
 * the food-contact / contamination-prone ones the UI prompts for
 * before/after photo evidence on.
 */
export const CLEANING_AREAS: CleaningArea[] = [
  { id: 'grill-hobs', label: 'Grill & Hobs', risk: 'high', frequency: 'daily', hint: 'Degreased, wiped down and switched off' },
  { id: 'benches', label: 'Benches & Prep Areas', risk: 'high', frequency: 'daily', hint: 'Cleaned and sanitised, boards and utensils done' },
  { id: 'fridges', label: 'Fridges', risk: 'high', frequency: 'weekly', hint: 'Emptied, cleaned inside and out, seals wiped' },
  { id: 'floors', label: 'Floors', risk: 'medium', frequency: 'daily', hint: 'Kitchen and café floors swept and mopped' },
  { id: 'toilets', label: 'Toilets', risk: 'high', frequency: 'daily', hint: 'Checked, cleaned and restocked' },
  { id: 'bins', label: 'Bins', risk: 'medium', frequency: 'daily', hint: 'Emptied, relined, lids wiped' },
  { id: 'coffee-machine', label: 'Coffee Machine', risk: 'high', frequency: 'daily', hint: 'Back-flushed, group heads, steam wands and milk lines cleaned' },
  { id: 'storage', label: 'Dry Storage', risk: 'low', frequency: 'weekly', hint: 'Shelves wiped and stock rotated' },
];

export function cleaningArea(id: string): CleaningArea {
  const found = CLEANING_AREAS.find((a) => a.id === id);
  if (!found) throw new Error(`Unknown cleaning area: ${id}`);
  return found;
}

/** Hours between cleans for a frequency (daily = 24, weekly = 168). */
export function frequencyIntervalHours(frequency: CleaningFrequency): number {
  return frequency === 'weekly' ? 24 * 7 : 24;
}

function toTime(value: Date | string | number): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/**
 * Heat status for an area. Pure: same inputs, same answer.
 *
 * - never cleaned / unparseable timestamp → 'overdue' (red)
 * - elapsed < 75% of the interval → 'done' (green)
 * - 75% ≤ elapsed ≤ interval → 'due' (amber, clean it this shift)
 * - elapsed > interval → 'overdue' (red)
 *
 * A future timestamp (clock skew) clamps to elapsed 0 → 'done'.
 * Daily areas cleaned at close (~4:30pm) therefore turn amber the next
 * afternoon, in time for the next close; weekly areas turn amber with
 * roughly a day and a half left.
 */
export function areaStatus(
  area: CleaningArea | string,
  lastDoneISO: string | null | undefined,
  now: Date | string | number = new Date(),
): CleaningAreaStatus {
  const resolved = typeof area === 'string' ? cleaningArea(area) : area;
  if (!lastDoneISO) return 'overdue';
  const last = toTime(lastDoneISO);
  const at = toTime(now);
  if (!Number.isFinite(last) || !Number.isFinite(at)) return 'overdue';
  const intervalMs = frequencyIntervalHours(resolved.frequency) * 60 * 60 * 1000;
  const elapsedMs = Math.max(0, at - last);
  if (elapsedMs > intervalMs) return 'overdue';
  if (elapsedMs >= intervalMs * 0.75) return 'due';
  return 'done';
}

/** Latest clean recorded for one area (only the latest is kept). */
export interface CleaningRecord {
  areaId: string;
  /** ISO timestamp the area was marked done. */
  lastDoneISO: string;
  by: string;
  /** Compressed image data URLs (see MAX_CLEANING_PHOTO_CHARS). */
  beforePhoto?: string;
  afterPhoto?: string;
}

/** Persisted shape: latest record per area id. */
export type CleaningMapState = Record<string, CleaningRecord>;

/**
 * A photo is storable only as an image data URL within the cap.
 * Returns the photo unchanged, or undefined when it must be dropped.
 */
export function capCleaningPhoto(photo: string | null | undefined): string | undefined {
  if (!photo || photo.length > MAX_CLEANING_PHOTO_CHARS) return undefined;
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(photo)) return undefined;
  return photo;
}

function sanitiseRecord(areaId: string, raw: unknown): CleaningRecord | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<CleaningRecord>;
  if (typeof r.lastDoneISO !== 'string' || !Number.isFinite(toTime(r.lastDoneISO))) return undefined;
  const beforePhoto = capCleaningPhoto(r.beforePhoto);
  const afterPhoto = capCleaningPhoto(r.afterPhoto);
  return {
    areaId,
    lastDoneISO: r.lastDoneISO,
    by: typeof r.by === 'string' ? r.by : '',
    ...(beforePhoto ? { beforePhoto } : {}),
    ...(afterPhoto ? { afterPhoto } : {}),
  };
}

/**
 * Load the map, dropping anything corrupt, unknown-area, or oversized
 * rather than trusting stored JSON (restores can carry older shapes).
 */
export function loadCleaningMap(): CleaningMapState {
  const raw = load<unknown>(CLEANING_MAP_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const state: CleaningMapState = {};
  for (const area of CLEANING_AREAS) {
    const record = sanitiseRecord(area.id, (raw as Record<string, unknown>)[area.id]);
    if (record) state[area.id] = record;
  }
  return state;
}

export interface RecordCleaningOptions {
  by: string;
  beforePhoto?: string;
  afterPhoto?: string;
  /** Override "now" (tests / back-dating); defaults to the current time. */
  atISO?: string;
}

export interface RecordCleaningResult {
  record: CleaningRecord;
  /** False when localStorage refused the write (storage warning raised). */
  saved: boolean;
  /** Photos dropped for exceeding the cap / not being image data URLs. */
  droppedPhotos: Array<'before' | 'after'>;
}

/**
 * Mark an area done now, replacing its previous record (including its
 * photos — stale evidence must not carry over to a new clean).
 * Throws on an unknown area id.
 */
export function recordCleaning(areaId: string, options: RecordCleaningOptions): RecordCleaningResult {
  const area = cleaningArea(areaId);
  const atISO =
    options.atISO && Number.isFinite(toTime(options.atISO))
      ? new Date(options.atISO).toISOString()
      : new Date().toISOString();
  const beforePhoto = capCleaningPhoto(options.beforePhoto);
  const afterPhoto = capCleaningPhoto(options.afterPhoto);
  const droppedPhotos: Array<'before' | 'after'> = [];
  if (options.beforePhoto && !beforePhoto) droppedPhotos.push('before');
  if (options.afterPhoto && !afterPhoto) droppedPhotos.push('after');

  const record: CleaningRecord = {
    areaId: area.id,
    lastDoneISO: atISO,
    by: options.by?.trim() ?? '',
    ...(beforePhoto ? { beforePhoto } : {}),
    ...(afterPhoto ? { afterPhoto } : {}),
  };
  const next: CleaningMapState = { ...loadCleaningMap(), [area.id]: record };
  const saved = save(CLEANING_MAP_KEY, next);
  return { record, saved, droppedPhotos };
}

export interface CleaningMapSummary {
  total: number;
  done: number;
  due: number;
  overdue: number;
}

/** Heat counts across all areas, for the header summary. */
export function cleaningMapSummary(
  state: CleaningMapState,
  now: Date | string | number = new Date(),
): CleaningMapSummary {
  const summary: CleaningMapSummary = { total: CLEANING_AREAS.length, done: 0, due: 0, overdue: 0 };
  for (const area of CLEANING_AREAS) {
    summary[areaStatus(area, state[area.id]?.lastDoneISO, now)] += 1;
  }
  return summary;
}

/**
 * "Last done" label for a card, e.g. `Never cleaned`,
 * `Today 4:32 pm · Shubh`, `Yesterday 4:30 pm · Ana`, `3 days ago · Ana`.
 * Day boundaries are local, matching how staff talk about shifts.
 */
export function lastDoneLabel(
  record: CleaningRecord | null | undefined,
  now: Date | string | number = new Date(),
): string {
  if (!record || !Number.isFinite(toTime(record.lastDoneISO))) return 'Never cleaned';
  const last = new Date(record.lastDoneISO);
  const at = new Date(toTime(now));
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(at) - startOfDay(last)) / (24 * 60 * 60 * 1000));
  const time = last
    .toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })
    .toLowerCase();
  const when =
    dayDiff <= 0 ? `Today ${time}` :
    dayDiff === 1 ? `Yesterday ${time}` :
    `${dayDiff} days ago`;
  return record.by ? `${when} · ${record.by}` : when;
}
