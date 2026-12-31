import { useState, useCallback } from 'react';
import { load, save } from '../lib/storage';
import { Plus, ChevronDown, ChevronUp, Truck, Building2, Pencil, Trash2, CheckCircle2, XCircle, AlertTriangle, Phone, Mail, Package, FileText, ExternalLink, ShieldCheck, Upload, ClipboardList, Snowflake, Thermometer, Flame, ArrowRight } from 'lucide-react';
import ItemIcon, { FL, FlCheckbox, FlPill, useNewDesign } from './ItemIcon';
import { format } from 'date-fns';
import { loadPdfTools, addPdfTitle, TABLE_HEAD_STYLE } from '../lib/exportPdf';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { toast } from '../lib/toast';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { RECEIVING_CATEGORIES, RECEIVING_UNITS, newRecordId } from '../lib/chompRecords';
import { addSupplierOrder, cancelSupplierOrder, listSupplierOrders, ordersForSupplier, type SupplierOrder, type SupplierOrderItem } from '../lib/supplierOrders';
import { parseBidfoodCsv, ordersFromRows, importSupplierOrders, bidfoodImportSizeError, MAX_BIDFOOD_IMPORT_ROWS, type ParsedImport } from '../lib/bidfoodImport';
import { listReceivingDeliveries, receivingSummary } from '../lib/deliveryRecords';
import { useSheetA11y } from './useSheetA11y';
import { isoToNz, nzToIso, formatNzDate } from '../lib/nzDate';
import { deliveryCorrectiveAction, saveCorrectiveAction, syncMirroredCorrectiveAction } from '../lib/correctiveActions';
import { applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById, type EditedMeta } from '../lib/recordEdit';
import { staffRestricted } from '../lib/roles';
import { invalidDateLabel, isValidDateStr, parseValidDate } from '../lib/openingDays';

interface Supplier extends EditedMeta {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  productsSupplied: string;
  approved: boolean;
  notes: string;
  registrationNumber: string;
  registrationType: string;
  registrationVerified: boolean;
}

interface DeliveryRecord extends EditedMeta {
  id: string;
  date: string;
  supplierId: string;
  itemsReceived: string;
  tempRequired: boolean;
  temperature: string;
  tempOk: boolean;
  conditionOk: boolean;
  packagingIntact: boolean;
  useByDateOk: boolean;
  accepted: boolean;
  correctiveAction: string;
  recordedBy: string;
}

const SUPPLIERS_KEY = STORAGE_KEYS.suppliers;
const DELIVERIES_KEY = STORAGE_KEYS.deliveries;

function emptySupplier(): Supplier {
  return { id: '', name: '', contactPerson: '', phone: '', email: '', productsSupplied: '', approved: true, notes: '', registrationNumber: '', registrationType: '', registrationVerified: false };
}

function emptyDelivery(recorder: string): DeliveryRecord {
  return {
    id: '', date: format(new Date(), 'yyyy-MM-dd'), supplierId: '', itemsReceived: '',
    tempRequired: false, temperature: '', tempOk: true, conditionOk: true,
    packagingIntact: true, useByDateOk: true, accepted: true, correctiveAction: '', recordedBy: recorder,
  };
}

function InputField({ label, value, onChange, type = 'text', placeholder = '', inputMode }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
}) {
  const isNew = useNewDesign();
  return (
    <div>
      <label className={isNew ? 'fl-label block mb-1.5' : 'block text-sm font-medium mb-1'} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : { color: 'var(--text)' }}>{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} inputMode={inputMode}
        className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} />
    </div>
  );
}

/** NZ date entry dd/mm/yyyy (storage ISO). Native type=date rendered
 * US mm/dd/yyyy in en-US browsers, so entry is text + numeric keypad. */
function NzDateField({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  const isNew = useNewDesign();
  const [text, setText] = useState(() => isoToNz(value));
  const [invalid, setInvalid] = useState(false);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) { setSeenValue(value); setText(isoToNz(value)); setInvalid(false); }
  return (
    <div>
      <label className={isNew ? 'fl-label block mb-1.5' : 'block text-sm font-medium mb-1'} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : { color: 'var(--text)' }}>{label} (dd/mm/yyyy)</label>
      <input type="text" inputMode="numeric" autoComplete="off" placeholder="28/12/2026" aria-label={`${label}, day month year`}
        value={text}
        onChange={e => {
          const v = e.target.value.replace(/[^0-9/]/g, '').slice(0, 10);
          setText(v);
          const iso = nzToIso(v);
          setInvalid(v.length === 10 && !iso);
          if (iso) onChange(iso);
        }}
        onBlur={() => { if (!nzToIso(text)) { setText(isoToNz(value)); setInvalid(false); } }}
        className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} />
      {invalid && <p role="alert" className="text-xs mt-1 text-red-500">Enter a real date as dd/mm/yyyy</p>}
    </div>
  );
}

function AreaField({ label, value, onChange, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const isNew = useNewDesign();
  return (
    <div>
      <label className={isNew ? 'fl-label block mb-1.5' : 'block text-sm font-medium mb-1'} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : { color: 'var(--text)' }}>{label}</label>
      <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={2}
        className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl resize-y" style={{ color: 'var(--text)' }} />
    </div>
  );
}

function CheckItem({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const isNew = useNewDesign();
  if (isNew) {
    return (
      <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)}
        className="fl-check-row flex w-full items-center gap-3 min-h-[52px] px-3 py-2.5 text-left"
        style={{ background: checked ? 'var(--fl-pale-soft)' : FL.surface, border: `1px solid ${checked ? FL.lime : FL.border}`, borderRadius: 16 }}>
        <FlCheckbox checked={checked} />
        <span className="flex-1 min-w-0 text-[15px] font-medium leading-snug" style={{ color: FL.ink }}>{label}</span>
        <FlPill tone={checked ? 'pass' : 'neutral'}>{checked ? 'Yes' : 'No'}</FlPill>
      </button>
    );
  }
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)}
      className={`check-row min-h-[44px] ${checked ? 'checked' : ''}`}>
      <div className="check-box">
        {checked && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
      </div>
      <span className="check-label">{label}</span>
    </button>
  );
}

function DetailRow({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="flex justify-between items-start gap-2 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
      <span className="text-sm flex items-center gap-2 shrink-0" style={{ color: 'var(--text-muted)' }}>{icon}{label}</span>
      <span className="text-sm font-medium text-right truncate min-w-0" style={{ color: 'var(--text)' }}>{value || '—'}</span>
    </div>
  );
}

