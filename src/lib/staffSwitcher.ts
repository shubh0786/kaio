/**
 * Shift staff switcher data (E2): who is recording on this device.
 *
 * The list comes from `cafe-staff-list` (the same records the Staff
 * module manages). Parsing is defensive — legacy rows may miss fields,
 * carry archived/inactive flags from other tools, or duplicate a person —
 * and preserves list order so the café's own ordering is what staff see.
 *
 * Switching the recorder is attribution, not authentication: when PIN
 * login is on, the PIN session decides identity and the switcher locks
 * to the PIN pad instead of impersonating (see StaffSwitcher.tsx).
 */

export interface SwitchableStaff {
  id: string;
  name: string;
  position?: string;
  isManager?: boolean;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const INACTIVE_FLAGS = ['archived', 'inactive', 'deleted', 'left', 'disabled'] as const;

/** Parse the raw cafe-staff-list value into switchable people. */
export function parseStaffList(raw: unknown): SwitchableStaff[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const out: SwitchableStaff[] = [];
  for (const row of raw) {
    if (!isPlainObject(row)) continue;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name) continue;
    if (INACTIVE_FLAGS.some((f) => row[f] === true)) continue;
    if (row.active === false) continue;
    const id = typeof row.id === 'string' && row.id.trim() ? row.id : `name:${name.toLowerCase()}`;
    const nameKey = name.toLowerCase();
    if (seenIds.has(id) || seenNames.has(nameKey)) continue;
    seenIds.add(id);
    seenNames.add(nameKey);
    out.push({
      id,
      name,
      ...(typeof row.position === 'string' && row.position.trim()
        ? { position: row.position.trim() }
        : {}),
      ...(row.isManager === true ? { isManager: true } : {}),
    });
  }
  return out;
}

/** True when this person is the current recorder (name match, forgiving). */
export function isCurrentRecorder(person: SwitchableStaff, recorder: string): boolean {
  return person.name.trim().toLowerCase() === recorder.trim().toLowerCase() && recorder.trim() !== '';
}

/** Avatar initials: first + last word, or first two letters. */
export function staffInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Short label for the header chip: first name, or a prompt to pick. */
export function recorderChipLabel(recorder: string): string {
  const first = recorder.trim().split(/\s+/)[0];
  return first || 'Who’s on?';
}
