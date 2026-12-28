import { useState, useCallback } from 'react';
import { load, save } from '../lib/storage';
import { Plus, ChevronDown, ChevronUp, Truck, Building2, Pencil, Trash2, CheckCircle2, XCircle, AlertTriangle, Phone, Mail, Package, FileText, ExternalLink, ShieldCheck } from 'lucide-react';
import { format } from 'date-fns';
import { loadPdfTools, addPdfTitle, TABLE_HEAD_STYLE } from '../lib/exportPdf';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { toast } from '../lib/toast';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { RECEIVING_CATEGORIES, RECEIVING_UNITS, newRecordId } from '../lib/chompRecords';
import { addSupplierOrder, cancelSupplierOrder, listSupplierOrders, type SupplierOrder, type SupplierOrderItem } from '../lib/supplierOrders';
import { parseBidfoodCsv, ordersFromRows, importSupplierOrders, bidfoodImportSizeError, MAX_BIDFOOD_IMPORT_ROWS, type ParsedImport } from '../lib/bidfoodImport';
import { listReceivingDeliveries, receivingSummary } from '../lib/deliveryRecords';
import { useSheetA11y } from './useSheetA11y';

interface Supplier {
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

interface DeliveryRecord {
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
  return (
    <div>
      <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} inputMode={inputMode}
        className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} />
    </div>
  );
}

function AreaField({ label, value, onChange, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</label>
      <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={2}
        className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl resize-y" style={{ color: 'var(--text)' }} />
    </div>
  );
}

function CheckItem({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!checked)}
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

