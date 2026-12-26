import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { InputField, SelectField } from '../ui/InputField';
import { toast } from '../../lib/toast';
import {
  OPS_KEYS, WASTE_REASONS, formatDayLabel, formatNZD, newOpsId, sanitizeWasteEntries,
  todayKey, validateWasteEntry, wasteCost, wasteForWeek, wasteTotals, weekStartKey,
  type WasteEntry,
} from '../../lib/managerOps';
import { EmptyNote, FormError, PanelCard, WeekNav } from './shared';
import { actorName, deleteOpsItem, opsAudit, parseNum, useOpsList } from './opsShared';

interface WasteForm {
  date: string; item: string; qty: string; unit: string;
  reason: string; unitCost: string; cost: string; notes: string;
}
const blankForm = (date: string): WasteForm => ({
  date, item: '', qty: '', unit: '', reason: WASTE_REASONS[0], unitCost: '', cost: '', notes: '',
});

export default function WastePanel({ recorder }: { recorder: string }) {
  const { items: entries, persist, itemsRef } = useOpsList(OPS_KEYS.waste, sanitizeWasteEntries);
  const [weekStart, setWeekStart] = useState(() => weekStartKey(todayKey()));
  const [form, setForm] = useState<WasteForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const weekEntries = useMemo(() => wasteForWeek(entries, weekStart), [entries, weekStart]);
  const weekTotals = useMemo(() => wasteTotals(weekEntries), [weekEntries]);
  const allTotals = useMemo(() => wasteTotals(entries), [entries]);
  const maxWeekCost = Math.max(0, ...allTotals.byWeek.map((w) => w.cost));

  const openAdd = () => { setEditingId(null); setError(''); setForm(blankForm(todayKey())); };
  const openEdit = (entry: WasteEntry) => {
    setEditingId(entry.id);
    setError('');
    setForm({
      date: entry.date, item: entry.item, qty: String(entry.qty), unit: entry.unit,
      reason: entry.reason, unitCost: '', cost: String(entry.cost), notes: entry.notes,
    });
  };

  const formCost = form
    ? wasteCost(parseNum(form.qty) ?? 0, parseNum(form.unitCost), parseNum(form.cost) ?? 0)
    : 0;

  const saveEntry = () => {
    if (!form) return;
    const qty = parseNum(form.qty) ?? 0;
    const cost = wasteCost(qty, parseNum(form.unitCost), parseNum(form.cost) ?? -1);
    const candidate = { item: form.item.trim(), date: form.date, qty, cost };
    const invalid = validateWasteEntry(candidate);
    if (invalid) { setError(invalid); return; }
    if (editingId) {
      persist(entries.map((e) => (e.id === editingId
        ? { ...e, ...candidate, unit: form.unit.trim(), reason: form.reason, notes: form.notes.trim() }
        : e)));
      opsAudit(recorder, 'edit', editingId, `Waste entry updated: ${candidate.item} ${formatNZD(cost)} (${form.reason})`);
    } else {
      const entry: WasteEntry = {
        id: newOpsId('waste'), ...candidate, unit: form.unit.trim(), reason: form.reason,
        recordedBy: actorName(recorder), notes: form.notes.trim(),
      };
      persist([entry, ...entries]);
      opsAudit(recorder, 'create', entry.id,
        `Waste logged: ${entry.item} ${entry.qty}${entry.unit ? ` ${entry.unit}` : ''} ${formatNZD(cost)} (${entry.reason})`);
    }
    toast.success(editingId ? 'Waste entry saved' : `Waste logged — ${formatNZD(cost)}`);
    setForm(null);
    setEditingId(null);
  };

  const removeEntry = (entry: WasteEntry) => {
    if (editingId === entry.id) { setForm(null); setEditingId(null); }
    deleteOpsItem({
      label: `${entry.item} waste`, id: entry.id, getItems: () => itemsRef.current,
      persist, recorder,
      detail: `Waste entry deleted: ${entry.item} ${formatNZD(entry.cost)} (${entry.reason})`,
    });
  };

  return (
    <div className="space-y-4 min-w-0">
      <PanelCard title="Waste log" action={<Button icon={Plus} onClick={openAdd}>Log waste</Button>}>
        <WeekNav weekStart={weekStart} onChange={setWeekStart} />
        <div className="flex flex-wrap gap-x-6 gap-y-1 mt-3">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            This week: <strong style={{ color: 'var(--text)' }}>{formatNZD(weekTotals.totalCost)}</strong>
            {' '}· {weekTotals.entries} entr{weekTotals.entries === 1 ? 'y' : 'ies'}
          </p>
          {allTotals.entries > 0 && (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              All time: <strong style={{ color: 'var(--text)' }}>{formatNZD(allTotals.totalCost)}</strong>
            </p>
          )}
        </div>
        {weekTotals.byReason.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3" aria-label="Waste cost by reason this week">
            {weekTotals.byReason.map((r) => (
              <span key={r.reason} className="text-xs font-semibold rounded-full px-3 py-1.5 break-words"
                style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}>
                {r.reason}: {formatNZD(r.cost)}
              </span>
            ))}
          </div>
        )}
      </PanelCard>

      {form && (
        <PanelCard title={editingId ? 'Edit waste entry' : 'Log waste'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <InputField label="Item" value={form.item} placeholder="Milk, sourdough…"
              onChange={(e) => setForm({ ...form, item: e.target.value })} />
            <InputField label="Day" type="date" value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })} />
            <InputField label="Qty wasted" type="number" inputMode="decimal" min="0" step="any" value={form.qty}
              onChange={(e) => setForm({ ...form, qty: e.target.value })} />
            <InputField label="Unit" value={form.unit} placeholder="L, kg, each…"
              onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            <SelectField label="Reason" value={form.reason}
              options={WASTE_REASONS.map((r) => ({ value: r, label: r }))}
              onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            <InputField label="Unit cost $ (optional)" type="number" inputMode="decimal" min="0" step="any" value={form.unitCost}
              helper={form.unitCost.trim() ? `Cost = qty × unit cost = ${formatNZD(formCost)}` : 'Or enter the total cost below'}
              onChange={(e) => setForm({ ...form, unitCost: e.target.value })} />
            <InputField label="Total cost $" type="number" inputMode="decimal" min="0" step="any" value={form.cost}
              disabled={form.unitCost.trim() !== ''}
              helper={form.unitCost.trim() ? 'Worked out from unit cost' : undefined}
              onChange={(e) => setForm({ ...form, cost: e.target.value })} />
            <InputField label="Notes (optional)" value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="mt-3 space-y-3">
            <FormError error={error} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveEntry}>{editingId ? 'Save entry' : 'Log waste'}</Button>
              <Button variant="ghost" onClick={() => { setForm(null); setEditingId(null); }}>Cancel</Button>
            </div>
          </div>
        </PanelCard>
      )}

      <PanelCard title={`Week of ${formatDayLabel(weekStart)}`}>
        {weekEntries.length === 0 ? (
          <EmptyNote>No waste logged this week. Log it as it happens — the cost adds up fast and shows where prep or ordering can tighten.</EmptyNote>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--kaio-border)' }}>
            {weekEntries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2.5 min-w-0">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
                    {entry.item}
                    <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
                      {' '}· {entry.qty}{entry.unit ? ` ${entry.unit}` : ''}
                    </span>
                  </p>
                  <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                    {formatDayLabel(entry.date)} · {entry.reason}
                    {entry.recordedBy ? ` · ${entry.recordedBy}` : ''}
                    {entry.notes ? ` · ${entry.notes}` : ''}
                  </p>
                </div>
                <span className="text-sm font-bold shrink-0" style={{ color: 'var(--kaio-warning-text)' }}>
                  {formatNZD(entry.cost)}
                </span>
                <button type="button" className="kicon-btn shrink-0" aria-label={`Edit ${entry.item} waste`} onClick={() => openEdit(entry)}>
                  <Pencil size={16} />
                </button>
                <button type="button" className="kicon-btn shrink-0" aria-label={`Delete ${entry.item} waste`} onClick={() => removeEntry(entry)}>
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelCard>

      {allTotals.byWeek.length > 1 && (
        <PanelCard title="Waste cost by week">
          <ul className="space-y-2.5">
            {allTotals.byWeek.slice(0, 8).map((w) => (
              <li key={w.weekStart} className="min-w-0">
                <button type="button" onClick={() => setWeekStart(w.weekStart)}
                  className="w-full text-left min-h-11"
                  aria-label={`Show waste for week of ${formatDayLabel(w.weekStart)}`}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-sm break-words" style={{ color: 'var(--text)' }}>
                      Week of {formatDayLabel(w.weekStart)}
                      <span style={{ color: 'var(--text-muted)' }}> · {w.entries} entr{w.entries === 1 ? 'y' : 'ies'}</span>
                    </span>
                    <span className="text-sm font-bold shrink-0" style={{ color: 'var(--text)' }}>{formatNZD(w.cost)}</span>
                  </span>
                  <span className="block h-2 rounded-full mt-1 overflow-hidden" style={{ background: 'var(--kaio-surface-muted)' }}>
                    <span className="block h-full rounded-full"
                      style={{
                        width: `${maxWeekCost ? Math.max(4, Math.round((w.cost / maxWeekCost) * 100)) : 0}%`,
                        background: 'var(--kaio-orange)',
                      }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PanelCard>
      )}
    </div>
  );
}
