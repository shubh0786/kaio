import { useMemo, useState } from 'react';
import { CalendarPlus, Pencil, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { InputField } from '../ui/InputField';
import { toast } from '../../lib/toast';
import {
  OPS_KEYS, findShiftConflicts, formatDayLabel, groupShiftsByDay, newOpsId,
  rosterHoursByStaff, sanitizeShifts, shiftHours, todayKey, validateShift,
  weekStartKey, type RosterShift,
} from '../../lib/managerOps';
import { EmptyNote, FormError, PanelCard, StaffNameInput, WeekNav } from './shared';
import { deleteOpsItem, opsAudit, useOpsList } from './opsShared';

interface ShiftForm { staffName: string; date: string; start: string; end: string; role: string; notes: string }
const blankForm = (date: string): ShiftForm => ({ staffName: '', date, start: '07:00', end: '15:00', role: '', notes: '' });

export default function RosterPanel({ recorder, staffNames }: { recorder: string; staffNames: string[] }) {
  const { items: shifts, persist, itemsRef } = useOpsList(OPS_KEYS.roster, sanitizeShifts);
  const [weekStart, setWeekStart] = useState(() => weekStartKey(todayKey()));
  const [form, setForm] = useState<ShiftForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const days = useMemo(() => groupShiftsByDay(shifts, weekStart), [shifts, weekStart]);
  const hours = useMemo(() => rosterHoursByStaff(shifts, weekStart), [shifts, weekStart]);
  const today = todayKey();

  const openAdd = (date: string) => { setEditingId(null); setError(''); setForm(blankForm(date)); };
  const openEdit = (s: RosterShift) => {
    setEditingId(s.id);
    setError('');
    setForm({ staffName: s.staffName, date: s.date, start: s.start, end: s.end, role: s.role, notes: s.notes });
  };

  const saveShift = () => {
    if (!form) return;
    const candidate: RosterShift = {
      id: editingId ?? newOpsId('shift'),
      staffName: form.staffName.trim(),
      date: form.date, start: form.start, end: form.end,
      role: form.role.trim(), notes: form.notes.trim(),
    };
    const invalid = validateShift(candidate);
    if (invalid) { setError(invalid); return; }
    const conflicts = findShiftConflicts(shifts, candidate);
    if (conflicts.length) {
      setError(`${candidate.staffName} is already rostered ${conflicts[0].start}–${conflicts[0].end} that day.`);
      return;
    }
    persist(editingId ? shifts.map((s) => (s.id === editingId ? candidate : s)) : [...shifts, candidate]);
    opsAudit(recorder, editingId ? 'edit' : 'create', candidate.id,
      `Roster shift ${editingId ? 'updated' : 'added'}: ${candidate.staffName} ${formatDayLabel(candidate.date)} ${candidate.start}–${candidate.end}`);
    toast.success(editingId ? 'Shift updated' : 'Shift added');
    setForm(null);
    setEditingId(null);
  };

  const removeShift = (s: RosterShift) => {
    if (editingId === s.id) { setForm(null); setEditingId(null); }
    deleteOpsItem({
      label: `${s.staffName} shift`,
      id: s.id,
      getItems: () => itemsRef.current,
      persist,
      recorder,
      detail: `Roster shift deleted: ${s.staffName} ${formatDayLabel(s.date)} ${s.start}–${s.end}`,
    });
  };

  return (
    <div className="space-y-4 min-w-0">
      <PanelCard title="Roster — week view" action={
        <Button icon={CalendarPlus} onClick={() => openAdd(today >= weekStart && today <= days[6].date ? today : weekStart)}>
          Add shift
        </Button>
      }>
        <WeekNav weekStart={weekStart} onChange={setWeekStart} />
        {hours.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3" aria-label="Hours this week">
            {hours.map((h) => (
              <span key={h.staffName} className="text-xs font-semibold rounded-full px-3 py-1.5 break-words"
                style={{ background: 'var(--kaio-primary-soft)', color: 'var(--kaio-primary-text)' }}>
                {h.staffName}: {h.hours}h · {h.shifts} shift{h.shifts === 1 ? '' : 's'}
              </span>
            ))}
          </div>
        )}
      </PanelCard>

      {form && (
        <PanelCard title={editingId ? 'Edit shift' : 'Add shift'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <StaffNameInput label="Staff" value={form.staffName} staffNames={staffNames}
              onChange={(v) => setForm({ ...form, staffName: v })} />
            <InputField label="Day" type="date" value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })} />
            <InputField label="Start" type="time" value={form.start}
              onChange={(e) => setForm({ ...form, start: e.target.value })} />
            <InputField label="End" type="time" value={form.end}
              helper={form.end && form.start && form.end <= form.start ? 'Finishes after midnight' : undefined}
              onChange={(e) => setForm({ ...form, end: e.target.value })} />
            <InputField label="Role (optional)" value={form.role} placeholder="Barista, kitchen, FOH…"
              onChange={(e) => setForm({ ...form, role: e.target.value })} />
            <InputField label="Notes (optional)" value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="mt-3 space-y-3">
            <FormError error={error} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveShift}>{editingId ? 'Save shift' : 'Add shift'}</Button>
              <Button variant="ghost" onClick={() => { setForm(null); setEditingId(null); }}>Cancel</Button>
            </div>
          </div>
        </PanelCard>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 min-w-0">
        {days.map(({ date, shifts: dayShifts }) => (
          <section key={date} className="kcard kcard-pad min-w-0"
            style={date === today ? { borderColor: 'var(--kaio-primary)' } : undefined}>
            <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
              <h4 className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
                {formatDayLabel(date)}{date === today ? ' · Today' : ''}
              </h4>
              <button type="button" className="kicon-btn shrink-0" aria-label={`Add shift on ${formatDayLabel(date)}`}
                onClick={() => openAdd(date)}>
                <CalendarPlus size={18} />
              </button>
            </div>
            {dayShifts.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No one rostered</p>
            ) : (
              <ul className="space-y-2">
                {dayShifts.map((s) => (
                  <li key={s.id} className="rounded-xl px-3 py-2.5 min-w-0"
                    style={{ background: 'var(--kaio-surface-muted)' }}>
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>{s.staffName}</p>
                        <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                          {s.start}–{s.end} · {shiftHours(s)}h{s.role ? ` · ${s.role}` : ''}
                        </p>
                        {s.notes && <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>{s.notes}</p>}
                      </div>
                      <div className="flex shrink-0">
                        <button type="button" className="kicon-btn" aria-label={`Edit ${s.staffName} shift`} onClick={() => openEdit(s)}>
                          <Pencil size={16} />
                        </button>
                        <button type="button" className="kicon-btn" aria-label={`Delete ${s.staffName} shift`} onClick={() => removeShift(s)}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {shifts.length === 0 && (
        <PanelCard>
          <EmptyNote>No shifts yet. Add your first shift and the week view fills in here.</EmptyNote>
        </PanelCard>
      )}
    </div>
  );
}