export default function SuppliersDeliveries({ recorder }: { recorder: string }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => load(SUPPLIERS_KEY, []));
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>(() => load(DELIVERIES_KEY, []));
  const [receiving] = useState(listReceivingDeliveries);
  const [activeTab, setActiveTab] = useState<'suppliers' | 'orders' | 'deliveries'>('suppliers');
  const [showSheet, setShowSheet] = useState(false);
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierForm, setSupplierForm] = useState<Supplier>(emptySupplier());
  const [deliveryForm, setDeliveryForm] = useState<DeliveryRecord>(emptyDelivery(recorder));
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

  const persistSuppliers = useCallback((s: Supplier[]) => { setSuppliers(s); save(SUPPLIERS_KEY, s); }, []);
  const persistDeliveries = useCallback((d: DeliveryRecord[]) => { setDeliveries(d); save(DELIVERIES_KEY, d); }, []);

  const openAddSupplier = () => { setEditingSupplier(null); setSupplierForm(emptySupplier()); setShowSheet(true); };
  const openEditSupplier = (s: Supplier) => { setEditingSupplier(s); setSupplierForm({ ...s }); setShowSheet(true); };
  const openAddDelivery = () => { setDeliveryForm(emptyDelivery(recorder)); setShowSheet(true); };

  const saveSupplier = () => {
    if (!supplierForm.name.trim()) return;
    if (editingSupplier) {
      persistSuppliers(suppliers.map(s => s.id === editingSupplier.id ? { ...supplierForm, id: editingSupplier.id } : s));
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

  const saveDelivery = () => {
    if (!deliveryForm.supplierId || !deliveryForm.itemsReceived.trim()) return;
    persistDeliveries([{ ...deliveryForm, id: crypto.randomUUID(), recordedBy: recorder }, ...deliveries]);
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
    <div className="space-y-4 content-area px-4 p-4 pb-24 min-h-screen" style={{ background: 'var(--bg-alt)' }}>
      <div className="section-header flex items-center gap-2">
        <Truck className="w-5 h-5" style={{ color: 'var(--navy)' }} />
        Suppliers & Deliveries
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setActiveTab('suppliers')}
          className={`flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'suppliers' ? 'btn-primary' : 'btn-outline'}`}>
          <Building2 size={16} /> Suppliers
        </button>
        <button type="button" onClick={() => setActiveTab('orders')}
          className={`flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'orders' ? 'btn-primary' : 'btn-outline'}`}>
          <Package size={16} /> Orders{orders.filter(o=>o.status==='expected').length ? ` (${orders.filter(o=>o.status==='expected').length})` : ''}
        </button>
        <button type="button" onClick={() => setActiveTab('deliveries')}
          className={`flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all ${activeTab === 'deliveries' ? 'btn-primary' : 'btn-outline'}`}>
          <Package size={16} /> Deliveries{deliveries.length + receiving.length ? ` (${deliveries.length + receiving.length})` : ''}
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
            <div className="card rounded-2xl p-8 text-center shadow-sm" style={{ color: 'var(--text)' }}>
              <Building2 size={32} className="mx-auto mb-2 opacity-30" />
              <p className="font-medium" style={{ color: 'var(--text-muted)' }}>No suppliers added yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Tap + to add your first supplier</p>
            </div>
          ) : (
            suppliers.map(s => {
              const isExpanded = expandedId === s.id;
              return (
                <div key={s.id} className="card rounded-2xl overflow-hidden shadow-sm">
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : s.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: s.approved ? 'rgba(52,211,153,0.15)' : 'rgba(245,158,11,0.15)' }}>
                          {s.approved ? <CheckCircle2 size={16} className="text-green-500" /> : <AlertTriangle size={16} className="text-amber-500" />}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{s.productsSupplied || 'No products listed'}</p>
                        </div>
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp size={18} style={{ color: 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-faint)' }} />}
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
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
          <div className="card rounded-2xl p-4 space-y-3">
            <h3 className="font-bold" style={{ color: 'var(--text)' }}>Import Bidfood order (CSV / XLSX)</h3>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>MyBidfood → Accounts → Report Exports → OrderLines → Export now (CSV). Upload or paste it here — items, qty, date and order ref become expected orders automatically. Duplicates are skipped.</p>
            <label className="btn-outline w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center cursor-pointer">
              Upload OrderLines file
              <input type="file" accept=".csv,.xlsx,.txt,.tsv" className="hidden" aria-label="Upload Bidfood OrderLines file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportFile(f); e.target.value = ''; }} />
            </label>
            <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={3} placeholder="…or paste CSV here" aria-label="Paste Bidfood CSV"
              className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl" style={{ color: 'var(--text)' }} />
            {importText.trim() && <button type="button" onClick={() => previewImport(parseBidfoodCsv(importText, { supplierName: bidfoodSupplier?.name ?? 'Bidfood', supplierId: bidfoodSupplier?.id ?? '', fallbackDate: format(new Date(), 'yyyy-MM-dd'), createdBy: recorder }))} className="btn-outline w-full min-h-[44px] rounded-xl text-sm font-semibold">Preview pasted CSV</button>}
            {importPreview && importPreview.orders.length > 0 && (
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--bg-alt)' }}>
                {importPreview.orders.map((o) => (
                  <p key={o.id} className="text-sm" style={{ color: 'var(--text)' }}>
                    <strong>{o.supplierName}{o.reference ? ` · ${o.reference}` : ''}</strong> · {o.expectedDate} · {o.items.map((i) => `${i.name} ×${i.quantity} ${i.unit} (${i.storageClass})`).join(', ')}
                  </p>
                ))}
                {importPreview.skippedRows > 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{importPreview.skippedRows} row(s) skipped (no product/qty).</p>}
                <button type="button" onClick={runImport} className="btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold">Import {importPreview.orders.length} expected order(s)</button>
              </div>
            )}
            {importMsg && <p role="status" className="text-sm" style={{ color: 'var(--text-muted)' }}>{importMsg}</p>}
          </div>
          <div className="card rounded-2xl p-4 space-y-3">
            <h3 className="font-bold" style={{ color: 'var(--text)' }}>New expected order</h3>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Manager: enter what you ordered. When it arrives, staff tap Delivery arrived, pick this order, and check item by item. Local only — nothing is sent to the supplier.</p>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Supplier *</label>
              <select value={orderSupplierId} onChange={e=>setOrderSupplierId(e.target.value)} className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} aria-label="Order supplier">
                <option value="">Select supplier…</option>
                {suppliers.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {suppliers.length===0 && <p className="text-xs mt-1 text-amber-500">Add a supplier first in Suppliers tab.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InputField label="Expected date" value={orderDate} onChange={setOrderDate} type="date" />
              <InputField label="Order / invoice reference" value={orderRef} onChange={setOrderRef} placeholder="Optional" />
            </div>
            <div className="space-y-2">
              <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Expected items</span>
              {orderItems.map((item,i)=>(
                <div key={item.id} className="rounded-xl p-3 space-y-2" style={{ background: 'var(--bg-alt)' }}>
                  <div className="flex gap-2">
                    <input value={item.name} placeholder="Item name *" aria-label={`Expected item ${i+1} name`} onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,name:e.target.value}:x))} className="glass-input flex-1 min-w-0 min-h-[44px] px-3 rounded-xl" style={{ color: 'var(--text)' }} />
                    {orderItems.length>1 && <button type="button" aria-label="Remove expected item" onClick={()=>setOrderItems(orderItems.filter(x=>x.id!==item.id))} className="w-11 min-h-[44px] text-red-500"><Trash2 size={18}/></button>}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={item.quantity} placeholder="Qty *" inputMode="decimal" aria-label={`Expected item ${i+1} quantity`} onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,quantity:e.target.value}:x))} className="glass-input min-w-0 min-h-[44px] px-3 rounded-xl" style={{ color: 'var(--text)' }} />
                    <select value={item.unit} aria-label="Unit" onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,unit:e.target.value}:x))} className="glass-input min-w-0 min-h-[44px] px-2 rounded-xl" style={{ color: 'var(--text)' }}>{RECEIVING_UNITS.map(u=><option key={u} value={u}>{u}</option>)}</select>
                    <select value={item.storageClass} aria-label="Category" onChange={e=>setOrderItems(orderItems.map(x=>x.id===item.id?{...x,storageClass:e.target.value as SupplierOrderItem['storageClass']}:x))} className="glass-input min-w-0 min-h-[44px] px-2 rounded-xl" style={{ color: 'var(--text)' }}>{RECEIVING_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select>
                  </div>
                </div>
              ))}
              <button type="button" onClick={()=>setOrderItems([...orderItems,{id:newRecordId(),name:'',quantity:'',unit:'packs',storageClass:'chilled'}])} className="btn-outline w-full min-h-[44px] rounded-xl text-sm font-semibold">+ Add expected item</button>
            </div>
            <AreaField label="Notes" value={orderNotes} onChange={setOrderNotes} placeholder="Optional delivery notes" />
            {orderError && <p role="alert" className="text-sm text-red-500">{orderError}</p>}
            <button type="button" onClick={saveOrder} className="btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold">Save expected order</button>
          </div>
          {orders.length===0 ? <div className="card rounded-2xl p-8 text-center"><p style={{color:'var(--text-muted)'}}>No supplier orders yet</p></div> :
            orders.map(o=>(
              <div key={o.id} className="card rounded-2xl p-4 space-y-1">
                <div className="flex justify-between gap-2"><p className="font-semibold" style={{color:'var(--text)'}}>{o.supplierName}{o.reference?` · ${o.reference}`:''}</p><span className="text-xs font-bold px-2 py-1 rounded-full" style={{background:'var(--bg-alt)',color:'var(--text)'}}>{o.status}</span></div>
                <p className="text-sm" style={{color:'var(--text-muted)'}}>Expected {o.expectedDate} · {o.items.map(i=>`${i.name} ${i.quantity} ${i.unit}`).join(', ')}</p>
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
            <div className="card rounded-2xl p-8 text-center shadow-sm" style={{ color: 'var(--text)' }}>
              <Truck size={32} className="mx-auto mb-2 opacity-30" />
              <p className="font-medium" style={{ color: 'var(--text-muted)' }}>No delivery records yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Tap + to record a delivery</p>
            </div>
          ) : (<>
            {receiving.map(r => (
              <div key={r.id} className="card rounded-2xl p-4 space-y-1">
                <div className="flex justify-between gap-2"><p className="font-semibold" style={{color:'var(--text)'}}>{r.supplierName}{r.orderReference ? ` · ${r.orderReference}` : ''}</p><span className={`text-xs font-bold px-2 py-1 rounded-full ${r.problems ? 'badge-danger' : 'badge-success'}`}>{r.problems ? 'Problem' : 'Received'}</span></div>
                <p className="text-xs" style={{color:'var(--text-muted)'}}>{format(new Date(r.date), 'EEE dd MMM yyyy')} · {r.recorder}</p>
                <p className="text-sm" style={{color:'var(--text-muted)'}}>{receivingSummary(r)}</p>
                {r.problems && <p className="text-sm text-red-500">{r.problemDetail} · {r.correctiveAction}</p>}
              </div>
            ))}
            {deliveries.map(d => {
              const isExpanded = expandedId === d.id;
              const allOk = d.conditionOk && d.packagingIntact && d.useByDateOk && (!d.tempRequired || d.tempOk);
              return (
                <div key={d.id} className="card rounded-2xl overflow-hidden shadow-sm">
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : d.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{ background: d.accepted ? (allOk ? 'rgba(52,211,153,0.15)' : 'rgba(245,158,11,0.15)') : 'rgba(239,68,68,0.15)' }}>
                          {d.accepted ? (allOk ? <CheckCircle2 size={16} className="text-green-500" /> : <AlertTriangle size={16} className="text-amber-500" />) : <XCircle size={16} className="text-red-500" />}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate" style={{ color: 'var(--text)' }}>{getSupplierName(d.supplierId)}</p>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {format(new Date(d.date), 'EEE dd MMM yyyy')}
                            {d.tempRequired && d.temperature && <span> · {d.temperature}°C</span>}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-bold px-2 py-1 rounded-full ${d.accepted ? 'badge-success' : 'badge-danger'}`}>
                        {d.accepted ? 'Accepted' : 'Rejected'}
                      </span>
                      {isExpanded ? <ChevronUp size={18} style={{ color: 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-faint)' }} />}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
                      <DetailRow label="Items" value={d.itemsReceived} icon={<Package size={13} />} />
                      <DetailRow label="Condition OK" value={d.conditionOk ? '✓ Good' : '✗ Damaged'} />
                      <DetailRow label="Packaging Intact" value={d.packagingIntact ? '✓ Yes' : '✗ No'} />
                      <DetailRow label="Use-By Date OK" value={d.useByDateOk ? '✓ Yes' : '✗ Expired/Missing'} />
                      {d.tempRequired && (
                        <>
                          <DetailRow label="Temp Check" value={d.temperature ? `${d.temperature}°C` : 'Not recorded'} />
                          <DetailRow label="Temp Acceptable" value={d.tempOk ? '✓ Yes' : '✗ No'} />
                        </>
                      )}
                      {d.correctiveAction && <DetailRow label="Corrective Action" value={d.correctiveAction} />}
                      <DetailRow label="Recorded By" value={d.recordedBy} />
                      <div className="flex justify-end mt-3 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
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
        className="fab" aria-label={activeTab === 'suppliers' ? 'Add supplier' : 'Record delivery'}>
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
              <button type="button" onClick={() => setShowSheet(false)} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel</button>
              <button type="button" onClick={saveSupplier} className="btn-primary min-h-[44px] px-4 rounded-xl text-sm">{editingSupplier ? 'Save' : 'Add'}</button>
            </div>
          </div>
        </>
      )}

      {showSheet && activeTab === 'deliveries' && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet p-6" {...sheetProps} aria-label="Record delivery">
            <div className="sheet-handle" />
            <h3 className="text-lg font-semibold mb-4" style={{ color: 'var(--text)' }}>Record Delivery</h3>
            <div className="space-y-3">
              <InputField label="Date" value={deliveryForm.date} onChange={v => setDeliveryForm({ ...deliveryForm, date: v })} type="date" />
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Supplier *</label>
                <select value={deliveryForm.supplierId} onChange={e => setDeliveryForm({ ...deliveryForm, supplierId: e.target.value })}
                  className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }}>
                  <option value="">Select supplier</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {suppliers.length === 0 && (
                  <p className="text-xs mt-1 text-amber-500">Add a supplier first in the Suppliers tab</p>
                )}
              </div>
              <AreaField label="Items Received *" value={deliveryForm.itemsReceived} onChange={v => setDeliveryForm({ ...deliveryForm, itemsReceived: v })} placeholder="List items received..." />

              <div className="card rounded-xl p-3 space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--navy)' }}>MPI Receiving Checks</p>
                <CheckItem label="Condition OK (not damaged)" checked={deliveryForm.conditionOk} onChange={v => setDeliveryForm({ ...deliveryForm, conditionOk: v })} />
                <CheckItem label="Packaging intact" checked={deliveryForm.packagingIntact} onChange={v => setDeliveryForm({ ...deliveryForm, packagingIntact: v })} />
                <CheckItem label="Use-by date acceptable" checked={deliveryForm.useByDateOk} onChange={v => setDeliveryForm({ ...deliveryForm, useByDateOk: v })} />
              </div>

              <div className="card rounded-xl p-3 space-y-3">
                <CheckItem label="Temperature check required (chilled/frozen)" checked={deliveryForm.tempRequired} onChange={v => setDeliveryForm({ ...deliveryForm, tempRequired: v })} />
                {deliveryForm.tempRequired && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <InputField label="Temperature (°C)" value={deliveryForm.temperature} onChange={v => setDeliveryForm({ ...deliveryForm, temperature: v })} type="number" placeholder="e.g. 3.5" inputMode="decimal" />
                    <div className="flex items-end">
                      <CheckItem label="Temperature acceptable" checked={deliveryForm.tempOk} onChange={v => setDeliveryForm({ ...deliveryForm, tempOk: v })} />
                    </div>
                  </div>
                )}
              </div>

              <CheckItem label="Delivery ACCEPTED" checked={deliveryForm.accepted} onChange={v => setDeliveryForm({ ...deliveryForm, accepted: v })} />

              {(!deliveryForm.conditionOk || !deliveryForm.packagingIntact || !deliveryForm.useByDateOk || !deliveryForm.accepted || (deliveryForm.tempRequired && !deliveryForm.tempOk)) && (
                <AreaField label="Corrective Action Taken" value={deliveryForm.correctiveAction}
                  onChange={v => setDeliveryForm({ ...deliveryForm, correctiveAction: v })}
                  placeholder="e.g. Returned to supplier, adjusted storage, discarded..." />
              )}
            </div>
            <div className="flex gap-2 justify-end mt-6">
              <button type="button" onClick={() => setShowSheet(false)} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel</button>
              <button type="button" onClick={saveDelivery} disabled={!deliveryForm.supplierId || !deliveryForm.itemsReceived.trim()}
                className="btn-primary min-h-[44px] px-4 rounded-xl text-sm disabled:opacity-40">Save Record</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
