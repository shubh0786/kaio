import { useMemo, useState } from 'react';
import { load, save, isDemoMode } from '../lib/storage';
import {
  ChevronDown, ChevronRight, Calendar, CheckCheck, X, Folder, Plus,
  UtensilsCrossed, Wrench, Users, Building2, type LucideIcon,
} from 'lucide-react';
import { Button, IconButton } from './ui/Button';
import { Card, SectionTitle } from './ui/Card';
import { InputField, SelectField } from './ui/InputField';
import { Stepper } from './ui/Stepper';
import { AlertBanner } from './ui/AlertBanner';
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

const GROUP_ICONS: Record<KitchenGroupId, LucideIcon> = {
  food: UtensilsCrossed, equipment: Wrench, team: Users, facility: Building2,
};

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

  const openWizard = () => {
    setWizardOpen(true); setWStep(1); setWGroup('food');
    setWFolder(foldersInGroup('food')[0]?.id || '');
  };
  const activeTasks = store.tasks.filter((t) => !t.archived).length;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col w-full max-w-full overflow-hidden pb-[env(safe-area-inset-bottom,0px)]" style={{ background: 'var(--fl-paper)', color: 'var(--fl-ink)' }}>
      <header className="shrink-0 border-b pt-[max(0.75rem,env(safe-area-inset-top,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pb-3" style={{ background: 'var(--bg-bar)', borderColor: 'var(--fl-border)' }}>
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: 'linear-gradient(135deg, var(--fl-lime), var(--fl-lime-mid))' }} aria-hidden="true">
              <UtensilsCrossed size={20} />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold leading-tight">Kitchen tasks</h1>
              <p className="truncate text-xs" style={{ color: 'var(--fl-muted)' }}>
                {activeTasks} active task{activeTasks === 1 ? '' : 's'} · Food, equipment, team &amp; facility
              </p>
            </div>
          </div>
          <IconButton icon={X} label="Close kitchen tasks" onClick={onClose} />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        <div className="mx-auto grid w-full max-w-5xl min-w-0 gap-4 md:grid-cols-[300px_minmax(0,1fr)]">
          <Card size="lg" className="min-w-0 self-start">
            <Button block icon={Plus} onClick={openWizard}>Add a new task</Button>
            <nav className="mt-4 space-y-1" aria-label="Kitchen task categories">
              {store.groups.map((g) => {
                const fds = foldersInGroup(g.id);
                const open = openGroups[g.id];
                const GroupIcon = GROUP_ICONS[g.id];
                const count = store.tasks.filter((t) => !t.archived && fds.some((f) => f.id === t.folderId)).length;
                return (
                  <div key={g.id}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(g.id)}
                      aria-expanded={open}
                      className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-2 py-2 text-left"
                      style={{ color: 'var(--fl-ink)' }}
                    >
                      {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <GroupIcon size={16} style={{ color: 'var(--fl-lime-deep)' }} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{g.label}</span>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: 'var(--fl-pale)', color: 'var(--fl-lime-deep)' }}>{count}</span>
                    </button>
                    {open && (
                      <div className="ml-4 border-l pl-2" style={{ borderColor: 'var(--fl-border)' }}>
                        {fds.map((fd) => {
                          const tasks = store.tasks.filter((t) => t.folderId === fd.id && !t.archived);
                          const fo = openFolders[fd.id];
                          return (
                            <div key={fd.id}>
                              <button
                                type="button"
                                onClick={() => toggleFolder(fd.id)}
                                aria-expanded={fo}
                                className="flex min-h-[44px] w-full items-center gap-2 py-1.5 text-left text-sm"
                                style={{ color: 'var(--fl-muted)' }}
                              >
                                {fo ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                <Folder size={14} />
                                <span className="min-w-0 break-words font-medium">{fd.name}</span>
                              </button>
                              {fo && (
                                <ul className="mb-2 ml-4 space-y-0.5">
                                  {tasks.length === 0 && (
                                    <li className="px-2 py-1 text-xs" style={{ color: 'var(--fl-muted)' }}>No tasks yet</li>
                                  )}
                                  {tasks.map((t) => {
                                    const active = t.id === selectedId;
                                    return (
                                      <li key={t.id}>
                                        <button
                                          type="button"
                                          onClick={() => setSelectedId(t.id)}
                                          aria-current={active ? 'true' : undefined}
                                          className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm"
                                          style={active
                                            ? { background: 'var(--fl-pale)', color: 'var(--fl-lime-deep)', fontWeight: 700 }
                                            : { color: 'var(--fl-ink)' }}
                                        >
                                          <Calendar size={13} className="shrink-0" />
                                          <span className="min-w-0 truncate">{t.name}</span>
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
          </Card>

          <main className="min-w-0">
            {taskError && (
              <div className="mb-4"><AlertBanner variant="danger" title="Not saved">{taskError}</AlertBanner></div>
            )}
            {!selected ? (
              <Card size="lg">
                <SectionTitle>Kitchen tasks</SectionTitle>
                <h2 className="mt-1 text-xl font-bold">Create your first task</h2>
                <p className="mb-4 mt-2 text-sm" style={{ color: 'var(--fl-muted)' }}>
                  Categories are ready. Add a task, then edit it, add diary notes, or archive it here. No demo tasks are added to a real venue.
                </p>
                <Button icon={Plus} onClick={openWizard}>Add a new task</Button>
              </Card>
            ) : (
              <Card size="lg">
                <SectionTitle>
                  {store.groups.find((g) => g.id === store.folders.find((f) => f.id === selected.folderId)?.groupId)?.label}
                  {' · '}
                  {store.folders.find((f) => f.id === selected.folderId)?.name}
                </SectionTitle>
                <h2 className="mt-1 break-words text-xl font-bold">{selected.name}</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--fl-pale-soft)', color: 'var(--fl-lime-deep)' }}>
                    <Calendar size={12} /> Scheduled · {selected.frequencyLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--fl-pass-bg)', color: 'var(--fl-pass-text)' }}>
                    <CheckCheck size={12} /> Method checks — {selected.proveDone} / {selected.proveTotal}
                  </span>
                </div>
                <p className="mt-3 text-sm" style={{ color: 'var(--fl-muted)' }}>
                  Next occurrence:{' '}
                  {(() => {
                    const d = parseValidDate(selected.nextOccurrence);
                    return d ? `${format(d, 'dd/MM/yyyy')} @ 12:00am` : invalidDateLabel(selected.nextOccurrence);
                  })()}
                </p>
                <h3 className="mt-5 text-sm font-bold">Method</h3>
                {selected.methodLines.length === 0 ? (
                  <p className="mt-1 text-sm" style={{ color: 'var(--fl-muted)' }}>No method steps yet — edit the task to add them.</p>
                ) : (
                  <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
                    {selected.methodLines.map((line, i) => (
                      <li key={i} className="break-words">{line}</li>
                    ))}
                  </ol>
                )}
                <div className="mt-6 flex flex-wrap gap-2">
                  <Button variant="secondary" aria-expanded={editing} onClick={() => { setEditName(selected.name); setEditMethod(selected.methodLines.join('\n')); setEditing((v) => !v); }}>Edit task</Button>
                  <Button variant="ghost" aria-expanded={showDiary} onClick={() => setShowDiary((v) => !v)}>View diary</Button>
                  <Button variant="ghost" onClick={archiveSelected}>Archive</Button>
                </div>
                {editing && (
                  <div className="mt-4 space-y-3">
                    <InputField label="Task name" value={editName} onChange={(e) => setEditName(e.target.value)} />
                    <div>
                      <label htmlFor="kitchen-edit-method" className="kfield-label">Method (one step per line)</label>
                      <textarea id="kitchen-edit-method" value={editMethod} onChange={(e) => setEditMethod(e.target.value)} rows={4} className="kinput w-full" />
                    </div>
                    <Button onClick={saveEdit}>Save task</Button>
                  </div>
                )}
                {showDiary && (
                  <div className="mt-5 space-y-3">
                    <h3 className="text-sm font-bold">Task diary</h3>
                    {(selected.diary ?? []).length === 0 ? (
                      <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>No diary entries yet.</p>
                    ) : (
                      <ul className="space-y-2">
                        {(selected.diary ?? []).map((d, i) => (
                          <li key={`${d.at}-${i}`} className="text-sm">
                            <span style={{ color: 'var(--fl-muted)' }}>{format(new Date(d.at), 'dd/MM/yyyy HH:mm')}</span> — {d.note}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div>
                      <label htmlFor="kitchen-diary-note" className="kfield-label">Add diary note</label>
                      <textarea id="kitchen-diary-note" value={diaryNote} onChange={(e) => setDiaryNote(e.target.value)} rows={2} className="kinput w-full" />
                    </div>
                    <Button onClick={addDiaryEntry} disabled={!diaryNote.trim()}>Add diary entry</Button>
                  </div>
                )}
              </Card>
            )}
          </main>
        </div>
      </div>

      {wizardOpen && (
        <>
          <div className="absolute inset-0 z-[110]" style={{ background: 'var(--overlay)' }} onClick={() => setWizardOpen(false)} aria-hidden="true" />
          <div
            className="absolute left-1/2 top-1/2 z-[120] max-h-[calc(100dvh-24px)] w-[min(calc(100vw-24px),440px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-3xl p-5 shadow-xl"
            style={{ background: 'var(--bg-sheet)', color: 'var(--text)' }}
            {...wizardProps}
            aria-label="Add a new task"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold">Add a new task</h3>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Make a new task that will show in Kitchen tasks</p>
              </div>
              <IconButton icon={X} label="Close" onClick={() => setWizardOpen(false)} />
            </div>
            <Stepper
              steps={[{ label: 'Group' }, { label: 'Folder' }, { label: 'Template' }]}
              current={wStep - 1}
            />
            <div className="mt-4 space-y-3">
              {wStep === 1 && (
                <SelectField
                  label="Task group"
                  value={wGroup}
                  onChange={(e) => {
                    const g = e.target.value as KitchenGroupId;
                    setWGroup(g);
                    setWFolder(foldersInGroup(g)[0]?.id || '');
                  }}
                  options={store.groups.map((g) => ({ value: g.id, label: g.label }))}
                />
              )}
              {wStep === 2 && (
                <SelectField
                  label="Task folder"
                  value={wFolder}
                  onChange={(e) => setWFolder(e.target.value)}
                  options={foldersInGroup(wGroup).map((f) => ({ value: f.id, label: f.name }))}
                />
              )}
              {wStep === 3 && (
                <>
                  <SelectField
                    label="Task template"
                    helper="Choose a template to get started — you can tweak the settings later."
                    value={wTemplate}
                    onChange={(e) => setWTemplate(e.target.value)}
                    options={[
                      { value: 'weekly-meat', label: 'Meat or Poultry Temperatures — Weekly Batch Test' },
                      { value: 'every-meat', label: 'Meat or Poultry Temperatures — Every Batch Test' },
                      { value: 'custom', label: 'Custom task' },
                    ]}
                  />
                  <InputField label="Task name" value={wName} onChange={(e) => setWName(e.target.value)} placeholder="e.g. Check bain-marie" />
                  <div>
                    <label htmlFor="kitchen-wizard-method" className="kfield-label">Method (one step per line)</label>
                    <textarea id="kitchen-wizard-method" value={wMethod} onChange={(e) => setWMethod(e.target.value)} rows={3} className="kinput w-full" />
                  </div>
                  <InputField label="Frequency" value={wFrequency} onChange={(e) => setWFrequency(e.target.value)} />
                </>
              )}
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              {wStep > 1 && <Button variant="secondary" onClick={() => setWStep((s) => s - 1)}>Back</Button>}
              {wStep < 3
                ? <Button onClick={() => setWStep((s) => s + 1)}>Next</Button>
                : <Button onClick={addTaskFromWizard}>Create task</Button>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