const flCard: React.CSSProperties = { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' };
const limeCta: React.CSSProperties = { background: FL.lime, color: FL.onLime, borderRadius: 999, minHeight: 56, fontWeight: 700 };
const categoryLabel = (v: string) => RECEIVING_CATEGORIES.find((c) => c.value === v)?.label ?? v;
const categoryLimit = (v: string) => RECEIVING_CATEGORIES.find((c) => c.value === v)?.limit ?? '';
/** Stored dates can be invalid (imports/restores): label, never crash (B5). */
const dateLabel = (value: string, pattern: string): string => {
  const d = parseValidDate(value);
  return d ? format(d, pattern) : invalidDateLabel(value);
};
const nzDateLabel = (value: string): string =>
  isValidDateStr(value) ? formatNzDate(value) : invalidDateLabel(value);

export default function SuppliersDeliveries({ recorder, onEditReceiving }: {
  recorder: string;
  /** Open a receiving record in Daily Records for editing (E1). */
  onEditReceiving?: (id: string) => void;
}) {
  const isNew = useNewDesign();
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => load(SUPPLIERS_KEY, []));
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>(() => load(DELIVERIES_KEY, []));
  const [receiving] = useState(listReceivingDeliveries);
  const [activeTab, setActiveTab] = useState<'suppliers' | 'orders' | 'deliveries'>(isNew ? 'deliveries' : 'suppliers');
  const [showSheet, setShowSheet] = useState(false);
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [editingDeliveryId, setEditingDeliveryId] = useState<string | null>(null);
  const [supplierForm, setSupplierForm] = useState<Supplier>(emptySupplier());
  const [deliveryForm, setDeliveryForm] = useState<DeliveryRecord>(emptyDelivery(recorder));
  const [deliveryOrderId, setDeliveryOrderId] = useState('');
  const [selectedDeliveryItems, setSelectedDeliveryItems] = useState<string[]>([]);
  const [orders, setOrders] = useState<SupplierOrder[]>(() => listSupplierOrders());
  const [orderSupplierId, setOrderSupplierId] = useState('');
  const [orderDate, setOrderDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [orderRef, setOrderRef] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderItems, setOrderItems] = useState<SupplierOrderItem[]>([{ id: newRecordId(), name: '', quantity: '', unit: 'packs', storageClass: 'chilled' }]);
  const [orderError, setOrderError] = useState('');
  const saveOrder = () => {
    const supplier = suppliers.find((x) => x.id === orderSupplierId);
    const order: SupplierOrder = { id: newRecordId(), supplierId: supplier?.id ?? '', supplierName: supplier?.name ?? '', expectedDate: orderDate, reference: orderRef.trim(), notes: orderNotes.trim(), items: orderItems, status: 'expected', createdAt: new Date().toISOString(), createdBy: recorder };
    const result = addSupplierOrder(order, pinSessionSignOff() ?? unsignedSignOff(recorder));
    if (result.errors.length) { setOrderError(result.errors.join(' · ')); return; }
    if (!result.saved) { setOrderError('Could not save on this device.'); return; }
    setOrders(listSupplierOrders()); setOrderError(''); setOrderRef(''); setOrderNotes('');
    setOrderItems([{ id: newRecordId(), name: '', quantity: '', unit: 'packs', storageClass: 'chilled' }]);
    toast.success('Expected order saved — staff can receive it under Delivery arrived');
  };

  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<ParsedImport | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const bidfoodSupplier = suppliers.find((s) => /bidfood/i.test(s.name));
  const previewImport = (parsed: ParsedImport) => { setImportPreview(parsed); setImportMsg(parsed.errors.join(' · ')); };
  const onImportFile = async (file: File) => {
    const opts = { supplierName: bidfoodSupplier?.name ?? 'Bidfood', supplierId: bidfoodSupplier?.id ?? '', fallbackDate: format(new Date(), 'yyyy-MM-dd'), createdBy: recorder };
    // Size cap before reading/parsing — an oversized XLSX never reaches
    // the Excel parser (zip-bomb / hang risk on a café tablet).
    const sizeError = bidfoodImportSizeError(file.size);
    if (sizeError) { setImportPreview(null); setImportMsg(sizeError); return; }
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const ExcelJS = (await import('exceljs')).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const rows: string[][] = [];
        wb.worksheets[0]?.eachRow((r) => {
          // Stop collecting past the row cap; ordersFromRows then
          // refuses with the clear row-limit error.
          if (rows.length > MAX_BIDFOOD_IMPORT_ROWS) return;
          rows.push((r.values as unknown[]).slice(1).map((v) => v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String((v as { text?: string }).text ?? v)));
        });
        previewImport(ordersFromRows(rows, opts));
      } else previewImport(parseBidfoodCsv(await file.text(), opts));
    } catch { setImportMsg('Could not read that file — use Bidfood OrderLines CSV or XLSX.'); }
  };
  const runImport = () => {
    if (!importPreview?.orders.length) return;
    if (!bidfoodSupplier) persistSuppliers([...suppliers, { ...emptySupplier(), id: crypto.randomUUID(), name: 'Bidfood', productsSupplied: 'Imported orders' }]);
    const res = importSupplierOrders(importPreview.orders, pinSessionSignOff() ?? unsignedSignOff(recorder));
    setOrders(listSupplierOrders()); setImportPreview(null); setImportText('');
    setImportMsg(`${res.imported} order(s) imported${res.duplicates ? `, ${res.duplicates} duplicate(s) skipped` : ''}${res.errors.length ? ` — ${res.errors.join(' · ')}` : ''}. Staff receive under Delivery arrived.`);
    if (res.imported) toast.success('Bidfood orders imported');
  };

  const persistSuppliers = useCallback((s: Supplier[]) => { setSuppliers(s); return save(SUPPLIERS_KEY, s); }, []);
  const persistDeliveries = useCallback((d: DeliveryRecord[]) => { setDeliveries(d); return save(DELIVERIES_KEY, d); }, []);

  const openAddSupplier = () => { setEditingSupplier(null); setSupplierForm(emptySupplier()); setShowSheet(true); };
  const openEditSupplier = (s: Supplier) => { setEditingSupplier(s); setSupplierForm({ ...s }); setShowSheet(true); };
  const openEditDelivery = (d: DeliveryRecord) => {
    if (staffRestricted()) return;
    setEditingDeliveryId(d.id);
    setDeliveryOrderId('');
    setSelectedDeliveryItems([]);
    setDeliveryForm({ ...emptyDelivery(recorder), ...d });
    setShowSheet(true);
  };
  const openAddDelivery = () => {
    setEditingDeliveryId(null);
    const open = orders.filter((o) => o.status === 'expected');
    if (open.length === 1) {
      const o = open[0];
      const supplier = suppliers.find((x) => x.id === o.supplierId) ?? suppliers.find((x) => x.name.trim().toLowerCase() === o.supplierName.trim().toLowerCase());
      setDeliveryOrderId(o.id);
      setSelectedDeliveryItems(o.items.map((i) => i.id));
      setDeliveryForm({ ...emptyDelivery(recorder), supplierId: supplier?.id ?? '', itemsReceived: o.items.map((i) => `${i.name} ×${i.quantity} ${i.unit}`).join(', ') });
    } else {
      setDeliveryOrderId(''); setSelectedDeliveryItems([]);
      setDeliveryForm(emptyDelivery(recorder));
    }
    setShowSheet(true);
  };
  const applyDeliveryOrder = (o: SupplierOrder, supplierId: string) => {
    setDeliveryOrderId(o.id);
    setSelectedDeliveryItems(o.items.map((i) => i.id));
    setDeliveryForm((prev) => ({ ...prev, supplierId, itemsReceived: o.items.map((i) => `${i.name} ×${i.quantity} ${i.unit}`).join(', ') }));
  };
  const chooseDeliverySupplier = (supplierId: string) => {
    // Editing an existing record never pulls in an expected order.
    if (editingDeliveryId) { setDeliveryForm((prev) => ({ ...prev, supplierId })); return; }
    const supplier = suppliers.find((x) => x.id === supplierId);
    const matches = ordersForSupplier(orders.filter((o) => o.status === 'expected'), supplierId, supplier?.name ?? '');
    if (matches.length >= 1) applyDeliveryOrder(matches[0], supplierId);
    else { setDeliveryOrderId(''); setSelectedDeliveryItems([]); setDeliveryForm((prev) => ({ ...prev, supplierId })); }
  };

  const saveSupplier = () => {
    if (!supplierForm.name.trim()) return;
    if (editingSupplier) {
      const edited = applyRecordEdit(editingSupplier, { ...supplierForm }, recorder);
      if (!persistSuppliers(replaceRecordById(suppliers, edited))) {
        toast.error('Supplier could not be saved — device storage may be full.');
        return;
      }
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'suppliers', edited.id, 'edit',
        `Supplier edited: ${recordEditDiff(editingSupplier, edited, { redact: ['phone', 'email', 'contactPerson'] })}`);
    } else {
      persistSuppliers([...suppliers, { ...supplierForm, id: crypto.randomUUID() }]);
    }
    setShowSheet(false);
    toast.success(editingSupplier ? 'Supplier saved' : 'Supplier added');
  };

  const deleteSupplier = (id: string) => {
    const name = suppliers.find(s => s.id === id)?.name ?? 'Supplier';
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    const pending = deleteListItemWithUndo({
      label: name,
      id,
      getItems: () => load<Supplier[]>(SUPPLIERS_KEY, []),
      persist: persistSuppliers,
      onDelete: (removed) => appendAudit(signOff, 'suppliers', removed.id, 'delete', `Supplier deleted: ${removed.name}`),
      onUndo: (removed) => appendAudit(signOff, 'suppliers', removed.id, 'create', `Supplier restored (undo delete): ${removed.name}`),
    });
    if (pending) setShowSheet(false);
  };

  const deliveryProblems = [
    ...(!deliveryForm.conditionOk ? ['Condition not OK (damaged)'] : []),
    ...(!deliveryForm.packagingIntact ? ['Packaging not intact'] : []),
    ...(!deliveryForm.useByDateOk ? ['Use-by date not acceptable'] : []),
    ...(deliveryForm.tempRequired && !deliveryForm.tempOk ? ['Temperature not acceptable'] : []),
    ...(!deliveryForm.accepted ? ['Delivery rejected'] : []),
  ];
  const problemWithoutAction = deliveryProblems.length > 0 && !deliveryForm.correctiveAction.trim();

  const saveDelivery = () => {
    if (!deliveryForm.supplierId || !deliveryForm.itemsReceived.trim()) return;
    // A problem delivery without a corrective action is incomplete
    // evidence — it must not save (B4).
    if (problemWithoutAction) return;
    if (editingDeliveryId) {
      if (staffRestricted()) return;
      const original = deliveries.find((d) => d.id === editingDeliveryId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, { ...deliveryForm, recordedBy: original.recordedBy }, recorder);
      if (!persistDeliveries(replaceRecordById(deliveries, edited))) {
        toast.error('Delivery record could not be saved — device storage may be full.');
        return;
      }
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'suppliers', edited.id, 'edit',
        `Delivery record edited (${getSupplierName(edited.supplierId)}): ${recordEditDiff(original, edited)}`);
      // Keep the unified corrective register in sync with the edit.
      const mirror = deliveryCorrectiveAction({
        deliveryId: edited.id, date: edited.date,
        supplierName: getSupplierName(edited.supplierId),
        itemsReceived: edited.itemsReceived, problems: deliveryProblems,
        accepted: edited.accepted, correctiveAction: edited.correctiveAction,
        handledBy: original.recordedBy || recorder,
      });
      const synced = syncMirroredCorrectiveAction(`delivery:${edited.id}`, mirror);
      if (synced !== 'none') {
        appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'corrective', edited.id, 'edit',
          `Delivery corrective action ${synced} after delivery edit (${getSupplierName(edited.supplierId)} ${edited.date})`);
      }
      toast.success('Delivery record saved');
      setEditingDeliveryId(null);
      setShowSheet(false);
      return;
    }
    const record = { ...deliveryForm, id: crypto.randomUUID(), recordedBy: recorder };
    persistDeliveries([record, ...deliveries]);
    // Mirror into the unified corrective register (idempotent by
    // delivery id) so exceptions/follow-up/verifier counts see it,
    // not just this screen's embedded free text.
    const entry = deliveryCorrectiveAction({
      deliveryId: record.id,
      date: record.date,
      supplierName: getSupplierName(record.supplierId),
      itemsReceived: record.itemsReceived,
      problems: deliveryProblems,
      accepted: record.accepted,
      correctiveAction: record.correctiveAction,
      handledBy: recorder,
    });
    if (entry) {
      saveCorrectiveAction(entry);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'corrective', record.id, 'create',
        `Delivery corrective action: ${entry.whatHappened} → ${entry.actionTaken}`);
    }
    setShowSheet(false);
  };

  const deleteDelivery = (id: string) => {
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    deleteListItemWithUndo({
      label: 'Delivery record',
      id,
      getItems: () => load<DeliveryRecord[]>(DELIVERIES_KEY, []),
      persist: persistDeliveries,
      onDelete: (removed) => appendAudit(signOff, 'suppliers', removed.id, 'delete',
        `Delivery record deleted: ${getSupplierName(removed.supplierId)} ${removed.date} — ${removed.itemsReceived}`),
      onUndo: (removed) => appendAudit(signOff, 'suppliers', removed.id, 'create',
        `Delivery record restored (undo delete): ${getSupplierName(removed.supplierId)} ${removed.date} — ${removed.itemsReceived}`),
    });
  };

  const getSupplierName = (id: string) => suppliers.find(s => s.id === id)?.name || 'Unknown';
  const nextExpected = [...orders].filter((o) => o.status === 'expected' && isValidDateStr(o.expectedDate)).sort((a, b) => a.expectedDate.localeCompare(b.expectedDate))[0];

  const exportSuppliersPDF = async () => {
    const { jsPDF, autoTable } = await loadPdfTools();
    const doc = new jsPDF();
    addPdfTitle(doc, 'Approved Supplier List');

    autoTable(doc, {
      startY: 32,
      head: [['Supplier', 'MPI Reg #', 'Type', 'Verified', 'Contact', 'Phone', 'Products', 'Approved']],
      body: suppliers.map(s => [
        s.name,
        s.registrationNumber || '—',
        s.registrationType || '—',
        s.registrationVerified ? 'Yes' : 'No',
        s.contactPerson || '—',
        s.phone || '—',
        s.productsSupplied || '—',
        s.approved ? 'Yes' : 'No',
      ]),
      styles: { fontSize: 8 },
      headStyles: TABLE_HEAD_STYLE,
    });

    doc.save(`suppliers-${format(new Date(), 'yyyy-MM-dd')}.pdf`);
  };

  return (
    <div className={`space-y-4 content-area px-4 p-4 pb-24 ${isNew ? 'mx-auto w-full max-w-3xl' : ''}`}>
      {isNew ? (
        <div className="flex flex-wrap items-start justify-between gap-3 pt-2">
          <div className="min-w-0">
            <p className="fl-label" style={{ color: FL.limeDeep, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Suppliers &amp; deliveries</p>
            <h1 className="text-[32px] leading-tight font-bold" style={{ color: FL.ink }}>Delivery Receiving</h1>
            <p className="text-sm mt-1" style={{ color: FL.muted }}>Check deliveries in, keep expected orders and approved suppliers up to date.</p>
          </div>
          {nextExpected && (
            <span className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-semibold" style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}>
              <Truck size={16} style={{ color: FL.limeDeep }} />
              {nextExpected.supplierName} Delivery · Due {dateLabel(nextExpected.expectedDate, 'EEE d MMM')}
            </span>
          )}
        </div>
      ) : null}

      <div className="flex gap-2">
        <button type="button" onClick={() => setActiveTab('deliveries')}
          className={isNew ? 'flex-1 min-h-[48px] px-4 py-3 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition-all' : `flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'deliveries' ? 'btn-primary' : 'btn-outline'}`}
          style={isNew ? (activeTab === 'deliveries' ? { background: FL.lime, color: FL.onLime } : { background: FL.surface, color: FL.muted, border: `1px solid ${FL.border}` }) : undefined}>
          <Truck size={16} /> Deliveries{deliveries.length + receiving.length ? ` (${deliveries.length + receiving.length})` : ''}
        </button>
        <button type="button" onClick={() => setActiveTab('orders')}
          className={isNew ? 'flex-1 min-h-[48px] px-4 py-3 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition-all' : `flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'orders' ? 'btn-primary' : 'btn-outline'}`}
          style={isNew ? (activeTab === 'orders' ? { background: FL.lime, color: FL.onLime } : { background: FL.surface, color: FL.muted, border: `1px solid ${FL.border}` }) : undefined}>
          <ClipboardList size={16} /> Orders{orders.filter(o=>o.status==='expected').length ? ` (${orders.filter(o=>o.status==='expected').length})` : ''}
        </button>
        <button type="button" onClick={() => setActiveTab('suppliers')}
          className={isNew ? 'flex-1 min-h-[48px] px-4 py-3 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition-all' : `flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'suppliers' ? 'btn-primary' : 'btn-outline'}`}
          style={isNew ? (activeTab === 'suppliers' ? { background: FL.lime, color: FL.onLime } : { background: FL.surface, color: FL.muted, border: `1px solid ${FL.border}` }) : undefined}>
          <Building2 size={16} /> Suppliers
        </button>
      </div>

      {activeTab === 'suppliers' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              MPI requires an approved supplier list with contact details. Keep this up to date.
            </p>
            {suppliers.length > 0 && (
              <button type="button" onClick={exportSuppliersPDF}
                className="btn-outline min-h-[36px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0"
                title="Export supplier list as PDF">
                <FileText size={14} /> Export PDF
              </button>
            )}
          </div>
          {suppliers.length === 0 ? (
            <div className={`${isNew ? 'fl-card' : 'card shadow-sm'} rounded-2xl p-8 text-center`} style={isNew ? flCard : { color: 'var(--text)' }}>
              <Building2 size={32} className="mx-auto mb-2 opacity-30" style={isNew ? { color: FL.limeDeep, opacity: 1 } : undefined} />
              <p className="font-medium" style={{ color: 'var(--text-muted)' }}>No suppliers added yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Tap + to add your first supplier</p>
            </div>
          ) : (
            suppliers.map(s => {
              const isExpanded = expandedId === s.id;
              return (
                <div key={s.id} className={`${isNew ? 'fl-card' : 'card shadow-sm'} rounded-2xl overflow-hidden`} style={isNew ? flCard : undefined}>
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : s.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {isNew ? <ItemIcon icon={Building2} /> : (
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: s.approved ? 'rgba(52,211,153,0.15)' : 'rgba(245,158,11,0.15)' }}>
                          {s.approved ? <CheckCircle2 size={16} className="text-green-500" /> : <AlertTriangle size={16} className="text-amber-500" />}
                        </div>)}
                        <div className="min-w-0">
                          <p className={`${isNew ? 'text-[15px]' : 'text-sm'} font-semibold truncate`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>{s.name}</p>
                          <p className="text-xs truncate" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>{s.productsSupplied || 'No products listed'}</p>
                        </div>
                      </div>
                    </div>
                    {isNew && <FlPill tone={s.approved ? 'pass' : 'warn'}>{s.approved ? '✓ Approved' : 'Pending'}</FlPill>}
                    {isExpanded ? <ChevronUp size={18} style={{ color: isNew ? FL.muted : 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: isNew ? FL.muted : 'var(--text-faint)' }} />}
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-1" style={{ borderTop: `1px solid ${isNew ? FL.border : 'var(--border)'}` }}>
                      <DetailRow label="Contact" value={s.contactPerson} icon={<Building2 size={13} />} />
                      <DetailRow label="Phone" value={s.phone} icon={<Phone size={13} />} />
                      <DetailRow label="Email" value={s.email} icon={<Mail size={13} />} />
                      <DetailRow label="MPI Reg #" value={s.registrationNumber} icon={<FileText size={13} />} />
                      <DetailRow label="Reg Type" value={s.registrationType} icon={<FileText size={13} />} />
                      <DetailRow label="Verified" value={s.registrationVerified ? 'Verified' : 'Not Verified'} icon={s.registrationVerified ? <ShieldCheck size={13} className="text-green-500" /> : <AlertTriangle size={13} className="text-amber-500" />} />
                      <DetailRow label="Products" value={s.productsSupplied} icon={<Package size={13} />} />
                      <DetailRow label="Status" value={s.approved ? 'Approved' : 'Pending Approval'} icon={s.approved ? <CheckCircle2 size={13} className="text-green-500" /> : <AlertTriangle size={13} className="text-amber-500" />} />
                      {s.notes && <DetailRow label="Notes" value={s.notes} />}
                      <div className="flex gap-2 mt-3 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                        <button type="button" onClick={() => openEditSupplier(s)} className="flex-1 min-h-[44px] px-4 rounded-xl btn-outline flex items-center justify-center gap-2 text-sm font-medium">
                          <Pencil size={14} /> Edit
                        </button>
                        <button type="button" onClick={() => deleteSupplier(s.id)} className="min-h-[44px] px-4 rounded-xl text-red-500 hover-danger flex items-center justify-center gap-2 text-sm font-medium">
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}


      {activeTab === 'orders' && (
        <div className="space-y-3">
          <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-4 space-y-3`} style={isNew ? flCard : undefined}>
            <div className="flex items-center gap-3">
              {isNew && <ItemIcon icon={Upload} />}
              <div className="min-w-0">
                {isNew && <p className="fl-label" style={{ color: FL.limeDeep, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Expected orders</p>}
                <h3 className="font-bold" style={{ color: isNew ? FL.ink : 'var(--text)' }}>Import Bidfood order (CSV / XLSX)</h3>
              </div>
            </div>
            <p className="text-sm" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>MyBidfood → Accounts → Report Exports → OrderLines → Export now (CSV). Upload or paste it here — items, qty, date and order ref become expected orders automatically. Duplicates are skipped.</p>
            <label className={`${isNew ? '' : 'btn-outline'} w-full min-h-[52px] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer`}
              style={isNew ? { background: 'var(--fl-pale-soft)', border: `1.5px dashed ${FL.lime}`, borderRadius: 16, color: FL.limeDeep } : undefined}>
              {isNew && <Upload size={18} />} Upload OrderLines file
              <input type="file" accept=".csv,.xlsx,.txt,.tsv" className="hidden" aria-label="Upload Bidfood OrderLines file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportFile(f); e.target.value = ''; }} />
            </label>
            <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={3} placeholder="…or paste CSV here" aria-label="Paste Bidfood CSV"
              className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl" style={{ color: 'var(--text)' }} />
            {importText.trim() && <button type="button" onClick={() => previewImport(parseBidfoodCsv(importText, { supplierName: bidfoodSupplier?.name ?? 'Bidfood', supplierId: bidfoodSupplier?.id ?? '', fallbackDate: format(new Date(), 'yyyy-MM-dd'), createdBy: recorder }))} className={`${isNew ? '' : 'btn-outline'} w-full min-h-[48px] rounded-full text-sm font-semibold`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink } : undefined}>Preview pasted CSV</button>}
            {importPreview && importPreview.orders.length > 0 && (
              <div className={`${isNew ? 'fl-card' : ''} rounded-2xl p-3 space-y-2`} style={isNew ? { ...flCard, background: FL.paper } : { background: 'var(--bg-alt)' }}>
                {importPreview.orders.map((o) => isNew ? (
                  <div key={o.id} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                      <span className="flex items-center gap-2 font-semibold text-[15px]" style={{ color: FL.ink }}><Truck size={18} style={{ color: FL.limeDeep }} />{o.supplierName}{o.reference ? ` · ${o.reference}` : ''}</span>
                      <FlPill tone="neutral">Due {nzDateLabel(o.expectedDate)}</FlPill>
                    </div>
                    {o.items.map((i) => (
                      <div key={i.id} className="fl-check-row flex items-center gap-3 py-2.5" style={{ borderTop: `1px solid ${FL.border}` }}>
                        <ItemIcon name={i.name} category={i.storageClass} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-medium leading-snug break-words" style={{ color: FL.ink }}>{i.name}</span>
                          <span className="block text-xs" style={{ color: FL.muted }}>{categoryLabel(i.storageClass)} · {categoryLimit(i.storageClass)}</span>
                        </span>
                        <span className="text-[15px] font-semibold tabular-nums whitespace-nowrap" style={{ color: FL.muted }}>x{i.quantity} {i.unit}</span>
                        <FlPill tone="neutral">Expected</FlPill>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p key={o.id} className="text-sm" style={{ color: 'var(--text)' }}>
                    <strong>{o.supplierName}{o.reference ? ` · ${o.reference}` : ''}</strong> · {o.expectedDate} · {o.items.map((i) => `${i.name} ×${i.quantity} ${i.unit} (${i.storageClass})`).join(', ')}
                  </p>
                ))}
                {importPreview.skippedRows > 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{importPreview.skippedRows} row(s) skipped (no product/qty).</p>}
                <button type="button" onClick={runImport} className={`${isNew ? 'flex items-center justify-center gap-2' : 'btn-primary'} w-full min-h-[44px] rounded-xl text-sm font-semibold`} style={isNew ? limeCta : undefined}>Import {importPreview.orders.length} expected order(s){isNew && <ArrowRight size={18} />}</button>
              </div>
            )}
            {importMsg && <p role="status" className="text-sm" style={{ color: 'var(--text-muted)' }}>{importMsg}</p>}
          </div>
          <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-4 space-y-3`} style={isNew ? flCard : undefined}>
            <div className="flex items-center gap-3">
              {isNew && <ItemIcon icon={ClipboardList} />}
              <h3 className="font-bold" style={{ color: isNew ? FL.ink : 'var(--text)' }}>New expected order</h3>
            </div>
            <p className="text-sm" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>Manager: enter what you ordered. When it arrives, staff tap Delivery arrived, pick this order, and check item by item. Local only — nothing is sent to the supplier.</p>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Supplier *</label>
              <select value={orderSupplierId} onChange={e=>setOrderSupplierId(e.target.value)} className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} aria-label="Order supplier">
                <option value="">Select supplier…</option>
                {suppliers.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {suppliers.length===0 && <p className="text-xs mt-1 text-amber-500">Add a supplier first in Suppliers tab.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <NzDateField label="Expected date" value={orderDate} onChange={setOrderDate} />
              <InputField label="Order / invoice reference" value={orderRef} onChange={setOrderRef} placeholder="Optional" />
            </div>
            <div className="space-y-2">
              <span className={`${isNew ? 'fl-label' : ''} block text-sm font-medium`} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : { color: 'var(--text)' }}>Expected items</span>
              {orderItems.map((item,i)=>(
                <div key={item.id} className={`${isNew ? 'fl-check-row' : ''} rounded-2xl p-3 space-y-2`} style={isNew ? { background: item.name.trim() && item.quantity.trim() ? 'var(--fl-pale-soft)' : FL.paper, border: `1px solid ${FL.border}` } : { background: 'var(--bg-alt)' }}>
                  <div className="flex items-center gap-2.5">
                    {isNew && <><FlCheckbox checked={!!(item.name.trim() && item.quantity.trim())} /><ItemIcon name={item.name} category={item.storageClass} /></>}
                    <input value={item.name} placeholder="Item name *" aria-label={`Expected item ${i+1} name`} onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,name:e.target.value}:x))} className="glass-input flex-1 min-w-0 min-h-[44px] px-3 rounded-xl" style={{ color: 'var(--text)' }} />
                    {orderItems.length>1 && <button type="button" aria-label="Remove expected item" onClick={()=>setOrderItems(orderItems.filter(x=>x.id!==item.id))} className="w-11 min-h-[44px] text-red-500"><Trash2 size={18}/></button>}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={item.quantity} placeholder="Qty *" inputMode="decimal" aria-label={`Expected item ${i+1} quantity`} onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,quantity:e.target.value}:x))} className="glass-input min-w-0 min-h-[44px] px-3 rounded-xl" style={{ color: 'var(--text)' }} />
                    <select value={item.unit} aria-label="Unit" onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,unit:e.target.value}:x))} className="glass-input min-w-0 min-h-[44px] px-2 rounded-xl" style={{ color: 'var(--text)' }}>{RECEIVING_UNITS.map(u=><option key={u} value={u}>{u}</option>)}</select>
                    <select value={item.storageClass} aria-label="Category" onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,storageClass:e.target.value as SupplierOrderItem['storageClass']}:x))} className="glass-input min-w-0 min-h-[44px] px-2 rounded-xl" style={{ color: 'var(--text)' }}>{RECEIVING_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select>
                  </div>
                  {isNew && <div className="flex items-center gap-2"><FlPill tone="neutral">{categoryLabel(item.storageClass)}</FlPill><span className="fl-temp-chip text-xs font-semibold" style={{ color: FL.limeDeep }}>{categoryLimit(item.storageClass)}</span>{item.name.trim() && item.quantity.trim() && <span className="ml-auto text-[13px] font-bold" style={{ color: FL.ink }}>{item.quantity} {item.unit}</span>}</div>}
                </div>
              ))}
              <button type="button" onClick={()=>setOrderItems([...orderItems,{id:newRecordId(),name:'',quantity:'',unit:'packs',storageClass:'chilled'}])} className={`${isNew ? '' : 'btn-outline'} w-full min-h-[48px] rounded-full text-sm font-semibold`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, color: FL.limeDeep } : undefined}>+ Add expected item</button>
            </div>
            <AreaField label="Notes" value={orderNotes} onChange={setOrderNotes} placeholder="Optional delivery notes" />
            {orderError && <p role="alert" className="text-sm text-red-500">{orderError}</p>}
            <button type="button" onClick={saveOrder} className={`${isNew ? 'flex items-center justify-center gap-2' : 'btn-primary'} w-full min-h-[44px] rounded-xl text-sm font-semibold`} style={isNew ? limeCta : undefined}>Save expected order{isNew && <ArrowRight size={18} />}</button>
          </div>
          {orders.length===0 ? <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-8 text-center`} style={isNew ? flCard : undefined}><p style={{color:isNew ? FL.muted : 'var(--text-muted)'}}>No supplier orders yet</p></div> :
            orders.map(o=>(
              <div key={o.id} className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-4 space-y-1`} style={isNew ? flCard : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2.5 font-semibold min-w-0" style={{color:isNew ? FL.ink : 'var(--text)'}}>{isNew && <ItemIcon icon={Truck} />}<span className="truncate">{o.supplierName}{o.reference?` · ${o.reference}`:''}</span></p>
                  {isNew ? <FlPill tone={o.status==='received' ? 'pass' : o.status==='cancelled' ? 'fail' : 'warn'}>{o.status}</FlPill> : <span className="text-xs font-bold px-2 py-1 rounded-full" style={{background:'var(--bg-alt)',color:'var(--text)'}}>{o.status}</span>}
                </div>
                {isNew ? (
                  <>
                    <p className="text-[13px] font-medium" style={{color:FL.muted}}>Due {nzDateLabel(o.expectedDate)} · {o.items.length} item{o.items.length===1?'':'s'}</p>
                    <div>
                      {o.items.map(i=>(
                        <div key={i.id} className="fl-check-row flex items-center gap-3 py-2.5" style={{ borderTop: `1px solid ${FL.border}` }}>
                          <ItemIcon name={i.name} category={i.storageClass} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[15px] font-medium leading-snug break-words" style={{color:FL.ink}}>{i.name}</span>
                            <span className="block text-xs" style={{color:FL.muted}}>{categoryLabel(i.storageClass)} · {categoryLimit(i.storageClass)}</span>
                          </span>
                          <span className="text-[15px] font-semibold tabular-nums whitespace-nowrap" style={{color:FL.muted}}>x{i.quantity} {i.unit}</span>
                          <FlPill tone={o.status==='received' ? 'pass' : 'neutral'}>{o.status==='received' ? '✓ Checked' : 'Expected'}</FlPill>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-sm" style={{color:'var(--text-muted)'}}>Expected {nzDateLabel(o.expectedDate)} · {o.items.map(i=>`${i.name} ${i.quantity} ${i.unit}`).join(', ')}</p>
                )}
                {o.outcomeSummary && <p className="text-sm" style={{color:'var(--text-muted)'}}>{o.outcomeSummary}{o.receivedBy?` · ${o.receivedBy}`:''}</p>}
                {o.status==='expected' && <button type="button" onClick={()=>{ if(cancelSupplierOrder(o.id,pinSessionSignOff()??unsignedSignOff(recorder))) setOrders(listSupplierOrders()); }} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel order</button>}
              </div>
            ))}
        </div>
      )}

      {activeTab === 'deliveries' && (
        <div className="space-y-3">
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            MPI requires you to check deliveries are safe, undamaged, at correct temperature, and not past use-by date.
          </p>
          {deliveries.length + receiving.length === 0 ? (
            <div className={`${isNew ? 'fl-card' : 'card shadow-sm'} rounded-2xl p-8 text-center`} style={isNew ? flCard : { color: 'var(--text)' }}>
              {isNew
                ? <span className="mx-auto mb-3 grid w-fit"><ItemIcon icon={Truck} /></span>
                : <Truck size={32} className="mx-auto mb-2 opacity-30" />}
              <p className="font-semibold" style={{ color: isNew ? FL.ink : 'var(--text-muted)' }}>No delivery records yet</p>
              <p className="text-[13px] mt-1" style={{ color: isNew ? FL.muted : 'var(--text-faint)' }}>Record a delivery, or receive an expected order from Delivery arrived</p>
              <button type="button" onClick={openAddDelivery} className="mt-4 inline-flex items-center gap-2 min-h-[52px] px-6 rounded-full text-[15px] font-bold" style={isNew ? { background: FL.lime, color: FL.onLime } : undefined}>+ Record a delivery</button>
            </div>
          ) : (<>
            {receiving.map(r => {
              const chilled = r.items.filter((i) => i.storageClass === 'chilled');
              const frozen = r.items.filter((i) => i.storageClass === 'frozen');
              const hot = r.items.filter((i) => i.storageClass === 'hot');
              const chilledTemps = chilled.map((i) => i.tempC).filter((t): t is number => t != null);
              const hotTemps = hot.map((i) => i.tempC).filter((t): t is number => t != null);
              const frozenFirm = frozen.length === 0 ? null : r.groupedDelivery ? r.groupedDelivery.frozenSolid : frozen.some((i) => i.frozenFirm === false) ? false : frozen.every((i) => i.frozenFirm === true) ? true : null;
              if (!isNew) return (
              <div key={r.id} className="card rounded-2xl p-4 space-y-1">
                <div className="flex justify-between gap-2"><p className="font-semibold" style={{color:'var(--text)'}}>{r.supplierName}{r.orderReference ? ` · ${r.orderReference}` : ''}</p><span className={`text-xs font-bold px-2 py-1 rounded-full ${r.problems ? 'badge-danger' : 'badge-success'}`}>{r.problems ? 'Problem' : 'Received'}</span></div>
                <p className="text-xs" style={{color:'var(--text-muted)'}}>{dateLabel(r.date, 'EEE dd MMM yyyy')} · {r.recorder}</p>
                <p className="text-sm" style={{color:'var(--text-muted)'}}>{receivingSummary(r)}</p>
                {r.problems && <p className="text-sm text-red-500">{r.problemDetail} · {r.correctiveAction}</p>}
                {!staffRestricted() && onEditReceiving && (
                  <button type="button" onClick={() => onEditReceiving(r.id)} className="min-h-[44px] px-3 rounded-xl btn-outline inline-flex items-center gap-2 text-sm font-medium">
                    <Pencil size={14} /> Edit
                  </button>
                )}
              </div>
              );
              return (
              <div key={r.id} className="fl-card rounded-2xl p-4 space-y-3" style={flCard}>
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2.5 font-semibold min-w-0" style={{color:FL.ink}}><ItemIcon icon={Truck} /><span className="truncate">{r.supplierName}{r.orderReference ? ` · ${r.orderReference}` : ''}</span></p>
                  <FlPill tone={r.problems ? 'fail' : 'pass'}>{r.problems ? 'Problem' : 'Received'}</FlPill>
                </div>
                <p className="text-[13px] font-medium" style={{color:FL.muted}}>{dateLabel(r.date, 'EEE dd MMM yyyy')} · Received by {r.recorder}</p>
                <div>
                  {r.items.map((i) => {
                    const ok = !i.condition || i.condition === 'ok';
                    return (
                      <div key={i.id} className="fl-check-row flex flex-wrap items-center gap-3 py-2.5" style={{ borderTop: `1px solid ${FL.border}` }}>
                        <FlCheckbox checked={ok} />
                        <ItemIcon name={i.name} category={i.storageClass} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-medium leading-snug break-words" style={{color:FL.ink}}>{i.name}</span>
                          <span className="block text-xs" style={{color:FL.muted}}>{categoryLabel(i.storageClass)}{i.batch ? ` · Batch ${i.batch}` : ''}</span>
                        </span>
                        {i.tempC != null && <span className="fl-temp-chip rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap" style={{ background: FL.pale, color: FL.limeDeep }}>{i.tempC}°C</span>}
                        <span className="text-[15px] font-semibold tabular-nums whitespace-nowrap" style={{color:FL.muted}}>x{i.quantity}{i.unit ? ` ${i.unit}` : ''}</span>
                        <FlPill tone={ok ? 'pass' : i.condition === 'short' ? 'warn' : 'fail'}>{ok ? '✓ Checked' : i.condition}</FlPill>
                      </div>
                    );
                  })}
                </div>
                {(chilled.length > 0 || frozen.length > 0 || hot.length > 0) && (
                  <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-3">
                    {chilled.length > 0 && (
                      <div className="fl-card rounded-[18px] p-4" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
                        <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: FL.muted }}><Thermometer size={15} style={{ color: FL.limeDeep }} /> Chilled Temperature</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="fl-num text-[34px] leading-none font-bold" style={{ color: FL.ink }}>{chilledTemps.length ? `${Math.max(...chilledTemps).toFixed(1)} °C` : '—'}</span>
                          {chilledTemps.length ? <FlPill tone={Math.max(...chilledTemps) <= 5 ? 'pass' : 'fail'}>{Math.max(...chilledTemps) <= 5 ? '✓ Pass' : '✗ Fail'}</FlPill> : <FlPill tone="warn">No temp</FlPill>}
                        </div>
                        <p className="mt-1.5 text-[13px]" style={{ color: FL.muted }}>Safe limit ≤ 5°C</p>
                        {chilledTemps.length > 0 && (
                          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full" style={{ background: FL.border }} aria-hidden="true">
                            <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, (Math.max(...chilledTemps) / 5) * 100))}%`, background: Math.max(...chilledTemps) <= 5 ? FL.lime : '#dc2626' }} />
                          </div>
                        )}
                      </div>
                    )}
                    {frozen.length > 0 && (
                      <div className="fl-card rounded-[18px] p-4" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
                        <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: FL.muted }}><Snowflake size={15} style={{ color: FL.limeDeep }} /> Frozen State Firm</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="fl-num text-[34px] leading-none font-bold" style={{ color: FL.ink }}>{frozenFirm == null ? '—' : frozenFirm ? 'Yes' : 'No'}</span>
                          {frozenFirm == null ? <FlPill tone="warn">Not checked</FlPill> : <FlPill tone={frozenFirm ? 'pass' : 'fail'}>{frozenFirm ? '✓ Pass' : '✗ Fail'}</FlPill>}
                        </div>
                        <p className="mt-1.5 text-[13px] leading-snug" style={{ color: FL.muted }}>{frozenFirm == null ? 'Check frozen items are solid' : frozenFirm ? 'Yes — solidly frozen. No thawing or refreezing' : 'No — thawing or refreezing signs'}</p>
                      </div>
                    )}
                    {hot.length > 0 && (
                      <div className="fl-card rounded-[18px] p-4" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
                        <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: FL.muted }}><Flame size={15} style={{ color: FL.limeDeep }} /> Hot Temperature</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="fl-num text-[34px] leading-none font-bold" style={{ color: FL.ink }}>{hotTemps.length ? `${Math.min(...hotTemps).toFixed(1)} °C` : '—'}</span>
                          {hotTemps.length ? <FlPill tone={Math.min(...hotTemps) >= 60 ? 'pass' : 'fail'}>{Math.min(...hotTemps) >= 60 ? '✓ Pass' : '✗ Fail'}</FlPill> : <FlPill tone="warn">No temp</FlPill>}
                        </div>
                        <p className="mt-1.5 text-[13px]" style={{ color: FL.muted }}>Safe limit ≥ 60°C</p>
                      </div>
                    )}
                  </div>
                )}
                {r.problems && <p className="text-sm font-medium" style={{ color: '#991b1b' }}>{r.problemDetail} · {r.correctiveAction}</p>}
                {!staffRestricted() && onEditReceiving && (
                  <button type="button" onClick={() => onEditReceiving(r.id)} className="min-h-[44px] px-4 rounded-full inline-flex items-center gap-2 text-sm font-semibold" style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}>
                    <Pencil size={14} /> Edit delivery
                  </button>
                )}
              </div>
              );
            })}
            {deliveries.map(d => {
              const isExpanded = expandedId === d.id;
              const allOk = d.conditionOk && d.packagingIntact && d.useByDateOk && (!d.tempRequired || d.tempOk);
              return (
                <div key={d.id} className={`${isNew ? 'fl-card' : 'card shadow-sm'} rounded-2xl overflow-hidden`} style={isNew ? flCard : undefined}>
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : d.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {isNew ? <><FlCheckbox checked={d.accepted && allOk} /><ItemIcon icon={Truck} /></> : (
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{ background: d.accepted ? (allOk ? 'rgba(52,211,153,0.15)' : 'rgba(245,158,11,0.15)') : 'rgba(239,68,68,0.15)' }}>
                          {d.accepted ? (allOk ? <CheckCircle2 size={16} className="text-green-500" /> : <AlertTriangle size={16} className="text-amber-500" />) : <XCircle size={16} className="text-red-500" />}
                        </div>)}
                        <div className="min-w-0">
                          <p className={`${isNew ? 'text-[15px]' : 'text-sm'} font-semibold truncate`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>{getSupplierName(d.supplierId)}</p>
                          <p className="text-xs" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>
                            {dateLabel(d.date, 'EEE dd MMM yyyy')}
                            {d.tempRequired && d.temperature && <span> · {d.temperature}°C</span>}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isNew ? <FlPill tone={d.accepted ? (allOk ? 'pass' : 'warn') : 'fail'}>{d.accepted ? 'Accepted' : 'Rejected'}</FlPill> : (
                      <span className={`text-xs font-bold px-2 py-1 rounded-full ${d.accepted ? 'badge-success' : 'badge-danger'}`}>
                        {d.accepted ? 'Accepted' : 'Rejected'}
                      </span>)}
                      {isExpanded ? <ChevronUp size={18} style={{ color: 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-faint)' }} />}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
                      <DetailRow label="Items" value={d.itemsReceived} icon={<Package size={13} />} />
                      {isNew ? (
                        <div className="space-y-2 py-2">
                          {([['Condition OK', d.conditionOk, d.conditionOk ? 'Good' : 'Damaged'], ['Packaging intact', d.packagingIntact, d.packagingIntact ? 'Yes' : 'No'], ['Use-by date OK', d.useByDateOk, d.useByDateOk ? 'Yes' : 'Expired/Missing']] as const).map(([label, ok, value]) => (
                            <div key={label} className="fl-check-row flex items-center gap-3 px-3 py-2.5" style={{ background: ok ? 'var(--fl-pale-soft)' : FL.surface, border: `1px solid ${ok ? FL.lime : FL.border}`, borderRadius: 16 }}>
                              <FlCheckbox checked={ok} />
                              <span className="flex-1 min-w-0 text-[15px] font-medium" style={{ color: FL.ink }}>{label}</span>
                              <FlPill tone={ok ? 'pass' : 'fail'}>{value}</FlPill>
                            </div>
                          ))}
                          {d.tempRequired && (
                            <div className="fl-card rounded-[18px] p-4" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
                              <p className="fl-label flex items-center gap-1.5" style={{ color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}><Thermometer size={14} style={{ color: FL.limeDeep }} /> Chilled / frozen temperature</p>
                              <div className="mt-1.5 flex items-end justify-between gap-2">
                                <span className="fl-num text-[32px] leading-none font-bold" style={{ color: FL.ink }}>{d.temperature ? `${d.temperature}°C` : '—'}</span>
                                <FlPill tone={d.tempOk ? 'pass' : 'fail'}>{d.tempOk ? 'Pass' : 'Fail'}</FlPill>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (<>
                      <DetailRow label="Condition OK" value={d.conditionOk ? '✓ Good' : '✗ Damaged'} />
                      <DetailRow label="Packaging Intact" value={d.packagingIntact ? '✓ Yes' : '✗ No'} />
                      <DetailRow label="Use-By Date OK" value={d.useByDateOk ? '✓ Yes' : '✗ Expired/Missing'} />
                      {d.tempRequired && (
                        <>
                          <DetailRow label="Temp Check" value={d.temperature ? `${d.temperature}°C` : 'Not recorded'} />
                          <DetailRow label="Temp Acceptable" value={d.tempOk ? '✓ Yes' : '✗ No'} />
                        </>
                      )}
                      </>)}
                      {d.correctiveAction && <DetailRow label="Corrective Action" value={d.correctiveAction} />}
                      <DetailRow label="Recorded By" value={d.recordedBy} />
                      {editedLabel(d) && <DetailRow label="Last edited" value={editedLabel(d).replace('Edited ', '')} />}
                      <div className="flex justify-end gap-2 mt-3 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                        {!staffRestricted() && (
                        <button type="button" onClick={() => openEditDelivery(d)} className="min-h-[44px] px-4 rounded-xl btn-outline flex items-center justify-center gap-2 text-sm font-medium">
                          <Pencil size={14} /> Edit
                        </button>
                        )}
                        <button type="button" onClick={() => deleteDelivery(d.id)} className="min-h-[44px] px-4 rounded-xl text-red-500 hover-danger flex items-center justify-center gap-2 text-sm font-medium">
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </>)}
        </div>
      )}

      {activeTab !== 'orders' && <button type="button" onClick={activeTab === 'suppliers' ? openAddSupplier : openAddDelivery}
        className="fab" style={isNew ? { background: FL.lime, color: FL.onLime } : undefined} aria-label={activeTab === 'suppliers' ? 'Add supplier' : 'Record delivery'}>
        <Plus className="w-7 h-7" />
      </button>}

      {showSheet && activeTab === 'suppliers' && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet p-6" {...sheetProps} aria-label={editingSupplier ? 'Edit supplier' : 'Add supplier'}>
            <div className="sheet-handle" />
            <h3 className="text-lg font-semibold mb-4" style={{ color: 'var(--text)' }}>
              {editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
            </h3>
            <div className="space-y-3">
              <InputField label="Supplier Name *" value={supplierForm.name} onChange={v => setSupplierForm({ ...supplierForm, name: v })} placeholder="e.g. Bidfood, Gilmours" />
              <InputField label="MPI Registration Number" value={supplierForm.registrationNumber} onChange={v => setSupplierForm({ ...supplierForm, registrationNumber: v })} placeholder="e.g. RMP012345" />
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Registration Type</label>
                <select value={supplierForm.registrationType} onChange={e => setSupplierForm({ ...supplierForm, registrationType: e.target.value })}
                  title="Registration Type"
                  className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }}>
                  <option value="">Select type</option>
                  <option value="RMP">RMP</option>
                  <option value="Food Act">Food Act</option>
                  <option value="Importer">Importer</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <CheckItem label="Registration Verified against MPI Register" checked={supplierForm.registrationVerified} onChange={v => setSupplierForm({ ...supplierForm, registrationVerified: v })} />
              <a href="https://registers.mpi.govt.nz/FoodActOperators" target="_blank" rel="noopener noreferrer"
                className="btn-outline min-h-[44px] px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 w-full" style={{ color: 'var(--navy)', textDecoration: 'none' }}>
                <ExternalLink size={14} /> Check MPI Register
              </a>
              <InputField label="Contact Person" value={supplierForm.contactPerson} onChange={v => setSupplierForm({ ...supplierForm, contactPerson: v })} placeholder="Primary contact name" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <InputField label="Phone" value={supplierForm.phone} onChange={v => setSupplierForm({ ...supplierForm, phone: v })} type="tel" placeholder="Phone number" inputMode="tel" />
                <InputField label="Email" value={supplierForm.email} onChange={v => setSupplierForm({ ...supplierForm, email: v })} type="email" placeholder="Email address" inputMode="email" />
              </div>
              <AreaField label="Products Supplied" value={supplierForm.productsSupplied} onChange={v => setSupplierForm({ ...supplierForm, productsSupplied: v })} placeholder="e.g. Dairy, meat, produce..." />
              <AreaField label="Notes" value={supplierForm.notes} onChange={v => setSupplierForm({ ...supplierForm, notes: v })} placeholder="Any special requirements or notes" />
              <CheckItem label="Approved Supplier" checked={supplierForm.approved} onChange={v => setSupplierForm({ ...supplierForm, approved: v })} />
            </div>
            <div className="flex gap-2 justify-end mt-6">
              {editingSupplier && (
                <button type="button" onClick={() => deleteSupplier(editingSupplier.id)} className="min-h-[44px] px-4 rounded-xl text-red-600 hover-danger flex items-center gap-2 text-sm font-medium">
                  <Trash2 size={14} /> Delete
                </button>
              )}
              <button type="button" onClick={() => setShowSheet(false)} className={`${isNew ? '' : 'btn-outline'} min-h-[48px] px-5 rounded-full text-sm font-semibold`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink } : undefined}>Cancel</button>
              <button type="button" onClick={saveSupplier} className={`${isNew ? 'flex-1' : 'btn-primary'} min-h-[44px] px-4 rounded-xl text-sm`} style={isNew ? limeCta : undefined}>{editingSupplier ? 'Save' : 'Add'}</button>
            </div>
          </div>
        </>
      )}

      {showSheet && activeTab === 'deliveries' && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label={editingDeliveryId ? 'Edit delivery' : 'Record delivery'}>
            <div className="sheet-head">
            <div className="sheet-handle" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={`${isNew ? 'text-[22px] font-bold' : 'text-lg font-semibold'}`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>{editingDeliveryId ? 'Edit Delivery' : isNew ? 'Delivery Receiving' : 'Record Delivery'}</h3>
              {isNew && deliveryForm.supplierId && (
                <span className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold" style={{ background: FL.pale, color: FL.limeDeep }}>
                  <Truck size={15} /> {getSupplierName(deliveryForm.supplierId)} Delivery
                </span>
              )}
            </div>
            </div>
            <div className="space-y-3 px-6 pt-3">
              {isNew && (
                <div className="fl-card flex items-center gap-3 rounded-[18px] p-4" style={flCard}>
                  <ItemIcon icon={Truck} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[17px] font-bold leading-snug truncate" style={{ color: FL.ink }}>
                      {deliveryForm.supplierId ? `${getSupplierName(deliveryForm.supplierId)} delivery` : 'Select supplier'}
                    </p>
                    <p className="text-[13px] leading-snug truncate" style={{ color: FL.muted }}>
                      {deliveryForm.itemsReceived.trim() || 'Items received, checked against MPI limits'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[15px] font-bold" style={{ color: FL.ink }}>{format(new Date(), 'h:mm a')}</p>
                    <p className="text-xs" style={{ color: FL.muted }}>Received {dateLabel(deliveryForm.date || format(new Date(), 'yyyy-MM-dd'), 'EEE d MMM')}</p>
                  </div>
                </div>
              )}
              <NzDateField label="Date" value={deliveryForm.date} onChange={v => setDeliveryForm({ ...deliveryForm, date: v })} />
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Supplier *</label>
                <select value={deliveryForm.supplierId} onChange={e => chooseDeliverySupplier(e.target.value)}
                  className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }}>
                  <option value="">Select supplier</option>
                  {deliveryForm.supplierId && !suppliers.some(s => s.id === deliveryForm.supplierId) && (
                    <option value={deliveryForm.supplierId}>Former supplier</option>
                  )}
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {suppliers.length === 0 && (
                  <p className="text-xs mt-1 text-amber-500">Add a supplier first in the Suppliers tab</p>
                )}
              </div>

              {(() => {
                if (editingDeliveryId) return null;
                const matches = ordersForSupplier(orders.filter((o) => o.status === 'expected'), deliveryForm.supplierId, getSupplierName(deliveryForm.supplierId));
                const active = matches.find((o) => o.id === deliveryOrderId) ?? matches[0];
                if (!active) return null;
                return (
                  <div className="rounded-2xl p-3 space-y-2" style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}>
                    <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>Delivered items from order — tap to select</p>
                    {matches.length > 1 && (
                      <select value={active.id} aria-label="Expected order" className="glass-input w-full min-h-[44px] px-3 rounded-xl" style={{ color: 'var(--text)' }}
                        onChange={(e) => { const o = matches.find((x) => x.id === e.target.value); if (o) applyDeliveryOrder(o, deliveryForm.supplierId); }}>
                        {matches.map((o) => <option key={o.id} value={o.id}>{o.supplierName} · {o.expectedDate}{o.reference ? ` · ${o.reference}` : ''} · {o.items.length} items</option>)}
                      </select>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {active.items.map((i) => {
                        const on = selectedDeliveryItems.includes(i.id);
                        return (
                          <button key={i.id} type="button" aria-pressed={on}
                            onClick={() => {
                              const next = on ? selectedDeliveryItems.filter((x) => x !== i.id) : [...selectedDeliveryItems, i.id];
                              setSelectedDeliveryItems(next);
                              setDeliveryForm((prev) => ({ ...prev, itemsReceived: active.items.filter((x) => next.includes(x.id)).map((x) => `${x.name} ×${x.quantity} ${x.unit}`).join(', ') }));
                            }}
                            className="min-h-[44px] px-3 rounded-full text-sm font-semibold active:scale-95"
                            style={on ? { background: 'var(--fl-lime, #171717)', color: 'var(--fl-on-lime, #ffffff)', border: '1px solid var(--fl-lime, #171717)' } : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                            {on ? '✓ ' : ''}{i.name} ×{i.quantity} {i.unit}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
              <AreaField label="Items Received *" value={deliveryForm.itemsReceived} onChange={v => setDeliveryForm({ ...deliveryForm, itemsReceived: v })} placeholder="List items received..." />

              <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-3 space-y-2`} style={isNew ? flCard : undefined}>
                <p className={`${isNew ? 'fl-label' : ''} text-xs font-bold uppercase tracking-wider mb-2`} style={{ color: isNew ? FL.limeDeep : 'var(--navy)' }}>MPI Receiving Checks</p>
                <CheckItem label="Condition OK (not damaged)" checked={deliveryForm.conditionOk} onChange={v => setDeliveryForm({ ...deliveryForm, conditionOk: v })} />
                <CheckItem label="Packaging intact" checked={deliveryForm.packagingIntact} onChange={v => setDeliveryForm({ ...deliveryForm, packagingIntact: v })} />
                <CheckItem label="Use-by date acceptable" checked={deliveryForm.useByDateOk} onChange={v => setDeliveryForm({ ...deliveryForm, useByDateOk: v })} />
              </div>

              <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-3 space-y-3`} style={isNew ? flCard : undefined}>
                <CheckItem label="Temperature check required (chilled/frozen)" checked={deliveryForm.tempRequired} onChange={v => setDeliveryForm({ ...deliveryForm, tempRequired: v })} />
                {deliveryForm.tempRequired && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <InputField label="Temperature (°C)" value={deliveryForm.temperature} onChange={v => setDeliveryForm({ ...deliveryForm, temperature: v })} type="number" placeholder="e.g. 3.5" inputMode="decimal" />
                    <div className="flex items-end">
                      <CheckItem label="Temperature acceptable" checked={deliveryForm.tempOk} onChange={v => setDeliveryForm({ ...deliveryForm, tempOk: v })} />
                    </div>
                  </div>
                )}
                {isNew && deliveryForm.tempRequired && (
                  <div className="fl-card rounded-[18px] p-4" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: FL.muted }}><Thermometer size={15} style={{ color: FL.limeDeep }} /> Chilled Temperature</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="fl-num text-[34px] leading-none font-bold" style={{ color: FL.ink }}>{deliveryForm.temperature ? `${deliveryForm.temperature} °C` : '—'}</span>
                      <FlPill tone={deliveryForm.tempOk ? 'pass' : 'fail'}>{deliveryForm.tempOk ? '✓ Pass' : '✗ Fail'}</FlPill>
                    </div>
                    <p className="mt-1.5 text-[13px]" style={{ color: FL.muted }}>Safe limit ≤ 5°C · Frozen firm</p>
                  </div>
                )}
              </div>

              <CheckItem label="Delivery ACCEPTED" checked={deliveryForm.accepted} onChange={v => setDeliveryForm({ ...deliveryForm, accepted: v })} />

              {deliveryProblems.length > 0 && (<>
                <AreaField label="Corrective Action Taken *" value={deliveryForm.correctiveAction}
                  onChange={v => setDeliveryForm({ ...deliveryForm, correctiveAction: v })}
                  placeholder="e.g. Returned to supplier, adjusted storage, discarded..." />
                {problemWithoutAction && (
                  <p role="alert" className="text-sm text-red-500">
                    Say what you did about: {deliveryProblems.join('; ')} — a problem delivery cannot save without a corrective action.
                  </p>
                )}
              </>)}
            </div>
            <div className={`${isNew ? 'space-y-2' : 'flex gap-2 justify-end'} sheet-foot`}>
              {isNew ? (<>
                <button type="button" onClick={saveDelivery} disabled={!deliveryForm.supplierId || !deliveryForm.itemsReceived.trim() || problemWithoutAction}
                  className="flex w-full items-center justify-center gap-2 text-[15px] disabled:opacity-40" style={limeCta}>{editingDeliveryId ? 'Save Delivery' : 'Confirm Delivery'} <ArrowRight size={18} /></button>
                <button type="button" onClick={() => setShowSheet(false)} className="w-full min-h-[48px] px-5 rounded-full text-sm font-semibold" style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}>Cancel</button>
                <p className="flex items-center justify-center gap-1.5 text-center text-[13px]" style={{ color: FL.muted }}>
                  <ShieldCheck size={15} /> Food safety record saved automatically
                </p>
              </>) : (<>
                <button type="button" onClick={() => setShowSheet(false)} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel</button>
                <button type="button" onClick={saveDelivery} disabled={!deliveryForm.supplierId || !deliveryForm.itemsReceived.trim() || problemWithoutAction}
                  className="btn-primary min-h-[44px] px-4 rounded-xl text-sm disabled:opacity-40">{editingDeliveryId ? 'Save Changes' : 'Save Record'}</button>
              </>)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
