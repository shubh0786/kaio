import { useMemo, useState } from 'react';
import { Copy, PackagePlus, Pencil, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { InputField } from '../ui/InputField';
import { toast } from '../../lib/toast';
import {
  OPS_KEYS, formatNZD, newOpsId, reorderEstTotal, reorderList, reorderListText,
  sanitizeStockItems, todayKey, uncountedStock, validateStockItem, type StockItem,
} from '../../lib/managerOps';
import { EmptyNote, FormError, PanelCard } from './shared';
import { actorName, deleteOpsItem, opsAudit, parseNum, useOpsList } from './opsShared';

interface StockForm { name: string; unit: string; parLevel: string; unitCost: string; supplier: string }
const blankForm = (): StockForm => ({ name: '', unit: '', parLevel: '', unitCost: '', supplier: '' });

export default function StockPanel({ recorder }: { recorder: string }) {
  const { items, persist, itemsRef } = useOpsList(OPS_KEYS.stock, sanitizeStockItems);
  const [form, setForm] = useState<StockForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  /** In-progress count typing, keyed by item id; committed on blur/Enter. */
  const [countDrafts, setCountDrafts] = useState<Record<string, string>>({});

  const reorder = useMemo(() => reorderList(items), [items]);
  const uncounted = useMemo(() => uncountedStock(items), [items]);
  const sorted = useMemo(
    () => [...items].sort((a, b) => a.name.localeCompare(b.name)),
    [items],
  );

  const openAdd = () => { setEditingId(null); setError(''); setForm(blankForm()); };
  const openEdit = (item: StockItem) => {
    setEditingId(item.id);
    setError('');
    setForm({
      name: item.name, unit: item.unit, parLevel: String(item.parLevel),
      unitCost: item.unitCost === null ? '' : String(item.unitCost), supplier: item.supplier,
    });
  };

  const saveItem = () => {
    if (!form) return;
    const parLevel = parseNum(form.parLevel);
    const candidate = { name: form.name.trim(), parLevel: parLevel ?? -1 };
    const invalid = validateStockItem(candidate);
    if (invalid) { setError(invalid); return; }
    const unitCost = parseNum(form.unitCost);
    if (form.unitCost.trim() !== '' && (unitCost === null || unitCost < 0)) {
      setError('Unit cost must be $0 or more, or left blank.');
      return;
    }
    if (editingId) {
      persist(items.map((i) => (i.id === editingId
        ? { ...i, name: candidate.name, unit: form.unit.trim(), parLevel: candidate.parLevel, unitCost, supplier: form.supplier.trim() }
        : i)));
      opsAudit(recorder, 'edit', editingId, `Stock item updated: ${candidate.name} (par ${candidate.parLevel}${form.unit.trim() ? ` ${form.unit.trim()}` : ''})`);
    } else {
      const item: StockItem = {
        id: newOpsId('stock'), name: candidate.name, unit: form.unit.trim(),
        parLevel: candidate.parLevel, count: null, unitCost,
        supplier: form.supplier.trim(), lastCountedAt: '', lastCountedBy: '',
      };
      persist([...items, item]);
      opsAudit(recorder, 'create', item.id, `Stock item added: ${item.name} (par ${item.parLevel}${item.unit ? ` ${item.unit}` : ''})`);
    }
    toast.success(editingId ? 'Stock item saved' : 'Stock item added — now count it below');
    setForm(null);
    setEditingId(null);
  };

  const commitCount = (item: StockItem) => {
    const draft = countDrafts[item.id];
    if (draft === undefined) return;
    setCountDrafts((d) => { const next = { ...d }; delete next[item.id]; return next; });
    const count = parseNum(draft);
    if (count === null || count < 0) {
      if (draft.trim() !== '') toast.error(`Count for ${item.name} must be 0 or more`);
      return;
    }
    if (count === item.count) return;
    const who = actorName(recorder);
    persist(itemsRef.current.map((i) => (i.id === item.id
      ? { ...i, count, lastCountedAt: new Date().toISOString(), lastCountedBy: who }
      : i)));
    opsAudit(recorder, 'edit', item.id, `Stock count: ${item.name} = ${count}${item.unit ? ` ${item.unit}` : ''} (par ${item.parLevel}) by ${who}`);
  };

  const removeItem = (item: StockItem) => {
    if (editingId === item.id) { setForm(null); setEditingId(null); }
    deleteOpsItem({
      label: item.name, id: item.id, getItems: () => itemsRef.current,
      persist, recorder, detail: `Stock item deleted: ${item.name}`,
    });
  };

  const copyReorder = async () => {
    const text = reorderListText(reorder, todayKey());
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Reorder list copied — paste it to your supplier');
    } catch {
      toast.error('Couldn’t copy on this device — the list is on screen to read out');
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <PanelCard title="Stock count" action={<Button icon={PackagePlus} onClick={openAdd}>Add item</Button>}>
        <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>
          Count what’s on hand. Anything below its par level lands on the reorder list automatically.
          {uncounted.length > 0 && ` ${uncounted.length} item${uncounted.length === 1 ? '' : 's'} still to count.`}
        </p>
      </PanelCard>

      {form && (
        <PanelCard title={editingId ? 'Edit stock item' : 'Add stock item'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <InputField label="Item" value={form.name} placeholder="Milk, coffee beans…"
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <InputField label="Unit" value={form.unit} placeholder="L, kg, box, each…"
              onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            <InputField label="Par level" type="number" inputMode="decimal" min="0" step="any" value={form.parLevel}
              helper="Reorder when the count drops below this"
              onChange={(e) => setForm({ ...form, parLevel: e.target.value })} />
            <InputField label="Unit cost $ (optional)" type="number" inputMode="decimal" min="0" step="any" value={form.unitCost}
              helper="For reorder value estimates"
              onChange={(e) => setForm({ ...form, unitCost: e.target.value })} />
            <InputField label="Supplier (optional)" value={form.supplier}
              onChange={(e) => setForm({ ...form, supplier: e.target.value })} />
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

      <PanelCard title="Count">
        {sorted.length === 0 ? (
          <EmptyNote>No stock items yet. Add the lines you order every week, with a par level for each.</EmptyNote>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--kaio-border)' }}>
            {sorted.map((item) => {
              const belowPar = item.count !== null && item.count < item.parLevel;
              return (
                <li key={item.id} className="flex items-center gap-3 py-2.5 min-w-0 flex-wrap sm:flex-nowrap">
                  <div className="flex-1 min-w-[10rem]">
                    <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
                      {item.name}
                      {belowPar && (
                        <span className="ml-2 text-[11px] font-bold rounded-full px-2 py-0.5 align-middle"
                          style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}>
                          Order {Math.round((item.parLevel - (item.count as number)) * 100) / 100}{item.unit ? ` ${item.unit}` : ''}
                        </span>
                      )}
                      {item.count === null && (
                        <span className="ml-2 text-[11px] font-bold rounded-full px-2 py-0.5 align-middle"
                          style={{ background: 'var(--kaio-info-bg)', color: 'var(--kaio-info-text)' }}>
                          Not counted
                        </span>
                      )}
                    </p>
                    <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                      Par {item.parLevel}{item.unit ? ` ${item.unit}` : ''}
                      {item.supplier ? ` · ${item.supplier}` : ''}
                      {item.lastCountedBy ? ` · counted by ${item.lastCountedBy}` : ''}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Count</span>
                    <input
                      className="kinput"
                      style={{ width: 96 }}
                      type="number" inputMode="decimal" min="0" step="any"
                      aria-label={`Count for ${item.name}`}
                      value={countDrafts[item.id] ?? (item.count === null ? '' : String(item.count))}
                      placeholder="—"
                      onChange={(e) => setCountDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                      onBlur={() => commitCount(item)}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                  </label>
                  <button type="button" className="kicon-btn shrink-0" aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)}>
                    <Pencil size={16} />
                  </button>
                  <button type="button" className="kicon-btn shrink-0" aria-label={`Delete ${item.name}`} onClick={() => removeItem(item)}>
                    <Trash2 size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PanelCard>

      <PanelCard title="Reorder list" action={
        reorder.length > 0 ? <Button variant="secondary" icon={Copy} onClick={copyReorder}>Copy list</Button> : undefined
      }>
        {reorder.length === 0 ? (
          <EmptyNote>
            {items.length === 0
              ? 'Nothing to order yet — add and count stock first.'
              : uncounted.length
                ? 'Nothing below par so far. Count the remaining items to complete the picture.'
                : 'All counted stock is at or above par. Nothing to order.'}
          </EmptyNote>
        ) : (
          <>
            <ul className="space-y-2">
              {reorder.map((line) => (
                <li key={line.item.id} className="flex items-baseline justify-between gap-3 min-w-0">
                  <span className="text-sm break-words min-w-0" style={{ color: 'var(--text)' }}>
                    <strong>{line.item.name}</strong>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {' '}— have {line.item.count}, par {line.item.parLevel}
                      {line.item.supplier ? ` · ${line.item.supplier}` : ''}
                    </span>
                  </span>
                  <span className="text-sm font-bold shrink-0" style={{ color: 'var(--kaio-primary-text)' }}>
                    Order {line.orderQty}{line.item.unit ? ` ${line.item.unit}` : ''}
                    {line.estCost !== null && (
                      <span className="font-medium" style={{ color: 'var(--text-muted)' }}> · ~{formatNZD(line.estCost)}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {reorderEstTotal(reorder) > 0 && (
              <p className="text-sm font-semibold mt-3" style={{ color: 'var(--text)' }}>
                Estimated reorder value: {formatNZD(reorderEstTotal(reorder))}
                <span className="font-medium" style={{ color: 'var(--text-muted)' }}> (items with a unit cost only)</span>
              </p>
            )}
          </>
        )}
      </PanelCard>
    </div>
  );
}
