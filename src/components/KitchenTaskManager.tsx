import { useMemo, useState } from 'react';
import { load, save, isDemoMode } from '../lib/storage';
import {
  ChevronDown, ChevronRight, Calendar, CheckCheck, X, Folder, UtensilsCrossed,
} from 'lucide-react';
import { format } from 'date-fns';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { useSheetA11y } from './useSheetA11y';
import { invalidDateLabel, parseValidDate } from '../lib/openingDays';

const KEY = STORAGE_KEYS.kitchenTasks;

export type KitchenGroupId = 'food' | 'equipment' | 'team' | 'facility';

export interface KitchenTask {
  id: string;
  folderId: string;
  name: string;
  methodLines: string[];
  frequencyLabel: string;
  nextOccurrence: string;
  proveDone: number;
  proveTotal: number;
  archived?: boolean;
  diary?: { at: string; note: string }[];
}

export interface KitchenFolder {
  id: string;
  groupId: KitchenGroupId;
  name: string;
}

interface Store {
  groups: { id: KitchenGroupId; label: string }[];
  folders: KitchenFolder[];
  tasks: KitchenTask[];
}

const DEFAULT_STORE: Store = {
  groups: [
    { id: 'food', label: 'Food' },
    { id: 'equipment', label: 'Equipment' },
    { id: 'team', label: 'Team' },
    { id: 'facility', label: 'Facility' },
  ],
  folders: [
    { id: 'f-cool', groupId: 'food', name: 'Cooling Hot Food' },
    { id: 'f-meat', groupId: 'food', name: 'Meat or Poultry Temperatures' },
    { id: 'f-reheat', groupId: 'food', name: 'Reheating Food' },
    { id: 'f-eq', groupId: 'equipment', name: 'General' },
    { id: 'f-team', groupId: 'team', name: 'Training' },
    { id: 'f-fac', groupId: 'facility', name: 'General' },
  ],
  tasks: [
    {
      id: 't1',
      folderId: 'f-cool',
      name: 'Sausage Rolls (example)',
      methodLines: [
        'Cool from 60°C to 21°C within 2 hours, then to 5°C within 4 hours.',
        'Record temperatures in Kaio as you go.',
      ],
      frequencyLabel: 'Weekly (Thursday)',
      nextOccurrence: '2026-04-16T00:00:00',
      proveDone: 3,
      proveTotal: 3,
    },
    {
      id: 't2',
      folderId: 'f-cool',
      name: 'Quiche (example)',
      methodLines: ['Cool rapidly using shallow trays.', 'Probe thickest part.'],
      frequencyLabel: 'Weekly (Thursday)',
      nextOccurrence: '2026-04-16T00:00:00',
      proveDone: 1,
      proveTotal: 3,
    },
    {
      id: 't3',
      folderId: 'f-meat',
      name: 'Sausage (example).',
      methodLines: [
        'Fry sausage until golden, place in oven for 4mins.',
        'Cook sausages thoroughly until the internal temperature reaches at least 75°C throughout.',
        'Checking with a calibrated probe thermometer in the thickest part of the product',
      ],
      frequencyLabel: 'Weekly (Thursday)',
      nextOccurrence: '2026-04-16T00:00:00',
      proveDone: 3,
      proveTotal: 3,
    },
    {
      id: 't4',
      folderId: 'f-meat',
      name: 'Fried Chicken Burger (example).',
      methodLines: ['Cook to 75°C core.', 'Rest before serve.'],
      frequencyLabel: 'Weekly (Thursday)',
      nextOccurrence: '2026-04-16T00:00:00',
      proveDone: 2,
      proveTotal: 3,
    },
  ],
};

const EMPTY_STORE: Store = {
  groups: DEFAULT_STORE.groups,
  folders: DEFAULT_STORE.folders,
  tasks: [],
};

const BG = '#0f0f0f';
const CARD = '#1e1e1e';
const ORANGE = '#f97316';
const BLUE = '#38bdf8';

type Props = { onClose: () => void };

