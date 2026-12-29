/** "Due 16:30 · 2h 15m left" / "Overdue by 1h 5m" for a HH:MM due time today. */
export function dueTimeLabel(dueTime: string, now = new Date()): { text: string; overdue: boolean } {
  const [h, m] = dueTime.split(':').map(Number);
  const due = new Date(now); due.setHours(h, m, 0, 0);
  const diffMin = Math.round((due.getTime() - now.getTime()) / 60000);
  const fmt = (mins: number) => mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60 ? `${mins % 60}m` : ''}`.trim() : `${mins}m`;
  return diffMin >= 0
    ? { text: `Due ${dueTime} · ${fmt(diffMin)} left`, overdue: false }
    : { text: `Overdue by ${fmt(-diffMin)} · was due ${dueTime}`, overdue: true };
}
