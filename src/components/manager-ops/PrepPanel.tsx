import { useMemo, useState } from 'react';
import { Check, ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { InputField, SelectField } from '../ui/InputField';
import { toast } from '../../lib/toast';
import {
  OPS_KEYS, applyPrepTemplate, formatDayLabel, newOpsId, prepForDate, prepProgress,
  sanitizePrepItems, sanitizePrepTemplates, templateFromPrep, todayKey, togglePrepDone,
  validatePrepItem, type PrepItem,
} from '../../lib/managerOps';
import { DayNav, EmptyNote, FormError, PanelCard } from './shared';
import { actorName, deleteOpsItem, opsAudit, useOpsList } from './opsShared';

interface PrepForm { name: string; qty: string; notes: string }
const blankForm = (): PrepForm => ({ name: '', qty: '', notes: '' });

export default function PrepPanel({ recorder }: { recorder: string }) {
  const prep = useOpsList(OPS_KEYS.prep, sanitizePrepItems);
  const templates = useOpsList(OPS_KEYS.prepTemplates, sanitizePrepTemplates);
  const [date, setDate] = useState(todayKey());
  const [form, setForm] = useState<PrepForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [templatePick, setTemplatePick] = useState('');
  const [templateName, setTemplateName] = useState('');

  const dayItems = useMemo(() => prepForDate(prep.items, date), [prep.items, date]);
  const progress = useMemo(() => prepProgress(prep.items, date), [prep.items, date]);

  const openAdd = () => { setEditingId(null); setError(''); setForm(blankForm()); };
  const openEdit = (item: PrepItem) => {
    setEditingId(item.id);
    setError('');
    setForm({ name: item.name, qty: item.qty, notes: item.notes });
  };

  const saveItem = () => {
    if (!form) return;
    const invalid = validatePrepItem({ name: form.name, date });
    if (invalid) { setError(invalid); return; }
    if (editingId) {
      prep.persist(prep.items.map((i) => (i.id === editingId
        ? { ...i, name: form.name.trim(), qty: form.qty.trim(), notes: form.notes.trim() }
        : i)));
      opsAudit(recorder, 'edit', editingId, `Prep item updated: ${form.name.trim()} (${formatDayLabel(date)})`);
    } else {
      const item: PrepItem = {
        id: newOpsId('prep'), date, name: form.name.trim(), qty: form.qty.trim(),
        notes: form.notes.trim(), done: false, doneBy: '', doneAt: '',
      };
      prep.persist([...prep.items, item]);
      opsAudit(recorder, 'create', item.id, `Prep item added: ${item.name} (${formatDayLabel(date)})`);
    }
    toast.success(editingId ? 'Prep item saved' : 'Prep item added');
    setForm(null);
    setEditingId(null);
  };

  const tick = (item: PrepItem) => {
    const who = actorName(recorder);
    prep.persist(togglePrepDone(prep.itemsRef.current, item.id, who, new Date().toISOString()));
    if (!item.done) {
      opsAudit(recorder, 'complete', item.id, `Prep done: ${item.name} (${formatDayLabel(item.date)}) by ${who}`);
    }
  };

  const removeItem = (item: PrepItem) => {
    if (editingId === item.id) { setForm(null); setEditingId(null); }
    deleteOpsItem({
      label: item.name, id: item.id, getItems: () => prep.itemsRef.current,
      persist: prep.persist, recorder,
      detail: `Prep item deleted: ${item.name} (${formatDayLabel(item.date)})`,
    });
  };

  const applyTemplate = () => {
    const template = templates.items.find((t) => t.id === templatePick);
    if (!template) return;
    const result = applyPrepTemplate(prep.itemsRef.current, template, date);
    prep.persist(result.items);
    opsAudit(recorder, 'create', template.id,
      `Prep template "${template.name}" applied to ${formatDayLabel(date)} (${result.added} added, ${result.skipped} already there)`);
    toast.success(result.added
      ? `${result.added} item${result.added === 1 ? '' : 's'} added from "${template.name}"`
      : 'Everything from that template is already on the list');
  };

  const saveAsTemplate = () => {
    const name = templateName.trim();
    if (!name) { toast.error('Give the template a name first'); return; }
    if (!dayItems.length) { toast.error('Add some prep items first'); return; }
    const template = templateFromPrep(name, prep.itemsRef.current, date);
    templates.persist([...templates.itemsRef.current, template]);
    opsAudit(recorder, 'create', template.id, `Prep template saved: "${name}" (${template.items.length} items)`);
    setTemplateName('');
    toast.success(`Template "${name}" saved`);
  };

  const removeTemplate = (id: string, name: string) => {
    if (templatePick === id) setTemplatePick('');
    deleteOpsItem({
      label: `Template "${name}"`, id, getItems: () => templates.itemsRef.current,
      persist: templates.persist, recorder,
      detail: `Prep template deleted: "${name}"`,
    });
  };

  return (
    <div className="space-y-4 min-w-0">
      <PanelCard title="Prep list by day" action={<Button icon={Plus} onClick={openAdd}>Add prep</Button>}>
        <DayNav date={date} onChange={setDate} />
        {progress.total > 0 && (
          <div className="mt-3">
            <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-muted)' }}>
              {progress.done} of {progress.total} done
            </p>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--kaio-surface-muted)' }}
              role="progressbar" aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={progress.total}
              aria-label="Prep progress">
              <div className="h-full rounded-full transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%`, background: 'var(--mock-grad)' }} />
            </div>
          </div>
        )}
      </PanelCard>

      {form && (
        <PanelCard title={editingId ? 'Edit prep item' : `Add prep for ${formatDayLabel(date)}`}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
            <InputField label="Item" value={form.name} placeholder="Aioli, scone mix…"
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <InputField label="Qty" value={form.qty} placeholder="2 tubs, 3 kg…"
              onChange={(e) => setForm({ ...form, qty: e.target.value })} />
            <InputField label="Notes (optional)" value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="mt-3 space-y-3">
            <FormError error={error} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveItem}>{editingId ? 'Save item' : 'Add item'}</Button>
              <Button variant="ghost" onClick={() => { setForm(null); setEditingId(null); }}>Cancel</Button>
            </div>
          </div>
        </PanelCard>
      )}

      <PanelCard title={formatDayLabel(date)}>
        {dayItems.length === 0 ? (
          <EmptyNote>Nothing to prep on this day yet. Add items, or apply a template below.</EmptyNote>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--kaio-border)' }}>
            {dayItems.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5 min-w-0">
                <button type="button" onClick={() => tick(item)}
                  aria-pressed={item.done}
                  aria-label={item.done ? `Mark ${item.name} not done` : `Mark ${item.name} done`}
                  className="grid place-items-center shrink-0 rounded-full min-w-11 min-h-11 border-2 transition-all"
                  style={item.done
                    ? { background: 'var(--mock-grad)', borderColor: 'transparent', color: '#03202b' }
                    : { borderColor: 'var(--kaio-border)', color: 'transparent' }}>
                  <Check size={20} strokeWidth={3} />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold break-words"
                    style={{ color: 'var(--text)', textDecoration: item.done ? 'line-through' : 'none', opacity: item.done ? 0.6 : 1 }}>
                    {item.name}{item.qty ? <span className="font-medium" style={{ color: 'var(--text-muted)' }}> · {item.qty}</span> : null}
                  </p>
                  {(item.notes || (item.done && item.doneBy)) && (
                    <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                      {[item.notes, item.done && item.doneBy ? `Done by ${item.doneBy}` : ''].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <button type="button" className="kicon-btn shrink-0" aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)}>
                  <Pencil size={16} />
                </button>
                <button type="button" className="kicon-btn shrink-0" aria-label={`Delete ${item.name}`} onClick={() => removeItem(item)}>
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelCard>

      <PanelCard title="Templates">
        {templates.items.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end min-w-0">
              <SelectField label="Apply a template to this day" value={templatePick}
                options={[
                  { value: '', label: 'Choose a template…' },
                  ...templates.items.map((t) => ({ value: t.id, label: `${t.name} (${t.items.length} items)` })),
                ]}
                onChange={(e) => setTemplatePick(e.target.value)} />
              <Button icon={ClipboardList} disabled={!templatePick} onClick={applyTemplate}>Apply</Button>
            </div>
            <ul className="mt-3 space-y-1.5">
              {templates.items.map((t) => (
                <li key={t.id} className="flex items-center gap-2 min-w-0">
                  <span className="flex-1 min-w-0 text-sm break-words" style={{ color: 'var(--text)' }}>
                    {t.name} <span style={{ color: 'var(--text-muted)' }}>· {t.items.length} items</span>
                  </span>
                  <button type="button" className="kicon-btn shrink-0" aria-label={`Delete template ${t.name}`}
                    onClick={() => removeTemplate(t.id, t.name)}>
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
            Save a day’s list as a template (e.g. “Weekday open”) and re-apply it in one tap.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end min-w-0 mt-3">
          <InputField label="Save this day as a template" value={templateName} placeholder="Weekday open"
            onChange={(e) => setTemplateName(e.target.value)} />
          <Button variant="secondary" disabled={!dayItems.length} onClick={saveAsTemplate}>Save template</Button>
        </div>
      </PanelCard>
    </div>
  );
}
