import { useCallback, useEffect, useMemo, useState } from 'react';
import { load, save, isDemoMode } from '../lib/storage';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { summarizeOverdue } from '../lib/reminders';
import { OverdueReminderBanner } from './OverdueReminders';
import { toast } from '../lib/toast';
import { useSheetA11y } from './useSheetA11y';
import { missedTaskCompletion } from '../lib/mpiRecords';
import { staffRestricted } from '../lib/roles';
import { pinSessionSignOff } from '../lib/pinAuth';

const KEY = STORAGE_KEYS.missedTasks;

export interface MissedTaskRow {
  id: string;
  name: string;
  due: string;
}

export interface MissedCategory {
  id: string;
  name: string;
  tasks: MissedTaskRow[];
}

interface DiaryMove {
  taskId: string;
  categoryId: string;
  performedDate: string;
  /** Legacy diary note; new moves mirror managerReason here. */
  note: string;
  /** Manager's reason for the missed/late check (new moves). */
  managerReason?: string;
  /** Performed after the due date. */
  late?: boolean;
  /** Entered after the due date, even if performed on it. */
  lateEntry?: boolean;
  completedBy?: string;
  movedAt: string;
}

const DIARY_MOVES_KEY = STORAGE_KEYS.diaryMoves;

function defaultData(): MissedCategory[] {
  return [
    {
      id: 'pest',
      name: 'Daily Pest Control',
      tasks: [{ id: 'pest-1', name: 'Daily Pest Control', due: '2026-04-01T05:00:00' }],
    },
    {
      id: 'fridge',
      name: 'Fridge Temperatures',
      tasks: [
        { id: 'f1', name: 'Walk-in chiller', due: '2026-04-01T06:00:00' },
        { id: 'f2', name: 'Display fridge 1', due: '2026-04-01T06:00:00' },
        { id: 'f3', name: 'Display fridge 2', due: '2026-04-01T06:00:00' },
        { id: 'f4', name: 'Prep fridge', due: '2026-04-01T06:00:00' },
        { id: 'f5', name: 'Sandwich unit', due: '2026-04-01T06:00:00' },
      ],
    },
    {
      id: 'clean',
      name: 'Daily Cleaning',
      tasks: [
        { id: 'c1', name: 'Scone & Muffin mixes ready', due: '2026-04-01T05:00:00' },
        { id: 'c2', name: 'Tea Towels stored', due: '2026-04-01T05:00:00' },
        { id: 'c3', name: 'Fridges & Work Benches', due: '2026-04-01T05:00:00' },
      ],
    },
    {
      id: 'freezer',
      name: 'Freezer Temperatures',
      tasks: [
        { id: 'z1', name: 'Chest freezer', due: '2026-04-01T07:00:00' },
        { id: 'z2', name: 'Ice cream freezer', due: '2026-04-01T07:00:00' },
        { id: 'z3', name: 'Stock freezer', due: '2026-04-01T07:00:00' },
      ],
    },
  ];
}

type Props = { onClose: () => void };

