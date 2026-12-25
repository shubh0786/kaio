import type { StaffCard, StaffGroupId } from './staffGroups';

/**
 * Kaio Staff "shift" home logic — deliberately NOT a Chomp-style
 * task list. Staff see one smart next step (hero), then the rest of
 * the day ordered by time of day, so the screen answers
 * "what do I do next?" instead of "here are all the tasks".
 */

export type ShiftPhase = 'morning' | 'midday' | 'evening';

export function shiftPhase(hour: number): ShiftPhase {
  if (hour < 11) return 'morning';
  if (hour < 15) return 'midday';
  return 'evening';
}

export function shiftGreeting(hour: number, name?: string): string {
  const who = name?.trim() ? `, ${name.trim().split(/\s+/)[0]}` : '';
  switch (shiftPhase(hour)) {
    case 'morning': return `Mōrena${who} ☀️`;
    case 'midday': return `Kia ora${who} 👋`;
    case 'evening': return `Evening${who} 🌙`;
  }
}

export function shiftSubline(phase: ShiftPhase, due: number): string {
  if (due === 0) return 'All checks done — nice work, team.';
  const checks = due === 1 ? '1 check' : `${due} checks`;
  switch (phase) {
    case 'morning': return `${checks} to open the day right.`;
    case 'midday': return `${checks} left — you've got this.`;
    case 'evening': return `${checks} to close up clean.`;
  }
}

/** Smart order: what matters most at this time of day comes first. */
const PHASE_ORDER: Record<ShiftPhase, StaffGroupId[]> = {
  morning: ['opening', 'temp-checks', 'staffing', 'facility', 'daily-cleaning', 'cooking', 'cooling', 'calibration', 'weekly-cleaning', 'closing'],
  midday: ['temp-checks', 'cooking', 'cooling', 'daily-cleaning', 'facility', 'staffing', 'opening', 'calibration', 'weekly-cleaning', 'closing'],
  evening: ['closing', 'daily-cleaning', 'temp-checks', 'facility', 'weekly-cleaning', 'cooling', 'cooking', 'staffing', 'calibration', 'opening'],
};

export function orderStaffCards(cards: StaffCard[], hour: number): StaffCard[] {
  const rank = new Map(PHASE_ORDER[shiftPhase(hour)].map((id, i) => [id, i]));
  return [...cards].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

/** Sun position across the header arc, 0 (dawn) → 1 (dusk). */
export function sunArcT(hour: number, minute = 0): number {
  const t = (hour + minute / 60 - 6) / 13; // 6am → 7pm arc
  return Math.min(1, Math.max(0, t));
}

/**
 * Consecutive-day streak of days with at least one temperature record,
 * counting back from today (or yesterday, so today-not-yet-done
 * doesn't break the streak before the first check).
 */
export function recordStreak(recordDates: string[], today: string): number {
  const days = new Set(recordDates.map((d) => d.slice(0, 10)));
  const cursor = new Date(`${today}T12:00:00`);
  if (!days.has(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  for (;;) {
    const key = cursor.toISOString().slice(0, 10);
    // toISOString is UTC; rebuild local key to avoid TZ drift.
    const local = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (!days.has(local) && !days.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
    if (streak > 365) break;
  }
  return streak;
}

/** Shift progress 0–100 from done vs remaining guided items. */
export function shiftProgressPct(done: number, remaining: number): number {
  const total = done + remaining;
  if (total <= 0) return 100;
  return Math.round((done / total) * 100);
}

/**
 * Staff home has exactly two tabs: "Shift" (greeting, progress and
 * the single Start my shift hero — nothing else) and "More checks"
 * (group cards + event chips). Keeps the first page one-tap simple.
 */
export type StaffTab = 'shift' | 'more';

export const STAFF_TABS: { id: StaffTab; label: string }[] = [
  { id: 'shift', label: 'Shift' },
  { id: 'more', label: 'More checks' },
];