export default function KitchenTaskManager({ onClose }: Props) {
  const [store, setStore] = useState<Store>(() => {
    const s = load<Store | null>(KEY, null);
    if (s && Array.isArray(s.tasks) && s.groups?.length && s.folders?.length) return s;
    // K11: a real venue gets usable empty categories, never demo tasks.
    // Existing tasks (if any) are preserved while categories are repaired.
    const seed: Store = isDemoMode()
      ? DEFAULT_STORE
      : { ...EMPTY_STORE, tasks: Array.isArray(s?.tasks) ? s.tasks : [] };
    save(KEY, seed);
    return seed;
  });
  const [openGroups, setOpenGroups] = useState<Record<KitchenGroupId, boolean>>({
    food: true, equipment: false, team: false, facility: false,
  });
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({
    'f-cool': true, 'f-meat': true, 'f-reheat': false, 'f-eq': false, 'f-team': false, 'f-fac': false,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState('');
  const [showDiary, setShowDiary] = useState(false);
  const [diaryNote, setDiaryNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editMethod, setEditMethod] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);
  const wizardProps = useSheetA11y(wizardOpen, () => setWizardOpen(false));
  const [wStep, setWStep] = useState(1);
  const [wGroup, setWGroup] = useState<KitchenGroupId>('food');
  const [wFolder, setWFolder] = useState('');
  const [wTemplate, setWTemplate] = useState('weekly-meat');
  const [wName, setWName] = useState('');
  const [wMethod, setWMethod] = useState('');
  const [wFrequency, setWFrequency] = useState('Weekly');

  const selected = useMemo(() => store.tasks.find((t) => t.id === selectedId) || null, [store.tasks, selectedId]);

  const foldersInGroup = (g: KitchenGroupId) => store.folders.filter((f) => f.groupId === g);

  const toggleGroup = (g: KitchenGroupId) =>
    setOpenGroups((o) => ({ ...o, [g]: !o[g] }));

  const toggleFolder = (id: string) =>
    setOpenFolders((o) => ({ ...o, [id]: !o[id] }));

  const persistStore = (next: Store): boolean => {
    if (!save(KEY, next)) {
      setTaskError('Not saved — device storage could not be written. Your task is still here; free up space and try again.');
      return false;
    }
    setTaskError('');
    setStore(next);
    return true;
  };

  const addTaskFromWizard = () => {
    const folder = store.folders.find((f) => f.id === wFolder) || store.folders.find((f) => f.groupId === wGroup);
    if (!folder) { setTaskError('Choose a category folder first.'); return; }
    const templates: Record<string, Partial<KitchenTask>> = {
      'weekly-meat': { name: 'New meat batch test', methodLines: ['Cook to 75°C core.', 'Probe thickest part.', 'Record in Kaio.'], proveTotal: 3, proveDone: 0 },
      'every-meat': { name: 'Every batch test', methodLines: ['Check each batch to 75°C.', 'Log batch ID.'], proveTotal: 3, proveDone: 0 },
      custom: { name: 'New kitchen task', methodLines: [], proveTotal: 3, proveDone: 0 },
    };
    const base = templates[wTemplate] || templates['weekly-meat'];
    const task: KitchenTask = {
      id: crypto.randomUUID(),
      folderId: folder.id,
      name: wName.trim() || base.name || 'New task',
      methodLines: wMethod.trim() ? wMethod.split('\n').map((x) => x.trim()).filter(Boolean) : (base.methodLines || []),
      frequencyLabel: wFrequency.trim() || 'Weekly',
      nextOccurrence: new Date().toISOString(),
      proveDone: base.proveDone ?? 0,
      proveTotal: base.proveTotal ?? 3,
      diary: [],
    };
    if (!persistStore({ ...store, tasks: [...store.tasks, task] })) return;
    setSelectedId(task.id);
    setWizardOpen(false);
    setWStep(1); setWName(''); setWMethod('');
  };

  const saveEdit = () => {
    if (!selected || !editName.trim()) { setTaskError('Task name cannot be blank.'); return; }
    const next = { ...store, tasks: store.tasks.map((t) => t.id === selected.id ? { ...t, name: editName.trim(), methodLines: editMethod.split('\n').map((x) => x.trim()).filter(Boolean) } : t) };
    if (persistStore(next)) setEditing(false);
  };

  const archiveSelected = () => {
    if (!selected) return;
    const next = { ...store, tasks: store.tasks.map((t) => t.id === selected.id ? { ...t, archived: true } : t) };
    if (persistStore(next)) { setSelectedId(null); setShowDiary(false); }
  };

  const addDiaryEntry = () => {
    if (!selected || !diaryNote.trim()) return;
    const next = { ...store, tasks: store.tasks.map((t) => t.id === selected.id ? { ...t, diary: [{ at: new Date().toISOString(), note: diaryNote.trim() }, ...(t.diary ?? [])] } : t) };
    if (persistStore(next)) setDiaryNote('');
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col w-full max-w-full overflow-hidden pb-[env(safe-area-inset-bottom,0px)]" style={{ background: BG, color: '#e5e5e5' }}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b shrink-0 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]" style={{ borderColor: '#2a2a2a' }}>
        <h1 className="text-sm font-bold tracking-wide truncate min-w-0" style={{ color: ORANGE }}>Kitchen App</h1>
        <button type="button" onClick={onClose} className="w-11 h-11 shrink-0 grid place-items-center rounded-lg hover:bg-white/5" aria-label="Close">
          <X size={20} />
        </button>
      </header>

      <div className="flex flex-col md:flex-row flex-1 min-h-0 min-w-0">
        <aside className="w-full md:w-[280px] max-h-[42dvh] md:max-h-none shrink-0 border-b md:border-b-0 md:border-r flex flex-col min-h-0 min-w-0" style={{ borderColor: '#2a2a2a', background: '#0a0a0a' }}>
          <button
            type="button"
            onClick={() => { setWizardOpen(true); setWStep(1); setWGroup('food'); setWFolder(foldersInGroup('food')[0]?.id || ''); }}
            className="m-3 min-h-[48px] py-3 px-3 rounded-lg text-sm font-bold text-black shrink-0"
            style={{ background: ORANGE }}
          >
            Add a new task
          </button>
          <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 pb-4 text-[13px]">
            {store.groups.map((g) => {
              const fds = foldersInGroup(g.id);
              const open = openGroups[g.id];
              return (
                <div key={g.id} className="mb-1">
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className="w-full min-h-[44px] flex items-center gap-2 px-2 py-2 rounded-md hover:bg-white/5 text-left"
                  >
                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <UtensilsCrossed size={14} className="opacity-70" />
                    <span className="font-semibold flex-1 min-w-0 truncate">{g.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded opacity-80 shrink-0" style={{ background: '#1e3a5f', color: BLUE }}>{g.label}</span>
                  </button>
                  {open && (
                    <div className="ml-2 sm:ml-4 pl-2 border-l border-white/10">
                      {fds.map((fd) => {
                        const tasks = store.tasks.filter((t) => t.folderId === fd.id && !t.archived);
                        const fo = openFolders[fd.id];
                        return (
                          <div key={fd.id}>
                            <button
                              type="button"
                              onClick={() => toggleFolder(fd.id)}
                              className="w-full min-h-[44px] flex items-center gap-2 py-1.5 text-left opacity-90"
                            >
                              {fo ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              <Folder size={14} className="opacity-60" />
                              <span className="min-w-0 break-words">{fd.name}</span>
                            </button>
                            {fo && (
                              <ul className="ml-3 sm:ml-6 mb-2 space-y-0.5">
                                {tasks.map((t) => {
                                  const active = t.id === selectedId;
                                  return (
                                    <li key={t.id}>
                                      <button
                                        type="button"
                                        onClick={() => setSelectedId(t.id)}
                                        className="w-full min-h-[44px] text-left py-1.5 px-2 rounded flex items-center gap-2"
                                        style={
                                          active
                                            ? { background: '#2d2419', color: ORANGE }
                                            : { color: '#ddd' }
                                        }
                                      >
                                        <Calendar size={12} className="shrink-0 opacity-70" />
                                        <span className="truncate min-w-0">{t.name}</span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        <main className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain p-3 sm:p-4 md:p-6">
          {taskError && <p role="alert" className="text-sm font-semibold mb-3" style={{ color: '#fca5a5' }}>{taskError}</p>}
          {!selected ? (
            <div className="max-w-2xl rounded-xl p-5 border" style={{ background: CARD, borderColor: '#333' }}>
              <h2 className="text-lg font-bold text-white mb-2">Create your first task</h2>
              <p className="text-sm opacity-80 mb-4">Categories are ready. Add a task, then edit it, add diary notes, or archive it here. No demo tasks are added to a real venue.</p>
              <button type="button" onClick={() => { setWizardOpen(true); setWStep(1); }} className="min-h-[48px] px-5 rounded-lg text-sm font-bold text-black" style={{ background: ORANGE }}>Add a new task</button>
            </div>
          ) : (
            <div className="max-w-2xl w-full rounded-xl p-4 sm:p-5 border" style={{ background: CARD, borderColor: '#333' }}>
              <h2 className="text-lg font-bold text-white mb-1 break-words">{selected.name}</h2>
              <p className="text-xs opacity-70 mb-1">
                Category: {store.folders.find((f) => f.id === selected.folderId)?.name}
              </p>
              <p className="text-xs opacity-70 mb-4">
                Group: {store.groups.find((g) => g.id === store.folders.find((f) => f.id === selected.folderId)?.groupId)?.label}
              </p>
              <div className="flex flex-wrap gap-2 mb-4">
                <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border" style={{ borderColor: BLUE, color: BLUE }}>
                  <Calendar size={12} /> Scheduled
                </span>
                <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border" style={{ borderColor: BLUE, color: BLUE }}>
                  <CheckCheck size={12} /> Prove your method — {selected.proveDone} / {selected.proveTotal}
                </span>
              </div>
              <p className="text-sm opacity-80 mb-1">Frequency: {selected.frequencyLabel}</p>
              <p className="text-sm opacity-80 mb-6">
                Next occurrence:{' '}
                {(() => {
                  const d = parseValidDate(selected.nextOccurrence);
                  return d ? `${format(d, 'dd/MM/yyyy')} @ 12:00am` : invalidDateLabel(selected.nextOccurrence);
                })()}
              </p>
              <p className="text-sm font-semibold text-white mb-2">Method:</p>
              <ul className="text-sm opacity-90 list-disc pl-5 space-y-1">
                {selected.methodLines.map((line, i) => (
                  <li key={i} className="break-words">{line}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-x-2 gap-y-1 mt-8 text-sm">
                <button type="button" onClick={() => { setEditName(selected.name); setEditMethod(selected.methodLines.join('\n')); setEditing((v) => !v); }} aria-expanded={editing} className="font-medium min-h-[44px] px-2" style={{ color: BLUE }}>Edit task</button>
                <button type="button" onClick={() => setShowDiary((v) => !v)} aria-expanded={showDiary} className="font-medium min-h-[44px] px-2" style={{ color: BLUE }}>View diary</button>
                <button type="button" onClick={archiveSelected} className="font-medium opacity-80 min-h-[44px] px-2">Archive</button>
              </div>
              {editing && (
                <div className="mt-4 space-y-3">
                  <label className="block text-sm font-semibold text-white">Task name
                    <input value={editName} onChange={(e) => setEditName(e.target.value)} className="mt-1 w-full min-h-[48px] rounded-lg px-3 bg-zinc-800 border border-zinc-600 text-white" />
                  </label>
                  <label className="block text-sm font-semibold text-white">Method (one step per line)
                    <textarea value={editMethod} onChange={(e) => setEditMethod(e.target.value)} rows={4} className="mt-1 w-full rounded-lg px-3 py-2 bg-zinc-800 border border-zinc-600 text-white" />
                  </label>
                  <button type="button" onClick={saveEdit} className="min-h-[48px] px-5 rounded-lg text-sm font-bold text-black" style={{ background: ORANGE }}>Save task</button>
                </div>
              )}
              {showDiary && (
                <div className="mt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white">Task diary</h3>
                  {(selected.diary ?? []).length === 0 ? <p className="text-sm opacity-70">No diary entries yet.</p> : (
                    <ul className="space-y-2">{(selected.diary ?? []).map((d, i) => <li key={`${d.at}-${i}`} className="text-sm opacity-90"><span className="opacity-60">{format(new Date(d.at), 'dd/MM/yyyy HH:mm')}</span> — {d.note}</li>)}</ul>
                  )}
                  <label className="block text-sm font-semibold text-white">Add diary note
                    <textarea value={diaryNote} onChange={(e) => setDiaryNote(e.target.value)} rows={2} className="mt-1 w-full rounded-lg px-3 py-2 bg-zinc-800 border border-zinc-600 text-white" />
                  </label>
                  <button type="button" onClick={addDiaryEntry} disabled={!diaryNote.trim()} className="min-h-[48px] px-5 rounded-lg text-sm font-bold text-black disabled:opacity-50" style={{ background: ORANGE }}>Add diary entry</button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {wizardOpen && (
        <>
          <div className="absolute inset-0 z-[110] bg-black/70" onClick={() => setWizardOpen(false)} aria-hidden />
          <div
            className="absolute left-1/2 top-1/2 z-[120] w-[min(calc(100vw-24px),420px)] max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain -translate-x-1/2 -translate-y-1/2 rounded-xl border p-4 sm:p-5 shadow-xl"
            style={{ background: '#1a1a1a', borderColor: '#333' }}
            {...wizardProps}
            aria-label="Add a new task"
          >
            <div className="flex justify-between items-start mb-2">
              <div>
                <h3 className="text-base font-bold text-white">Add a new task</h3>
                <p className="text-xs opacity-60 mt-1">Make a new task that will show on your Kitchen App</p>
              </div>
              <button type="button" onClick={() => setWizardOpen(false)} className="w-11 h-11 shrink-0 grid place-items-center opacity-60" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="flex items-center justify-between gap-1 my-5 text-[10px] font-semibold">
              {[
                { step: 1, label: 'Food' },
                { step: 2, label: 'Meat or Poultry Temperatures' },
                { step: 3, label: 'Select a Template' },
              ].map((s, i) => (
                <div key={s.step} className="flex items-center flex-1">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold"
                    style={{ background: wStep >= s.step ? ORANGE : '#444' }}
                  >
                    {s.step}
                  </div>
                  {i < 2 && <div className="flex-1 h-0.5 mx-1" style={{ background: wStep > s.step ? ORANGE : '#444' }} />}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-center opacity-70 mb-3">
              {wStep === 1 && 'Choose group'}
              {wStep === 2 && 'Choose folder'}
              {wStep === 3 && 'Choose a template to get started, you can tweak the settings later'}
            </p>
            {wStep === 1 && (
              <select
                value={wGroup}
                onChange={(e) => {
                  const g = e.target.value as KitchenGroupId;
                  setWGroup(g);
                  const f = foldersInGroup(g)[0];
                  setWFolder(f?.id || '');
                }}
                aria-label="Task group" className="w-full min-w-0 min-h-[48px] rounded-lg px-3 py-2 text-base sm:text-sm bg-zinc-800 border border-zinc-600 text-white"
              >
                {store.groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.label}</option>
                ))}
              </select>
            )}
            {wStep === 2 && (
              <select
                value={wFolder}
                onChange={(e) => setWFolder(e.target.value)}
                aria-label="Task folder" className="w-full min-w-0 min-h-[48px] rounded-lg px-3 py-2 text-base sm:text-sm bg-zinc-800 border border-zinc-600 text-white"
              >
                {foldersInGroup(wGroup).map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            )}
            {wStep === 3 && (
              <div className="relative">
                <select
                  value={wTemplate}
                  onChange={(e) => setWTemplate(e.target.value)}
                  aria-label="Task template" className="w-full min-w-0 min-h-[48px] rounded-lg pl-3 pr-10 py-2 text-base sm:text-sm bg-zinc-800 border border-zinc-600 text-white appearance-none"
                >
                  <option value="weekly-meat">Meat or Poultry Temperatures — Weekly Batch Test</option>
                  <option value="every-meat">Meat or Poultry Temperatures — Every Batch Test</option>
                  <option value="custom">Custom task</option>
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-50" size={16} />
              </div>
            )}
            {wStep === 3 && (
              <div className="space-y-3 mt-4">
                <label className="block text-sm font-semibold text-white">Task name
                  <input value={wName} onChange={(e) => setWName(e.target.value)} placeholder="e.g. Check bain-marie" className="mt-1 w-full min-h-[48px] rounded-lg px-3 bg-zinc-800 border border-zinc-600 text-white" />
                </label>
                <label className="block text-sm font-semibold text-white">Method (one step per line)
                  <textarea value={wMethod} onChange={(e) => setWMethod(e.target.value)} rows={3} className="mt-1 w-full rounded-lg px-3 py-2 bg-zinc-800 border border-zinc-600 text-white" />
                </label>
                <label className="block text-sm font-semibold text-white">Frequency
                  <input value={wFrequency} onChange={(e) => setWFrequency(e.target.value)} className="mt-1 w-full min-h-[48px] rounded-lg px-3 bg-zinc-800 border border-zinc-600 text-white" />
                </label>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 mt-6">
              {wStep > 1 && (
                <button type="button" onClick={() => setWStep((s) => s - 1)} className="min-h-[48px] px-4 py-2 text-sm rounded-lg border border-zinc-600">
                  Back
                </button>
              )}
              {wStep < 3 ? (
                <button
                  type="button"
                  onClick={() => setWStep((s) => s + 1)}
                  className="min-h-[48px] px-5 py-2 text-sm rounded-lg font-semibold text-black"
                  style={{ background: ORANGE }}
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={addTaskFromWizard}
                  className="min-h-[48px] px-5 py-2 text-sm rounded-lg font-semibold text-black"
                  style={{ background: ORANGE }}
                >
                  Create task
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