export default function MissedTasksAlerts({ onClose }: Props) {
  const [categories, setCategories] = useState<MissedCategory[]>(() => {
    const d = load<MissedCategory[] | null>(KEY, null);
    if (d?.length) return d;
    return isDemoMode() ? defaultData() : [];
  });
  const [open, setOpen] = useState<Record<string, boolean>>({ pest: true });
  const [modal, setModal] = useState<{ cat: MissedCategory; task: MissedTaskRow } | null>(null);
  const [performedDate, setPerformedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [managerReason, setManagerReason] = useState('');
  const [moveError, setMoveError] = useState('');
  const modalProps = useSheetA11y(modal !== null, () => setModal(null));

  const persist = useCallback((next: MissedCategory[]) => {
    setCategories(next);
    save(KEY, next);
  }, []);

  const totalMissed = useMemo(
    () => categories.reduce((n, c) => n + c.tasks.length, 0),
    [categories],
  );

  // Escalation banner + local reminder opt-in, driven by this screen's data
  // so moving a task to the diary updates it straight away. Re-check each
  // minute: severity also rises as missed checks age while the app is open.
  const [, setMinuteTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMinuteTick((t) => t + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const overdueSummary = summarizeOverdue({
    missedDueAts: categories.flatMap((c) => c.tasks.map((t) => Date.parse(t.due))),
    overdueToday: 0,
    dueToday: 0,
  });

  const moveToDiary = () => {
    if (!modal) return;
    const movedAt = new Date().toISOString();
    const gate = missedTaskCompletion({
      due: modal.task.due,
      performedDate,
      managerReason,
      isManager: !staffRestricted(),
      enteredAt: movedAt,
    });
    if (typeof gate === 'string') { setMoveError(gate); return; }
    setMoveError('');
    const moves = load<DiaryMove[]>(DIARY_MOVES_KEY, []);
    moves.push({
      taskId: modal.task.id,
      categoryId: modal.cat.id,
      performedDate,
      note: managerReason.trim(),
      managerReason: managerReason.trim(),
      late: gate.late,
      lateEntry: gate.lateEntry,
      completedBy: pinSessionSignOff()?.staffName ?? '',
      movedAt,
    });
    save(DIARY_MOVES_KEY, moves);

    const nextCats = categories
      .map((c) => {
        if (c.id !== modal.cat.id) return c;
        return { ...c, tasks: c.tasks.filter((t) => t.id !== modal.task.id) };
      })
      .filter((c) => c.tasks.length > 0);
    persist(nextCats);

    // Shared toast viewport (bottom-centre, above this full-screen view)
    // replaces the old local top-right toast stack; message unchanged.
    toast.success(
      `Task moved to diary — Task '${modal.task.name}' has been moved to your diary${gate.late || gate.lateEntry ? ' (flagged late)' : ''}`,
      { duration: 4500 },
    );
    setModal(null);
    setManagerReason('');
  };

  const toggle = (id: string) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  return (
    <div className="fixed inset-0 z-[100] flex flex-col" style={{ background: '#0f1419', color: '#e8eaee' }}>
      <header className="flex items-center justify-between px-4 py-3 border-b shrink-0" style={{ borderColor: '#2c3642' }}>
        <div>
          <p className="text-[10px] uppercase tracking-wide opacity-60">Kaio records</p>
          <h1 className="text-lg font-bold">Missed Tasks</h1>
        </div>
        <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-white/5" aria-label="Close">
          <X size={20} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-4xl mx-auto w-full">
        <p className="text-xs opacity-70 mb-2">Showing expired tasks / missed entries from all categories</p>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <p className="text-xl font-bold">{format(new Date(), 'EEEE d MMMM')}</p>
            <p className="text-sm opacity-80 mt-1">Total daily missed tasks: {totalMissed}</p>
            <p className="text-sm opacity-80">Total daily missed categories: {categories.length}</p>
          </div>
          <button
            type="button"
            className="text-sm px-3 py-2 rounded-lg border font-medium"
            style={{ borderColor: '#38bdf8', color: '#38bdf8' }}
          >
            Mark venue as closed for this day
          </button>
        </div>

        <OverdueReminderBanner summary={overdueSummary} onDark />

        <div className="rounded-lg border overflow-hidden" style={{ borderColor: '#2c3642', background: '#1c242d' }}>
          <div className="grid grid-cols-[48px_1fr_100px] gap-2 text-xs font-semibold uppercase tracking-wide opacity-60 px-3 py-2 border-b" style={{ borderColor: '#2c3642' }}>
            <span>Expand</span>
            <span>Category</span>
            <span className="text-right">Missed</span>
          </div>
          {categories.map((cat) => {
            const expanded = open[cat.id];
            return (
              <div key={cat.id} style={{ borderBottom: '1px solid #2c3642' }}>
                <button
                  type="button"
                  onClick={() => toggle(cat.id)}
                  className="w-full grid grid-cols-[48px_1fr_100px] gap-2 items-center px-3 py-3 text-left text-sm hover:bg-white/5"
                >
                  <span>{expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
                  <span>{cat.name}</span>
                  <span className="text-right">{cat.tasks.length}</span>
                </button>
                {expanded && (
                  <div className="px-3 pb-3 pl-12">
                    <div className="rounded-md overflow-hidden border text-xs" style={{ borderColor: '#2c3642' }}>
                      <div className="grid grid-cols-[1fr_140px_140px] gap-2 px-2 py-1.5 opacity-60 font-semibold" style={{ background: '#131920' }}>
                        <span>Task</span>
                        <span>Due</span>
                        <span className="text-right">Action</span>
                      </div>
                      {cat.tasks.map((t) => (
                        <div
                          key={t.id}
                          className="grid grid-cols-[1fr_140px_140px] gap-2 px-2 py-2 items-center border-t"
                          style={{ borderColor: '#2c3642' }}
                        >
                          <span>{t.name}</span>
                          <span className="opacity-80">
                            {format(new Date(t.due), 'dd/MM/yyyy')} @ {format(new Date(t.due), 'h:mm a').toLowerCase()}
                          </span>
                          <span className="text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setModal({ cat, task: t });
                                setPerformedDate(format(new Date(), 'yyyy-MM-dd'));
                                setManagerReason('');
                                setMoveError('');
                              }}
                              className="font-medium"
                              style={{ color: '#38bdf8' }}
                            >
                              Move task to diary
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {modal && (
        <>
          <div className="absolute inset-0 z-[110] bg-black/60" onClick={() => setModal(null)} aria-hidden />
          <div
            className="absolute left-1/2 top-[12%] z-[120] w-[min(100%,400px)] -translate-x-1/2 rounded-xl border p-5 shadow-xl"
            style={{ background: '#1c242d', borderColor: '#2c3642' }}
            {...modalProps}
            aria-label={`Move ${modal.task.name} to diary`}
          >
            <div className="flex justify-between items-start mb-2">
              <div>
                <h3 className="text-base font-bold">{modal.task.name}</h3>
                <p className="text-xs opacity-60 mt-1">Task due: {modal.task.due ? format(parseISO(modal.task.due), 'EEEE d MMMM') : 'Today'}</p>
              </div>
              <button type="button" onClick={() => setModal(null)} className="p-1 opacity-60" aria-label="Close"><X size={18} /></button>
            </div>
            <label className="block text-xs font-semibold mt-4 mb-1">Select the date the task was performed</label>
            <input
              type="date"
              value={performedDate}
              onChange={(e) => setPerformedDate(e.target.value)}
              className="w-full rounded-lg px-3 py-2 text-sm mb-4"
              style={{ background: '#131920', border: '1px solid #2c3642', color: '#e8eaee' }}
            />
            <label className="block text-xs font-semibold mb-1">Manager reason *</label>
            <textarea
              value={managerReason}
              onChange={(e) => { setManagerReason(e.target.value); setMoveError(''); }}
              rows={3}
              placeholder="Why was this check missed or completed late? (manager only)"
              className="w-full rounded-lg px-3 py-2 text-sm resize-y"
              style={{ background: '#131920', border: '1px solid #2c3642', color: '#e8eaee' }}
            />
            <p className="text-xs mt-2" style={{ color: '#f59e0b' }}>
              This completion will be flagged late{performedDate > modal.task.due.slice(0, 10) ? ' (performed after the due date)' : ' entry'} on the diary record.
            </p>
            {moveError && (
              <p role="alert" className="text-xs mt-2" style={{ color: '#ef4444' }}>{moveError}</p>
            )}
            <button
              type="button"
              onClick={moveToDiary}
              className="w-full mt-4 py-3 rounded-lg font-bold text-black"
              style={{ background: '#f97316' }}
            >
              Move task to diary
            </button>
          </div>
        </>
      )}

    </div>
  );
}
