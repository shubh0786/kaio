import { useState } from 'react';
import { load, save } from '../lib/storage';
import { Plus, Trash2, Edit2, Check, UtensilsCrossed, Grid3X3, Package, Download, FileCheck, FileX } from 'lucide-react';
import { format } from 'date-fns';
import { loadPdfTools, addPdfTitle, TABLE_HEAD_STYLE } from '../lib/exportPdf';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { unsignedSignOff } from '../lib/pinAuth';
import { toast } from '../lib/toast';
import { FieldError, fieldA11yProps, invalidFieldStyle } from './FieldError';
import { useSheetA11y } from './useSheetA11y';
import { allergenAssessment } from '../lib/recordsStatus';
import { allergenState } from '../lib/mpiRules';

const ALLERGENS = ['Gluten', 'Dairy', 'Eggs', 'Nuts', 'Peanuts', 'Soy', 'Fish', 'Shellfish', 'Sesame', 'Sulphites', 'Lupin', 'Celery', 'Mustard', 'Molluscs'];

const ALLERGEN_ABBR: Record<string, string> = {
  Gluten: 'Glu', Dairy: 'Dai', Eggs: 'Egg', Nuts: 'Nut', Peanuts: 'Pea',
  Soy: 'Soy', Fish: 'Fish', Shellfish: 'Shel', Sesame: 'Ses', Sulphites: 'Sul',
  Lupin: 'Lup', Celery: 'Cel', Mustard: 'Mus', Molluscs: 'Mol',
};

const MENU_KEY = STORAGE_KEYS.menuItems;
const ALLERGEN_KEY = STORAGE_KEYS.allergens;
const OUTSOURCED_KEY = STORAGE_KEYS.outsourcedProducts;

interface MenuItem {
  id: string;
  name: string;
  category: string;
  allergens: string[];
  /** May-contain list (set via Menu setup; same storage key). */
  mayContain?: string[];
  /** Explicit assessment: empty lists + true = reviewed-none.
   *  Absent/false with empty lists = NOT assessed (name-only/legacy). */
  allergensAssessed?: boolean;
  notes: string;
}

interface OutsourcedProduct {
  id: string;
  name: string;
  supplier: string;
  ingredients: string;
  allergens: string[];
  mayContain: string[];
  allergensAssessed?: boolean;
  specSheetAvailable: boolean;
  notes: string;
  lastUpdated: string;
}

type Tab = 'items' | 'matrix' | 'outsourced';

/**
 * M15 crash guards: a crafted/corrupt restore could store allergens as a
 * string or name as an object and crash this screen on `item.allergens
 * .length` / render. Sanitize shapes on load; legitimate records pass
 * through unchanged (extra fields preserved).
 */
const asStringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asRows = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v)
    ? v.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object' && !Array.isArray(r))
    : [];

function sanitizeMenuItems(value: unknown): MenuItem[] {
  return asRows(value).map((r, i) => ({
    ...(r as unknown as MenuItem),
    id: typeof r.id === 'string' && r.id ? r.id : `restored-menu-${i}`,
    name: asString(r.name),
    category: asString(r.category),
    notes: asString(r.notes),
    allergens: asStringList(r.allergens),
    mayContain: asStringList(r.mayContain),
    allergensAssessed: r.allergensAssessed === true,
  }));
}

function sanitizeOutsourced(value: unknown): OutsourcedProduct[] {
  return asRows(value).map((r, i) => ({
    ...(r as unknown as OutsourcedProduct),
    id: typeof r.id === 'string' && r.id ? r.id : `restored-outsourced-${i}`,
    name: asString(r.name),
    supplier: asString(r.supplier),
    ingredients: asString(r.ingredients),
    notes: asString(r.notes),
    allergens: asStringList(r.allergens),
    mayContain: asStringList(r.mayContain),
    allergensAssessed: r.allergensAssessed === true,
    specSheetAvailable: r.specSheetAvailable === true,
    lastUpdated: asString(r.lastUpdated),
  }));
}

