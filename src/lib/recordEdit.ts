/**
 * Shared edit support for record modules (E1).
 *
 * Editing a record must never silently rewrite history:
 * - the record keeps its `id`, its original `createdAt` (when it has one)
 *   and every field the edit form does not know about (legacy / future
 *   fields survive an edit untouched — data compatibility);
 * - the edit is stamped `editedAt` / `editedBy` on the record itself;
 * - callers append an audit-trail `edit` entry whose detail is built with
 *   `recordEditDiff`, so the before → after values stay on record even
 *   though the list now shows the corrected value.
 *
 * Pure helpers only (no storage/React), so they are unit-testable and can
 * be shared by every module without import cycles.
 */

export interface EditedMeta {
  editedAt?: string; // ISO
  editedBy?: string;
}

const META_KEYS = new Set(['editedAt', 'editedBy']);

/**
 * Merge an edit patch over the original record. Identity fields win over
 * the patch: a form can never change a record's id or backdate its
 * creation time by editing it.
 */
export function applyRecordEdit<T extends object>(
  original: T,
  patch: Partial<T>,
  editor: string,
  nowISO: string = new Date().toISOString(),
): T & EditedMeta {
  const merged = { ...original, ...patch } as T & EditedMeta;
  const mergedRec = merged as Record<string, unknown>;
  const orig = original as Record<string, unknown>;
  if ('id' in orig) mergedRec.id = orig.id;
  if ('createdAt' in orig) mergedRec.createdAt = orig.createdAt;
  merged.editedAt = nowISO;
  merged.editedBy = editor.trim() || undefined;
  return merged;
}

/** Replace one record in a list by id, preserving list order. */
export function replaceRecordById<T extends { id: string }>(list: readonly T[], edited: T): T[] {
  return list.map((r) => (r.id === edited.id ? edited : r));
}

function displayValue(value: unknown, redact: boolean): string {
  if (redact) return value ? '(changed)' : '(cleared)';
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') {
    // Photos / data URLs must never land in the audit trail.
    if (value.startsWith('data:')) return '(photo)';
    return value.length > 80 ? `${value.slice(0, 79)}…` : value;
  }
  if (typeof value === 'number') return String(value);
  const json = JSON.stringify(value) ?? '';
  return json.length > 80 ? `${json.slice(0, 79)}…` : json;
}

export interface RecordEditDiffOptions {
  /** Human labels per field; unlabelled fields use their key name. */
  labels?: Record<string, string>;
  /** Fields never mentioned (e.g. photo data, internal flags). */
  exclude?: readonly string[];
  /** Fields mentioned by name only, values withheld (contact details). */
  redact?: readonly string[];
}

/**
 * "date: 2026-12-28 → 2026-12-29; task: … → …" for the audit detail.
 * Returns 'no fields changed' when the edit was a no-op save, so the
 * audit entry still says exactly what happened.
 */
export function recordEditDiff<T extends object>(
  before: T,
  after: T,
  opts: RecordEditDiffOptions = {},
): string {
  const exclude = new Set([...(opts.exclude ?? []), ...META_KEYS, 'id', 'createdAt']);
  const redact = new Set(opts.redact ?? []);
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !exclude.has(k));
  const parts: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(b[key] ?? null) === JSON.stringify(a[key] ?? null)) continue;
    const label = opts.labels?.[key] ?? key;
    parts.push(redact.has(key)
      ? `${label} updated`
      : `${label}: ${displayValue(b[key], false)} → ${displayValue(a[key], false)}`);
  }
  return parts.length ? parts.join('; ') : 'no fields changed';
}

/** One-line "Edited by X · date" suffix for record cards, or ''. */
export function editedLabel(record: EditedMeta | null | undefined): string {
  if (!record?.editedAt) return '';
  const who = record.editedBy?.trim();
  return `Edited${who ? ` by ${who}` : ''} · ${record.editedAt.slice(0, 10)}`;
}