export default function AllergenRegister({ recorder }: { recorder: string }) {
  const [tab, setTab] = useState<Tab>('items');
  const [items, setItems] = useState<MenuItem[]>(() => sanitizeMenuItems(load(MENU_KEY, [])));
  const [showSheet, setShowSheet] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('');
  const [formAllergens, setFormAllergens] = useState<string[]>([]);
  const [formAssessed, setFormAssessed] = useState(false);
  const [formNotes, setFormNotes] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);

  const [outsourced, setOutsourced] = useState<OutsourcedProduct[]>(() => sanitizeOutsourced(load(OUTSOURCED_KEY, [])));
  const [showOutsourcedSheet, setShowOutsourcedSheet] = useState(false);
  const [outsourcedEditId, setOutsourcedEditId] = useState<string | null>(null);
  const [outsourcedExpandedId, setOutsourcedExpandedId] = useState<string | null>(null);

  const [opFormName, setOpFormName] = useState('');
  const [opFormSupplier, setOpFormSupplier] = useState('');
  const [opFormIngredients, setOpFormIngredients] = useState('');
  const [opFormAllergens, setOpFormAllergens] = useState<string[]>([]);
  const [opFormMayContain, setOpFormMayContain] = useState<string[]>([]);
  const [opFormAssessed, setOpFormAssessed] = useState(false);
  const [opFormSpecSheet, setOpFormSpecSheet] = useState(false);
  const [opFormNotes, setOpFormNotes] = useState('');
  const [opNameError, setOpNameError] = useState<string | null>(null);

  const persist = (updated: MenuItem[]) => {
    setItems(updated);
    save(MENU_KEY, updated);
    const allAllergens = [...new Set(updated.flatMap((i) => i.allergens))];
    save(ALLERGEN_KEY, allAllergens);
  };

  const persistOutsourced = (updated: OutsourcedProduct[]) => {
    setOutsourced(updated);
    save(OUTSOURCED_KEY, updated);
  };

  const resetForm = () => {
    setFormName('');
    setFormCategory('');
    setFormAllergens([]);
    setFormAssessed(false);
    setFormNotes('');
    setNameError(null);
    setEditId(null);
  };

  const resetOutsourcedForm = () => {
    setOpFormName('');
    setOpFormSupplier('');
    setOpFormIngredients('');
    setOpFormAllergens([]);
    setOpFormMayContain([]);
    setOpFormAssessed(false);
    setOpFormSpecSheet(false);
    setOpFormNotes('');
    setOpNameError(null);
    setOutsourcedEditId(null);
  };

  const sheetProps = useSheetA11y(showSheet, () => { setShowSheet(false); resetForm(); });
  const outsourcedSheetProps = useSheetA11y(showOutsourcedSheet, () => { setShowOutsourcedSheet(false); resetOutsourcedForm(); });

  const openAdd = () => {
    resetForm();
    setShowSheet(true);
  };

  const openEdit = (item: MenuItem) => {
    setNameError(null);
    setFormName(item.name);
    setFormCategory(item.category);
    setFormAllergens([...item.allergens]);
    setFormAssessed(item.allergensAssessed === true);
    setFormNotes(item.notes);
    setEditId(item.id);
    setShowSheet(true);
  };

  const openAddOutsourced = () => {
    resetOutsourcedForm();
    setShowOutsourcedSheet(true);
  };

  const openEditOutsourced = (product: OutsourcedProduct) => {
    setOpNameError(null);
    setOpFormName(product.name);
    setOpFormSupplier(product.supplier);
    setOpFormIngredients(product.ingredients);
    setOpFormAllergens([...product.allergens]);
    setOpFormMayContain([...product.mayContain]);
    setOpFormAssessed(product.allergensAssessed === true);
    setOpFormSpecSheet(product.specSheetAvailable);
    setOpFormNotes(product.notes);
    setOutsourcedEditId(product.id);
    setShowOutsourcedSheet(true);
  };

  const toggleAllergen = (a: string) => {
    setFormAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const toggleOpAllergen = (a: string) => {
    setOpFormAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const toggleOpMayContain = (a: string) => {
    setOpFormMayContain((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const handleSubmit = () => {
    if (!formName.trim()) {
      setNameError('Give the item a name first.');
      return;
    }
    setNameError(null);

    if (editId) {
      const updated = items.map((i) =>
        i.id === editId
          ? { ...i, name: formName.trim(), category: formCategory.trim(), allergens: formAllergens, allergensAssessed: formAssessed || formAllergens.length > 0 || (i.mayContain?.length ?? 0) > 0, notes: formNotes.trim() }
          : i
      );
      persist(updated);
    } else {
      const entry: MenuItem = {
        id: crypto.randomUUID(),
        name: formName.trim(),
        category: formCategory.trim(),
        allergens: formAllergens,
        allergensAssessed: formAssessed || formAllergens.length > 0,
        notes: formNotes.trim(),
      };
      persist([entry, ...items]);
    }

    toast.success(editId ? `“${formName.trim()}” updated` : `“${formName.trim()}” saved`);
    setShowSheet(false);
    resetForm();
  };

  const handleOutsourcedSubmit = () => {
    if (!opFormName.trim()) {
      setOpNameError('Give the product a name first.');
      return;
    }
    setOpNameError(null);

    const now = new Date().toISOString();
    if (outsourcedEditId) {
      const updated = outsourced.map((p) =>
        p.id === outsourcedEditId
          ? {
              ...p,
              name: opFormName.trim(),
              supplier: opFormSupplier.trim(),
              ingredients: opFormIngredients.trim(),
              allergens: opFormAllergens,
              mayContain: opFormMayContain,
              allergensAssessed: opFormAssessed || opFormAllergens.length > 0 || opFormMayContain.length > 0,
              specSheetAvailable: opFormSpecSheet,
              notes: opFormNotes.trim(),
              lastUpdated: now,
            }
          : p
      );
      persistOutsourced(updated);
    } else {
      const entry: OutsourcedProduct = {
        id: crypto.randomUUID(),
        name: opFormName.trim(),
        supplier: opFormSupplier.trim(),
        ingredients: opFormIngredients.trim(),
        allergens: opFormAllergens,
        mayContain: opFormMayContain,
        allergensAssessed: opFormAssessed || opFormAllergens.length > 0 || opFormMayContain.length > 0,
        specSheetAvailable: opFormSpecSheet,
        notes: opFormNotes.trim(),
        lastUpdated: now,
      };
      persistOutsourced([entry, ...outsourced]);
    }

    toast.success(outsourcedEditId ? `“${opFormName.trim()}” updated` : `“${opFormName.trim()}” saved`);
    setShowOutsourcedSheet(false);
    resetOutsourcedForm();
  };

  // Delete immediately with an undo toast (no confirm). persist() also
  // recomputes the derived allergen list, and undo restores through the
  // same persist() path, so the derived list is recomputed on restore too.
  const deleteItem = (id: string) => {
    const label = items.find((i) => i.id === id)?.name ?? 'Menu item';
    const pending = deleteListItemWithUndo({
      label,
      id,
      getItems: () => load<MenuItem[]>(MENU_KEY, []),
      persist,
      onDelete: (removed) => appendAudit(
        unsignedSignOff(recorder), 'allergens', removed.id, 'delete',
        `Allergen register item deleted: ${removed.name}${removed.category ? ` (${removed.category})` : ''}`,
      ),
      onUndo: (removed) => appendAudit(
        unsignedSignOff(recorder), 'allergens', removed.id, 'create',
        `Allergen register item restored (undo delete): ${removed.name}${removed.category ? ` (${removed.category})` : ''}`,
      ),
    });
    if (pending) setExpandedId(null);
  };

  const deleteOutsourced = (id: string) => {
    const label = outsourced.find((p) => p.id === id)?.name ?? 'Outsourced product';
    const pending = deleteListItemWithUndo({
      label,
      id,
      getItems: () => load<OutsourcedProduct[]>(OUTSOURCED_KEY, []),
      persist: persistOutsourced,
      onDelete: (removed) => appendAudit(
        unsignedSignOff(recorder), 'allergens', removed.id, 'delete',
        `Outsourced product deleted: ${removed.name}${removed.supplier ? ` (${removed.supplier})` : ''}`,
      ),
      onUndo: (removed) => appendAudit(
        unsignedSignOff(recorder), 'allergens', removed.id, 'create',
        `Outsourced product restored (undo delete): ${removed.name}${removed.supplier ? ` (${removed.supplier})` : ''}`,
      ),
    });
    if (pending) setOutsourcedExpandedId(null);
  };

  const exportOutsourcedPdf = async () => {
    if (outsourced.length === 0) return;
    const { jsPDF, autoTable } = await loadPdfTools();
    const doc = new jsPDF({ orientation: 'landscape' });
    addPdfTitle(doc, 'Outsourced Product Allergen Register', 18);

    autoTable(doc, {
      startY: 30,
      head: [['Product', 'Supplier', 'Allergens', 'May Contain', 'Ingredients', 'Spec Sheet', 'Notes']],
      body: outsourced.map((p) => [
        p.name,
        p.supplier,
        allergenAssessment(p) === 'not-assessed' ? 'Not assessed' : p.allergens.join(', ') || 'None — assessed',
        allergenAssessment(p) === 'not-assessed' ? 'Not assessed' : p.mayContain.join(', ') || 'None — assessed',
        p.ingredients || '—',
        p.specSheetAvailable ? 'Yes' : 'No',
        p.notes || '—',
      ]),
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: TABLE_HEAD_STYLE,
      columnStyles: {
        4: { cellWidth: 60 },
      },
    });

    doc.save(`outsourced-allergens-${format(new Date(), 'yyyy-MM-dd')}.pdf`);
  };

  const allergenCheckboxGrid = (
    selected: string[],
    toggle: (a: string) => void,
  ) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {ALLERGENS.map((a) => (
        <label
          key={a}
          className="check-row flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-2.5 rounded-xl cursor-pointer transition-all active:scale-[0.97] min-w-0"
          style={{
            minHeight: 44,
            background: selected.includes(a) ? 'var(--bg-alt)' : 'transparent',
            border: '1px solid',
            borderColor: selected.includes(a) ? 'var(--navy)' : 'var(--border)',
          }}
        >
          <div
            className="check-box w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all"
            style={{
              background: selected.includes(a) ? 'var(--navy)' : 'transparent',
              border: selected.includes(a) ? 'none' : '2px solid var(--border)',
            }}
          >
            {selected.includes(a) && <Check size={13} color="#fff" strokeWidth={3} />}
          </div>
          <input
            type="checkbox"
            checked={selected.includes(a)}
            onChange={() => toggle(a)}
            className="sr-only"
            aria-label={a}
          />
          <span className="text-[13px] sm:text-sm font-medium leading-tight min-w-0" style={{ color: 'var(--text)' }}>{a}</span>
        </label>
      ))}
    </div>
  );

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: 'items', label: 'Menu Items', icon: <UtensilsCrossed size={16} /> },
    { key: 'matrix', label: 'Matrix', icon: <Grid3X3 size={16} /> },
    { key: 'outsourced', label: 'Outsourced', icon: <Package size={16} /> },
  ];

  return (
    <div className="space-y-4 content-area px-4">
      <div className="card rounded-2xl p-1.5 flex gap-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 px-1 py-2.5 sm:py-3 rounded-xl text-[11px] sm:text-sm font-semibold transition-all ${
              tab === t.key ? 'shadow-md' : ''
            }`}
            style={tab === t.key ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}
          >
            {t.icon} <span className="truncate max-w-full">{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'items' && (
        <div className="space-y-3">
          {items.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No menu items yet</p>
            </div>
          )}

          {items.map((item) => (
            <div key={item.id} className="card rounded-2xl overflow-hidden">
              <button
                type="button"
                aria-expanded={expandedId === item.id}
                aria-label={`${expandedId === item.id ? 'Hide' : 'Show'} details for ${item.name}`}
                onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                className="p-4 active:scale-[0.98] transition-transform cursor-pointer w-full text-left min-h-[44px]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{item.name}</p>
                    {item.category && (
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{item.category}</p>
                    )}
                    {item.allergens.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {item.allergens.map((a) => (
                          <span
                            key={a}
                            className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                            style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                    {(item.mayContain?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {item.mayContain!.map((a) => (
                          <span key={`mc-${a}`} className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                            style={{ background: 'transparent', color: 'var(--text-muted)', border: '1.5px dashed var(--text-muted)' }}>
                            {a} (may contain)
                          </span>
                        ))}
                      </div>
                    )}
                    {item.allergens.length === 0 && (item.mayContain?.length ?? 0) === 0 && (
                      <p className="text-xs mt-2 font-medium" style={{ color: allergenState(item) === 'reviewed-none' ? 'var(--text-faint)' : '#b45309' }}>
                        {allergenState(item) === 'reviewed-none' ? 'Reviewed — no allergens' : 'Allergens not assessed'}
                      </p>
                    )}
                  </div>
                </div>
              </button>

              {expandedId === item.id && (
                <div className="px-4 pb-4 space-y-3" style={{ borderTop: '1px solid var(--border)' }}>
                  {item.notes && (
                    <p className="text-sm pt-3 break-words" style={{ color: 'var(--text-muted)' }}>{item.notes}</p>
                  )}
                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={() => openEdit(item)}
                      className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
                    >
                      <Edit2 size={15} /> Edit
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      className="flex-1 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-white bg-red-500 active:scale-[0.97] transition-all flex items-center justify-center gap-2"
                    >
                      <Trash2 size={15} /> Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'matrix' && (
        <div className="space-y-3">
          {items.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>Add menu items to see the allergen matrix</p>
            </div>
          )}

          {items.length > 0 && (
            <div className="card rounded-2xl p-3 sm:p-4 allergen-matrix-print min-w-0">
              <p className="section-header text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-muted)' }}>
                Allergen Matrix — {format(new Date(), 'dd MMM yyyy')}
              </p>
              <div className="table-scroll">
                <table className="min-w-[600px] w-full text-xs" style={{ color: 'var(--text)' }}>
                  <thead>
                    <tr>
                      <th scope="col" className="text-left py-2 pr-3 font-semibold sticky left-0" style={{ background: 'var(--bg-card)', color: 'var(--text-muted)', minWidth: 'min(120px, 34vw)' }}>
                        Item
                      </th>
                      {ALLERGENS.map((a) => (
                        <th scope="col" key={a} className="text-center py-2 px-1 font-semibold" style={{ color: 'var(--text-muted)', minWidth: 36 }} aria-label={a} title={a}>
                          <span aria-hidden="true">{ALLERGEN_ABBR[a]}</span><span className="sr-only">{a}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id} style={{ borderTop: '1px solid var(--border)' }}>
                        <th scope="row" className="py-2 pr-3 font-medium truncate sticky left-0 text-left" style={{ background: 'var(--bg-card)', maxWidth: 'min(140px, 38vw)' }}>
                          {item.name}
                          {allergenAssessment(item) === 'not-assessed' && (
                            <span className="block text-[10px] font-semibold" style={{ color: '#b45309' }}>Not assessed</span>
                          )}
                        </th>
                        {ALLERGENS.map((a) => (
                          <td key={a} className="text-center py-2 px-1">
                            {item.allergens.some((x) => x.toLowerCase() === a.toLowerCase()) ? (
                              <><Check size={14} className="mx-auto" style={{ color: '#22c55e' }} aria-hidden="true" /><span className="sr-only">{item.name} contains {a}</span></>
                            ) : (item.mayContain ?? []).some((x) => x.toLowerCase() === a.toLowerCase()) ? (
                              <><span title="May contain" style={{ color: '#b45309' }} aria-hidden="true">~</span><span className="sr-only">{item.name} may contain {a}</span></>
                            ) : allergenAssessment(item) === 'not-assessed' ? (
                              <><span title="Not assessed" style={{ color: '#b45309' }} aria-hidden="true">?</span><span className="sr-only">{item.name} {a} not assessed</span></>
                            ) : (
                              <><span style={{ color: 'var(--text-faint)' }} aria-hidden="true">—</span><span className="sr-only">{item.name} does not contain {a}</span></>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'outsourced' && (
        <div className="space-y-3">
          {outsourced.length > 0 && (
            <button
              onClick={exportOutsourcedPdf}
              className="btn-outline w-full py-3 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Download size={15} /> Export Outsourced Allergens PDF
            </button>
          )}

          {outsourced.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No outsourced products yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>
                Track supplier products, ingredients &amp; allergens for audit compliance
              </p>
            </div>
          )}

          {outsourced.map((product) => (
            <div key={product.id} className="card rounded-2xl overflow-hidden">
              <button
                type="button"
                aria-expanded={outsourcedExpandedId === product.id}
                aria-label={`${outsourcedExpandedId === product.id ? 'Hide' : 'Show'} details for ${product.name}`}
                onClick={() => setOutsourcedExpandedId(outsourcedExpandedId === product.id ? null : product.id)}
                className="p-4 active:scale-[0.98] transition-transform cursor-pointer w-full text-left min-h-[44px]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{product.name}</p>
                      {product.specSheetAvailable ? (
                        <FileCheck size={14} style={{ color: '#22c55e', flexShrink: 0 }} />
                      ) : (
                        <FileX size={14} style={{ color: '#ef4444', flexShrink: 0 }} />
                      )}
                    </div>
                    {product.supplier && (
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{product.supplier}</p>
                    )}
                    {product.allergens.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {product.allergens.map((a) => (
                          <span
                            key={a}
                            className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                            style={{ background: 'var(--bg-alt)', color: 'var(--navy)' }}
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                    {product.mayContain.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {product.mayContain.map((a) => (
                          <span
                            key={`mc-${a}`}
                            className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                            style={{
                              background: 'transparent',
                              color: 'var(--text-muted)',
                              border: '1.5px dashed var(--text-muted)',
                            }}
                          >
                            {a} (may contain)
                          </span>
                        ))}
                      </div>
                    )}
                    {product.allergens.length === 0 && product.mayContain.length === 0 && (
                      <p className="text-xs mt-2 font-medium" style={{ color: allergenState(product) === 'reviewed-none' ? 'var(--text-faint)' : '#b45309' }}>
                        {allergenState(product) === 'reviewed-none' ? 'Reviewed — no allergens' : 'Allergens not assessed'}
                      </p>
                    )}
                  </div>
                </div>
              </button>

              {outsourcedExpandedId === product.id && (
                <div className="px-4 pb-4 space-y-3" style={{ borderTop: '1px solid var(--border)' }}>
                  {product.ingredients && (
                    <div className="pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Ingredients</p>
                      <p className="text-sm break-words" style={{ color: 'var(--text)' }}>{product.ingredients}</p>
                    </div>
                  )}
                  {product.notes && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Notes</p>
                      <p className="text-sm break-words" style={{ color: 'var(--text)' }}>{product.notes}</p>
                    </div>
                  )}
                  <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
                    Spec sheet: {product.specSheetAvailable ? 'Available' : 'Not available'} · Updated {format(new Date(product.lastUpdated), 'dd MMM yyyy')}
                  </p>
                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={() => openEditOutsourced(product)}
                      className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
                    >
                      <Edit2 size={15} /> Edit
                    </button>
                    <button
                      onClick={() => deleteOutsourced(product.id)}
                      className="flex-1 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-white bg-red-500 active:scale-[0.97] transition-all flex items-center justify-center gap-2"
                    >
                      <Trash2 size={15} /> Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'items' && (
        <button onClick={openAdd} className="fab" aria-label="Add menu item">
          <Plus size={26} />
        </button>
      )}

      {tab === 'outsourced' && (
        <button onClick={openAddOutsourced} className="fab" aria-label="Add outsourced product">
          <Plus size={26} />
        </button>
      )}

      {showSheet && (
        <>
          <div className="sheet-overlay" onClick={() => { setShowSheet(false); resetForm(); }} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label={editId ? 'Edit menu item' : 'Add menu item'}>
            <div className="sheet-handle" />
            <div className="p-4 sm:p-5 space-y-4 max-h-[calc(92dvh-2.5rem)] overflow-y-auto overscroll-contain">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                {editId ? 'Edit Menu Item' : 'Add Menu Item'}
              </h3>

              <div>
                <label htmlFor="allergen-item-name" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Name</label>
                <input
                  id="allergen-item-name"
                  type="text"
                  value={formName}
                  onChange={(e) => { setFormName(e.target.value); if (e.target.value.trim()) setNameError(null); }}
                  placeholder="e.g. Caesar Salad"
                  aria-label="Name"
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                  style={invalidFieldStyle(nameError)}
                  {...fieldA11yProps('allergen-item-name', nameError)}
                />
                <FieldError fieldId="allergen-item-name">{nameError}</FieldError>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Category</label>
                <input
                  type="text"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  placeholder="e.g. Starters, Mains, Desserts"
                  aria-label="Category"
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>Allergens</label>
                {allergenCheckboxGrid(formAllergens, toggleAllergen)}
                <label className="flex items-center gap-3 mt-3 min-h-[44px] cursor-pointer">
                  <input type="checkbox" checked={formAssessed || formAllergens.length > 0}
                    disabled={formAllergens.length > 0}
                    onChange={(e) => setFormAssessed(e.target.checked)} className="w-5 h-5" />
                  <span className="text-sm" style={{ color: 'var(--text)' }}>
                    Allergens assessed{formAllergens.length === 0 ? ' — this item contains none of the above' : ''}
                  </span>
                </label>
                {formAllergens.length === 0 && !formAssessed && (
                  <p className="text-xs mt-1" style={{ color: '#b45309' }}>
                    Without this, the item is saved as “Allergens not assessed”, not “No allergens”.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Notes</label>
                <textarea
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Cross-contamination risks, preparation notes..."
                  aria-label="Notes"
                  rows={3}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => { setShowSheet(false); resetForm(); }}
                  className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button onClick={handleSubmit} className="btn-primary flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  {editId ? 'Update' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {showOutsourcedSheet && (
        <>
          <div className="sheet-overlay" onClick={() => { setShowOutsourcedSheet(false); resetOutsourcedForm(); }} aria-hidden />
          <div className="sheet" {...outsourcedSheetProps} aria-label={outsourcedEditId ? 'Edit outsourced product' : 'Add outsourced product'}>
            <div className="sheet-handle" />
            <div className="p-4 sm:p-5 space-y-4 max-h-[calc(92dvh-2.5rem)] overflow-y-auto overscroll-contain">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                {outsourcedEditId ? 'Edit Outsourced Product' : 'Add Outsourced Product'}
              </h3>

              <div>
                <label htmlFor="outsourced-product-name" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Product Name *</label>
                <input
                  id="outsourced-product-name"
                  type="text"
                  value={opFormName}
                  onChange={(e) => { setOpFormName(e.target.value); if (e.target.value.trim()) setOpNameError(null); }}
                  placeholder="e.g. Bidfood Ham Slices"
                  aria-label="Product Name"
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                  style={invalidFieldStyle(opNameError)}
                  {...fieldA11yProps('outsourced-product-name', opNameError)}
                />
                <FieldError fieldId="outsourced-product-name">{opNameError}</FieldError>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Supplier</label>
                <input
                  type="text"
                  value={opFormSupplier}
                  onChange={(e) => setOpFormSupplier(e.target.value)}
                  placeholder="e.g. Bidfood, Pandoro, Van Hattem"
                  aria-label="Supplier"
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Ingredients</label>
                <textarea
                  value={opFormIngredients}
                  onChange={(e) => setOpFormIngredients(e.target.value)}
                  placeholder="Full ingredient list from spec sheet..."
                  aria-label="Ingredients"
                  rows={4}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>Allergens (Contains)</label>
                {allergenCheckboxGrid(opFormAllergens, toggleOpAllergen)}
              </div>

              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>May Contain (Traces)</label>
                {allergenCheckboxGrid(opFormMayContain, toggleOpMayContain)}
                <label className="flex items-center gap-3 mt-3 min-h-[44px] cursor-pointer">
                  <input type="checkbox"
                    checked={opFormAssessed || opFormAllergens.length > 0 || opFormMayContain.length > 0}
                    disabled={opFormAllergens.length > 0 || opFormMayContain.length > 0}
                    onChange={(e) => setOpFormAssessed(e.target.checked)} className="w-5 h-5" />
                  <span className="text-sm" style={{ color: 'var(--text)' }}>
                    Allergens assessed{opFormAllergens.length === 0 && opFormMayContain.length === 0 ? ' — this product contains none of the above' : ''}
                  </span>
                </label>
                {opFormAllergens.length === 0 && opFormMayContain.length === 0 && !opFormAssessed && (
                  <p className="text-xs mt-1" style={{ color: '#b45309' }}>
                    Without this, the product is saved as “Allergens not assessed”, not “No allergens”.
                  </p>
                )}
              </div>

              <div>
                <label
                  className="check-row flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-2.5 rounded-xl cursor-pointer transition-all active:scale-[0.97] min-w-0"
                  style={{
                    minHeight: 44,
                    background: opFormSpecSheet ? 'var(--bg-alt)' : 'transparent',
                    border: '1px solid',
                    borderColor: opFormSpecSheet ? 'var(--navy)' : 'var(--border)',
                  }}
                >
                  <div
                    className="check-box w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all"
                    style={{
                      background: opFormSpecSheet ? 'var(--navy)' : 'transparent',
                      border: opFormSpecSheet ? 'none' : '2px solid var(--border)',
                    }}
                  >
                    {opFormSpecSheet && <Check size={13} color="#fff" strokeWidth={3} />}
                  </div>
                  <input
                    type="checkbox"
                    checked={opFormSpecSheet}
                    onChange={() => setOpFormSpecSheet(!opFormSpecSheet)}
                    className="sr-only"
                    aria-label="Spec Sheet Available"
                  />
                  <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>Spec Sheet Available</span>
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Notes</label>
                <textarea
                  value={opFormNotes}
                  onChange={(e) => setOpFormNotes(e.target.value)}
                  placeholder="Storage requirements, cross-contact warnings..."
                  aria-label="Notes"
                  rows={3}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => { setShowOutsourcedSheet(false); resetOutsourcedForm(); }}
                  className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button onClick={handleOutsourcedSubmit} className="btn-primary flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  {outsourcedEditId ? 'Update' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <style>{`
        @media print {
          .allergen-matrix-print { break-inside: avoid; }
          .fab, .sheet, .sheet-overlay { display: none !important; }
        }
      `}</style>
    </div>
  );
}
