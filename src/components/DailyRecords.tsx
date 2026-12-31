import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle, ArrowRight, Camera, CheckCircle2, ChevronDown, ClipboardList, Flame, Plus,
  Pencil, ShieldCheck, Snowflake, Thermometer, Trash2, Truck, X,
} from 'lucide-react';
import ItemIcon, { FlCheckbox, FlPill, itemIconFor, useNewDesign } from './ItemIcon';
import { load, save } from '../lib/storage';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { pinsEnabled, pinSessionSignOff, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import PinSignOff from './PinSignOff';
import { GroupedDeliveryFlow } from './GroupedDeliveryFlow';
import { staffRestricted } from '../lib/roles';
import { useSheetA11y } from './useSheetA11y';
import { completeSupplierOrder, openSupplierOrders, ordersForSupplier, receivingItemsFromOrder, resolveOrderSupplierId, type SupplierOrder } from '../lib/supplierOrders';
import {
  applyGroupedChecks, emptyGroupedDeliveryState, groupedDeliveryIssues,
  isGroupableDelivery, toGroupedDeliveryCheck, type GroupedDeliveryState,
} from '../lib/groupedDelivery';
import { Reveal } from './motion';
import {
  CHOMP_KEYS, CHOMP_KIND_LABELS, DIARY_TOPICS, RECEIVING_CATEGORIES, RECEIVING_CORRECTIVE_ACTIONS,
  RECEIVING_UNITS, addChompRecord, assessCalibration, assessCooling,
  assessHotHolding, assessMeatPoultry, assessReceivingItem, assessReheating,
  listChompRecords, newRecordId, receivingIssues, receivingTempChips, summariseRecord, updateChompRecord, validateRecord,
  type CalibrationMethod, type ChompKind, type ChompRecord, type DiaryTopic,
  type ReceivingItem,
} from '../lib/chompRecords';

/**
 * Self-contained daily-records screen (receiving, diary topics, pest,
 * recall, hot holding, reheating, cooling, calibration).
 * Coordinator: render `<DailyRecords recorder={recorder} />` from nav;
 * pass `initialKind` to deep-link a tab. All state/storage/audit/PIN
 * handling is internal — no App/Settings/Verify changes needed.
 */

const KINDS = Object.keys(CHOMP_KIND_LABELS) as ChompKind[];
const today = () => format(new Date(), 'yyyy-MM-dd');
const num = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

interface StoredSupplier { id: string; name: string }

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  const isNew = useNewDesign();
  return (
    <label className="block min-w-0">
      <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>{label}</span>
      {children}
      {hint && <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
    </label>
  );
}

const inputCls = 'glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 rounded-xl text-base sm:text-sm';
const inputStyle = { color: 'var(--text)' } as const;

function YesNo({ label, value, onChange, yesIsGood = false }: { label: string; value: boolean | null; onChange: (v: boolean) => void; yesIsGood?: boolean }) {
  const isNew = useNewDesign();
  return (
    <div>
      <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>{label}</span>
      <div className="flex gap-2" role="group" aria-label={label}>
        {([true, false] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={`flex-1 min-h-[44px] text-sm font-semibold transition-all active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
            style={isNew
              ? (value === v
                ? (v === yesIsGood
                  ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                  : { background: 'var(--fl-warn-bg)', color: 'var(--fl-warn-text)', border: '1px solid var(--fl-warn-text)' })
                : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' })
              : (value === v
                ? { background: v ? '#b45309' : 'var(--navy)', color: 'var(--btn-primary-text)' }
                : { background: 'var(--bg-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' })}
          >
            {v ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
    </div>
  );
}

function Verdict({ state, passText, failText }: { state: 'pass' | 'fail' | 'na'; passText: string; failText: string }) {
  const isNew = useNewDesign();
  if (state === 'na') return null;
  const pass = state === 'pass';
  if (isNew) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium" style={{ color: pass ? 'var(--fl-lime-deep)' : 'var(--fl-fail-text)' }}>
        <FlPill tone={pass ? 'pass' : 'fail'}>{pass ? 'Pass' : 'Fail'}</FlPill>
        <span className="min-w-0">{pass ? passText : failText}</span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-sm font-medium" style={{ color: pass ? 'var(--navy)' : '#dc2626' }}>
      {pass ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertTriangle size={16} className="shrink-0" />}
      {pass ? passText : failText}
    </p>
  );
}

const emptyItem = (): ReceivingItem => ({
  id: newRecordId(), name: '', storageClass: 'chilled', tempC: null, quantity: '',
  batch: '', unit: 'packs', frozenFirm: null,
});

export function DailyRecords({ recorder, initialKind = 'receivingSending' }: {
  recorder: string;
  initialKind?: ChompKind;
}) {
  const isNew = useNewDesign();
  const restricted = staffRestricted(); // manager edits (delete) hidden/refused for staff
  const [kind, setKind] = useState<ChompKind>(initialKind);
  const [records, setRecords] = useState<ChompRecord[]>(() => listChompRecords(initialKind));
  const [errors, setErrors] = useState<string[]>([]);
  const [savedMsg, setSavedMsg] = useState('');
  const [pending, setPending] = useState<ChompRecord | null>(null);
  const pinSheetProps = useSheetA11y(pending !== null, () => setPending(null));
  // Tab currently on screen, so an undo landing after a tab switch saves
  // the record back without overwriting the newly shown tab's list.
  const kindRef = useRef<ChompKind>(initialKind);

  // Generic text fields, reset per tab; specialised state below.
  const [f, setF] = useState<Record<string, string>>({ date: today() });
  const set = (key: string, value: string) => setF((prev) => ({ ...prev, [key]: value }));
  const val = (key: string) => f[key] ?? '';

  const [items, setItems] = useState<ReceivingItem[]>([emptyItem()]);
  // Simple grouped delivery check (Frozen/Chilled/Dry) for expected orders.
  const [grouped, setGrouped] = useState<GroupedDeliveryState>(emptyGroupedDeliveryState);
  const [exceptionOpenIds, setExceptionOpenIds] = useState<Set<string>>(new Set());
  const resetGrouped = useCallback(() => {
    setGrouped(emptyGroupedDeliveryState());
    setExceptionOpenIds(new Set());
  }, []);
  const [problems, setProblems] = useState<boolean | null>(null);
  const [pestSigns, setPestSigns] = useState<boolean | null>(null);
  const [photo, setPhoto] = useState('');
  const photoRef = useRef<HTMLInputElement>(null);

  const [, setExpandedItemId] = useState<string | null>(null);
  const [collapsedItemIds, setCollapsedItemIds] = useState<Set<string>>(new Set());
  const [orders, setOrders] = useState(() => openSupplierOrders());
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [editing, setEditing] = useState<{ id: string; createdAt: string } | null>(null);
  const [showOrderPicker, setShowOrderPicker] = useState(false);
  const [pickerOrderIds, setPickerOrderIds] = useState<string[] | null>(null);
  const suppliers = useMemo<StoredSupplier[]>(() => {
    const stored = load<StoredSupplier[]>(STORAGE_KEYS.suppliers, []);
    return Array.isArray(stored) ? stored.filter((s) => s?.id && s?.name) : [];
  }, []);

  const applyOrder = useCallback((order: SupplierOrder) => {
    setSelectedOrderId(order.id);
    setItems(receivingItemsFromOrder(order));
    setExpandedItemId(null);
    setProblems(null);
    resetGrouped();
    setF((prev) => ({ ...prev, supplierId: resolveOrderSupplierId(order, suppliers), supplierName: order.supplierName }));
  }, [suppliers, resetGrouped]);
  // Grouped flow: an expected order arrived, all Frozen/Chilled/Dry.
  // Manual entry, sending, and hot/live-shellfish keep the per-item form.
  const groupedMode = !editing && isNew && kind === 'receivingSending' && val('direction') !== 'sending'
    && selectedOrderId !== '' && isGroupableDelivery(items);
  const exceptionIncomplete = groupedMode
    ? items.filter((i) => exceptionOpenIds.has(i.id) && (i.condition ?? 'ok') === 'ok')
    : [];
  const chooseSupplier = (supplierId: string) => {
    set('supplierId', supplierId);
    if (editing) return; // editing never pulls in an expected order
    if (!supplierId || supplierId === '__other') return;
    const supplier = suppliers.find((x) => x.id === supplierId);
    const matches = ordersForSupplier(orders, supplierId, supplier?.name ?? '');
    if (matches.length === 1) applyOrder(matches[0]);
    else if (matches.length > 1) { setPickerOrderIds(matches.map((o) => o.id)); setShowOrderPicker(true); }
  };
  // Opening Receiving with an imported/expected order: populate supplier
  // AND delivered items automatically; multiple orders -> popup to select.
  const autoOrderDone = useRef(false);
  useEffect(() => {
    // An edit deep-link (Suppliers → Edit delivery) wins over auto-order.
    try { if (sessionStorage.getItem('kaio-edit-receiving-id')) { autoOrderDone.current = true; return; } } catch { /* ignore */ }
    if (autoOrderDone.current || initialKind !== 'receivingSending' || !orders.length) return;
    autoOrderDone.current = true;
    if (orders.length === 1) applyOrder(orders[0]);
    else { setPickerOrderIds(null); setShowOrderPicker(true); }
  }, [orders, initialKind, applyOrder]);

  const loadRecordForEdit = useCallback((record: ChompRecord, recordKind: ChompKind) => {
    if (staffRestricted()) return;
    kindRef.current = recordKind;
    setKind(recordKind);
    setRecords(listChompRecords(recordKind));
    setEditing({ id: record.id, createdAt: record.createdAt });
    const nextF: Record<string, string> = { date: record.date || today() };
    for (const [key, value] of Object.entries(record as unknown as Record<string, unknown>)) {
      if (typeof value === 'string' && key !== 'photoDataUrl') nextF[key] = value;
      else if (typeof value === 'number') nextF[key] = String(value);
    }
    setF(nextF);
    if (recordKind === 'receivingSending' && 'items' in record) {
      setItems(record.items.length ? record.items.map((i) => ({ ...i })) : [emptyItem()]);
      setProblems(record.problems);
      setPhoto(record.photoDataUrl || '');
      setExpandedItemId(null);
      setCollapsedItemIds(new Set());
    } else {
      setItems([emptyItem()]);
      setProblems(null);
      setPhoto('');
    }
    if (recordKind === 'pestChecks' && 'signsOfPests' in record) setPestSigns(record.signsOfPests);
    else setPestSigns(null);
    resetGrouped();
    setSelectedOrderId('');
    setErrors([]);
    setSavedMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [resetGrouped]);

  // Deep-link from Suppliers & Deliveries: edit this receiving record.
  const editLinkDone = useRef(false);
  useEffect(() => {
    if (editLinkDone.current) return;
    editLinkDone.current = true;
    let id: string | null = null;
    try {
      id = sessionStorage.getItem('kaio-edit-receiving-id');
      if (id) sessionStorage.removeItem('kaio-edit-receiving-id');
    } catch { /* ignore */ }
    if (!id) return;
    const record = listChompRecords('receivingSending').find((r) => r.id === id);
    if (record) loadRecordForEdit(record, 'receivingSending');
  }, [loadRecordForEdit]);

  const cancelEdit = () => {
    setEditing(null);
    setF({ date: today() });
    setItems([emptyItem()]);
    resetGrouped();
    setProblems(null);
    setPestSigns(null);
    setPhoto('');
    setSelectedOrderId('');
    setErrors([]);
    setSavedMsg('');
  };

  const switchKind = (next: ChompKind) => {
    setEditing(null);
    kindRef.current = next;
    setKind(next);
    setRecords(listChompRecords(next));
    setF({ date: today() });
    setItems([emptyItem()]);
    resetGrouped();
    setProblems(null);
    setPestSigns(null);
    setPhoto('');
    setSelectedOrderId('');
    setExpandedItemId(null);
    setOrders(openSupplierOrders());
    setErrors([]);
    setSavedMsg('');
  };

  const base = useCallback(() => ({
    id: editing?.id ?? newRecordId(),
    date: val('date') || today(),
    recorder,
    signed: false,
    createdAt: editing?.createdAt ?? new Date().toISOString(),
  }), [f, recorder, editing]); // eslint-disable-line react-hooks/exhaustive-deps -- val reads f

  const buildRecord = (): ChompRecord => {
    switch (kind) {
      case 'receivingSending': {
        const order = orders.find((o) => o.id === selectedOrderId);
        const picked = suppliers.find((s) => s.id === (order?.supplierId || val('supplierId')));
        if (groupedMode) {
          const issues = groupedDeliveryIssues(items, grouped);
          const check = toGroupedDeliveryCheck(items, grouped, recorder, new Date().toISOString());
          let correctiveAction = val('correctiveAction').trim();
          if (check.recheckHours && correctiveAction && !/recheck/i.test(correctiveAction)) {
            correctiveAction = `${correctiveAction} · Recheck in ${check.recheckHours} hours`;
          }
          return {
            ...base(), direction: 'receiving' as const,
            supplierId: picked?.id ?? order?.supplierId ?? '', supplierName: order?.supplierName ?? picked?.name ?? val('supplierName').trim(),
            orderId: order?.id ?? '', orderReference: order?.reference ?? '',
            items: applyGroupedChecks(items, grouped),
            problems: issues.length > 0 || exceptionIncomplete.length > 0,
            problemDetail: val('problemDetail').trim() || issues.join('; '),
            correctiveAction, photoDataUrl: photo,
            groupedDelivery: check,
          };
        }
        const issues = receivingIssues(items);
        return {
          ...base(), direction: val('direction') === 'sending' ? 'sending' : 'receiving',
          supplierId: picked?.id ?? order?.supplierId ?? '', supplierName: order?.supplierName ?? picked?.name ?? val('supplierName').trim(),
          orderId: order?.id ?? '', orderReference: order?.reference ?? '',
          items, problems: issues.length ? true : problems,
          problemDetail: val('problemDetail').trim() || issues.join('; '),
          correctiveAction: val('correctiveAction'), photoDataUrl: photo,
        };
      }
      case 'diaryTopics':
        return { ...base(), topic: (val('topic') || '') as DiaryTopic | '', note: val('note'), actionTaken: val('actionTaken') };
      case 'pestChecks':
        return { ...base(), signsOfPests: pestSigns, detail: val('detail'), correctiveAction: val('correctiveAction') };
      case 'maintenance':
        return {
          ...base(), areaOrEquipment: val('areaOrEquipment'), issue: val('issue'),
          actionTaken: val('actionTaken'), status: val('status') === 'done' ? 'done' : 'open',
          completedBy: val('completedBy') || recorder,
        };
      case 'foodRecalls':
        return {
          ...base(), product: val('product'), batchOrLot: val('batchOrLot'),
          supplierName: val('supplierName'), reason: val('reason'),
          quantityOnHand: val('quantityOnHand'), actionTaken: val('actionTaken'),
          notified: val('notified'), status: val('status') === 'closed' ? 'closed' : 'open',
        };
      case 'hotHolding':
        return { ...base(), food: val('food'), time: val('time'), tempC: num(val('tempC')), correctiveAction: val('correctiveAction') };
      case 'reheating':
        return { ...base(), food: val('food'), method: val('method'), tempC: num(val('tempC')), correctiveAction: val('correctiveAction') };
      case 'cooling':
        return {
          ...base(), food: val('food'),
          startTempC: num(val('startTempC')), startTime: val('startTime'),
          midTempC: num(val('midTempC')), midTime: val('midTime'),
          endTempC: num(val('endTempC')), endTime: val('endTime'),
          correctiveAction: val('correctiveAction'),
        };
      case 'meatPoultry':
        return {
          ...base(), product: val('product'),
          protein: val('protein') === 'poultry' ? 'poultry' : 'meat',
          batch: val('batch'), tempC: num(val('tempC')), correctiveAction: val('correctiveAction'),
        };
      case 'calibration': {
        const method = (val('method') || 'ice-point') as CalibrationMethod;
        const readingC = num(val('readingC'));
        const altitudeM = num(val('altitudeM'));
        const { expectedC, accurate } = assessCalibration(method, readingC, altitudeM);
        return {
          ...base(), thermometerId: val('thermometerId'), method, readingC, altitudeM,
          expectedC, accurate, actionTaken: val('actionTaken'),
        };
      }
    }
  };

  const commit = (record: ChompRecord, signOff: SignOff) => {
    const isEdit = !!editing && record.id === editing.id;
    const { errors: errs, saved } = isEdit
      ? updateChompRecord(kind, record, signOff)
      : addChompRecord(kind, record, signOff);
    if (errs.length) { setErrors(errs); return; }
    if (!saved) { setErrors(['Could not save on this device — see the storage warning above.']); return; }
    if (!isEdit && kind === 'receivingSending' && 'orderId' in record && record.orderId) {
      completeSupplierOrder(record.orderId, record.id, record.items, signOff);
      setOrders(openSupplierOrders());
      setSelectedOrderId('');
    }
    setRecords(listChompRecords(kind));
    setErrors([]);
    const groupedDone = kind === 'receivingSending' && 'groupedDelivery' in record && record.groupedDelivery
      ? ` Done by ${record.groupedDelivery.completedBy} at ${format(new Date(record.groupedDelivery.completedAt), 'h:mm a, EEE d MMM')}.`
      : '';
    setSavedMsg(`${CHOMP_KIND_LABELS[kind]} record ${isEdit ? 'updated' : 'saved'}${signOff.signed ? ` (signed by ${signOff.staffName})` : ''}.${groupedDone}`);
    setEditing(null);
    setF({ date: today() });
    setItems([emptyItem()]);
    resetGrouped();
    setExpandedItemId(null);
    setProblems(null);
    setPestSigns(null);
    setPhoto('');
  };

  const handleSave = () => {
    if (editing && staffRestricted()) {
      setErrors(['Only a manager can edit a saved record.']);
      return;
    }
    if (exceptionIncomplete.length) {
      setErrors(exceptionIncomplete.map((i) =>
        `"${i.name.trim()}" is unticked — choose Short, Damaged or Missing, or tick it again`));
      setSavedMsg('');
      return;
    }
    const record = buildRecord();
    const errs = validateRecord(kind, record);
    if (errs.length) { setErrors(errs); setSavedMsg(''); return; }
    if (pinsEnabled()) {
      const session = pinSessionSignOff();
      if (session) commit(record, session);
      else setPending(record);
    } else {
      commit(record, unsignedSignOff(recorder));
    }
  };

  const handleDelete = (id: string) => {
    if (staffRestricted()) return;
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    const deletedKind = kind;
    deleteListItemWithUndo({
      label: `${CHOMP_KIND_LABELS[deletedKind]} record`,
      id,
      getItems: () => listChompRecords(deletedKind),
      persist: (next) => {
        save(CHOMP_KEYS[deletedKind], next);
        if (kindRef.current === deletedKind) setRecords(next);
      },
      onDelete: (removed) => appendAudit(signOff, 'chomp-records', removed.id, 'delete',
        `${CHOMP_KIND_LABELS[deletedKind]} deleted: ${summariseRecord(deletedKind, removed)}`),
      onUndo: (removed) => appendAudit(signOff, 'chomp-records', removed.id, 'create',
        `${CHOMP_KIND_LABELS[deletedKind]} restored (undo delete): ${summariseRecord(deletedKind, removed)}`),
    });
  };

  /** Downscale before storing so photos don't blow the localStorage quota. */
  const handlePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      setPhoto(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.src = url;
  };

  const text = (key: string, label: string, opts: { type?: string; placeholder?: string; hint?: string } = {}) => (
    <Field label={label} hint={opts.hint}>
      <input
        type={opts.type ?? 'text'} value={val(key)} placeholder={opts.placeholder}
        inputMode={opts.type === 'number' ? 'decimal' : undefined}
        onChange={(e) => set(key, e.target.value)} className={inputCls} style={inputStyle}
        aria-label={label}
      />
    </Field>
  );
  const area = (key: string, label: string, placeholder = '') => (
    <Field label={label}>
      <textarea value={val(key)} placeholder={placeholder} rows={2} aria-label={label}
        onChange={(e) => set(key, e.target.value)} className={`${inputCls} py-3 resize-y`} style={inputStyle} />
    </Field>
  );
  const select = (key: string, label: string, options: { value: string; label: string }[]) => (
    <Field label={label}>
      <select value={val(key)} onChange={(e) => set(key, e.target.value)}
        className={inputCls} style={inputStyle} aria-label={label}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );

  const coolingPreview = kind === 'cooling'
    ? assessCooling({
      startTempC: num(val('startTempC')), startTime: val('startTime'),
      midTempC: num(val('midTempC')), midTime: val('midTime'),
      endTempC: num(val('endTempC')), endTime: val('endTime'),
    })
    : null;
  const deliveryIssues = kind !== 'receivingSending' ? []
    : groupedMode ? groupedDeliveryIssues(items, grouped)
    : receivingIssues(items);
  const anythingWrong = problems === true || deliveryIssues.length > 0 || exceptionIncomplete.length > 0;
  const updateItem = (id: string, patch: Partial<ReceivingItem>) => {
    const next = items.map((it) => it.id === id ? { ...it, ...patch } : it);
    setItems(next);
    if (!groupedMode && receivingIssues(next).length) setProblems(true);
  };
  // Grouped exceptions: untick an item, then mark short / damaged / missing.
  const toggleException = (item: ReceivingItem) => {
    if (exceptionOpenIds.has(item.id) || (item.condition ?? 'ok') !== 'ok') {
      setExceptionOpenIds((prev) => { const n = new Set(prev); n.delete(item.id); return n; });
      updateItem(item.id, {
        condition: 'ok',
        quantity: item.expectedQuantity ?? item.quantity,
      });
    } else {
      setExceptionOpenIds((prev) => new Set(prev).add(item.id));
    }
  };
  const chooseException = (item: ReceivingItem, condition: 'short' | 'damaged' | 'missing') => {
    updateItem(item.id, {
      condition,
      quantity: condition === 'missing' ? '0'
        : item.quantity === '0' ? item.expectedQuantity ?? '' : item.quantity,
    });
  };
  // Video-checklist state (display only — the same assessReceivingItem
  // verdicts drive issues/corrective/photo logic): an item is "checked"
  // once named, counted, condition OK/full and within its limit.
  const itemChecked = (item: ReceivingItem) => {
    const verdict = assessReceivingItem(item);
    return !!item.name.trim() && !!item.quantity.trim()
      && (item.condition ?? 'ok') === 'ok' && verdict !== 'fail'
      && (verdict === 'pass' || item.storageClass === 'dry' || item.storageClass === 'ambient')
      && !(item.expectedQuantity && Number(item.quantity || 0) < Number(item.expectedQuantity));
  };
  const videoReceiving = isNew && kind === 'receivingSending';
  const selectedOrder = orders.find((o) => o.id === selectedOrderId);
  const pickedSupplier = suppliers.find((s) => s.id === val('supplierId'));
  const supplierDisplay = selectedOrder?.supplierName ?? pickedSupplier?.name ?? val('supplierName').trim();
  const sending = val('direction') === 'sending';
  const checkedCount = items.filter(itemChecked).length;
  const categorySummary = [...new Set(items.filter((i) => i.name.trim()).map((i) =>
    RECEIVING_CATEGORIES.find((c) => c.value === i.storageClass)?.label ?? i.storageClass))]
    .map((label, i) => (i === 0 ? label : label.toLowerCase())).join(' & ');
  const headerChip = selectedOrder
    ? `${selectedOrder.supplierName} Delivery · Due ${format(new Date(`${selectedOrder.expectedDate}T00:00:00`), 'EEE d MMM')}`
    : supplierDisplay
      ? `${supplierDisplay} ${sending ? 'dispatch' : 'Delivery'}`
      : orders[0]
        ? `${orders[0].supplierName} Delivery · Due ${format(new Date(`${orders[0].expectedDate}T00:00:00`), 'EEE d MMM')}`
        : 'No delivery selected';
  // Flat-design result cards for the receiving form (display only).
  const resultCards = (() => {
    if (!isNew || kind !== 'receivingSending') return [];
    const named = items.filter((i) => i.name.trim() && i.condition !== 'missing');
    const cards: { key: string; label: string; icon: typeof Thermometer; value: string; detail: string; tone: 'pass' | 'fail' | 'warn'; pill: string; pct: number | null }[] = [];
    const tempCard = (key: string, label: string, icon: typeof Thermometer, temps: number[], limit: number, detail: string, pass: (t: number) => boolean, pick: (t: number[]) => number) => {
      const t = temps.length ? pick(temps) : null;
      cards.push({
        key, label, icon,
        value: t == null ? '—' : `${t.toFixed(1)} °C`, detail,
        tone: t == null ? 'warn' : pass(t) ? 'pass' : 'fail',
        pill: t == null ? 'No temp' : pass(t) ? '✓ Pass' : '✗ Fail',
        pct: t == null ? null : Math.max(0, Math.min(100, (t / limit) * 100)),
      });
    };
    const chilled = named.filter((i) => i.storageClass === 'chilled');
    if (chilled.length) tempCard('chilled', 'Chilled Temperature', Thermometer,
      chilled.map((i) => i.tempC).filter((t): t is number => t != null), 5, 'Safe limit ≤ 5°C', (t) => t <= 5, (t) => Math.max(...t));
    const shellfish = named.filter((i) => i.storageClass === 'live-shellfish');
    if (shellfish.length) tempCard('shellfish', 'Live Shellfish Temperature', Thermometer,
      shellfish.map((i) => i.tempC).filter((t): t is number => t != null), 10, 'Safe limit ≤ 10°C', (t) => t <= 10, (t) => Math.max(...t));
    const frozen = named.filter((i) => i.storageClass === 'frozen');
    if (frozen.length) {
      const verdicts = frozen.map((i) => assessReceivingItem(i));
      const firm = verdicts.includes('fail') ? false : verdicts.every((v) => v === 'pass') ? true : null;
      cards.push({
        key: 'frozen', label: 'Frozen State Firm', icon: Snowflake,
        value: firm == null ? '—' : firm ? 'Yes' : 'No',
        detail: firm == null ? 'Check frozen items are solid' : firm ? 'Yes — solidly frozen. No thawing or refreezing' : 'No — thawing or refreezing signs',
        tone: firm == null ? 'warn' : firm ? 'pass' : 'fail',
        pill: firm == null ? 'Not checked' : firm ? '✓ Pass' : '✗ Fail',
        pct: null,
      });
    }
    const hot = named.filter((i) => i.storageClass === 'hot');
    if (hot.length) tempCard('hot', 'Hot Temperature', Flame,
      hot.map((i) => i.tempC).filter((t): t is number => t != null), 60, 'Safe limit ≥ 60°C', (t) => t >= 60, (t) => Math.min(...t));
    return cards;
  })();
  const calibrationPreview = kind === 'calibration'
    ? assessCalibration((val('method') || 'ice-point') as CalibrationMethod, num(val('readingC')), num(val('altitudeM')))
    : null;

  return (
    <div className="space-y-4 content-area px-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] min-w-0"
      style={isNew ? { background: 'var(--fl-paper)' } : undefined}>
      <Reveal>
        {videoReceiving ? (
          <div className="flex flex-wrap items-start justify-between gap-3 pt-2">
            <div className="min-w-0">
              <p className="fl-label" style={{ color: 'var(--fl-lime-deep)' }}>Delivery receiving</p>
              <h1 className="text-[32px] leading-tight font-bold" style={{ color: 'var(--fl-ink)' }}>Delivery Receiving</h1>
            </div>
            <span className="inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-semibold"
              style={{ background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', color: 'var(--fl-ink)' }}>
              <Truck size={16} className="shrink-0" style={{ color: 'var(--fl-lime-deep)' }} />
              <span className="truncate">{headerChip}</span>
            </span>
          </div>
        ) : (
        <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-4`}
          style={isNew ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)' } : { background: 'linear-gradient(135deg, var(--navy), var(--navy-bright))' }}>
          <h2 className="flex items-center gap-2.5 text-lg font-bold" style={{ color: isNew ? 'var(--fl-ink)' : 'var(--btn-primary-text)' }}>
            {isNew ? <ItemIcon icon={ClipboardList} /> : <ClipboardList size={20} />} Kaio Records
          </h2>
          <p className="text-sm mt-1" style={isNew ? { color: 'var(--fl-muted)' } : { color: 'var(--btn-primary-text)', opacity: 0.85 }}>
            Receiving &amp; sending, recalls, hot holding, reheating, cooling and more.
          </p>
        </div>
        )}
      </Reveal>

      <div className="flex gap-2 scroll-row-x pb-1 -mx-4 px-4" role="tablist" aria-label="Record type">
        {KINDS.map((k) => (
          <button
            key={k} type="button" role="tab" aria-selected={kind === k}
            onClick={() => switchKind(k)}
            className={`shrink-0 whitespace-nowrap min-h-[44px] px-4 text-sm font-semibold transition-all active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
            style={isNew
              ? (kind === k
                ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' })
              : (kind === k
                ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' })}
          >
            {CHOMP_KIND_LABELS[k]}
          </button>
        ))}
      </div>

      {editing && (
        <div className="flex items-center justify-between gap-3 rounded-2xl p-3" role="status"
          style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Editing saved {CHOMP_KIND_LABELS[kind]} record — original stays in the audit trail.
          </p>
          <button type="button" onClick={cancelEdit} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm font-medium shrink-0">
            Cancel edit
          </button>
        </div>
      )}
      <Reveal key={kind}>
        <div className={videoReceiving ? 'space-y-4' : `${isNew ? 'fl-card' : 'card'} rounded-2xl p-4 space-y-4`}
          style={!videoReceiving && isNew ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)' } : undefined}>
          {!videoReceiving && (<>
          <h3 className="text-base font-bold" style={{ color: isNew ? 'var(--fl-ink)' : 'var(--text)' }}>
            {editing ? 'Edit' : 'New'} {CHOMP_KIND_LABELS[kind]} Record
          </h3>
          {text('date', 'Date', { type: 'date' })}
          </>)}

          {kind === 'receivingSending' && (
            <>
              {videoReceiving ? (
                <section className="fl-card rounded-[18px] p-4" aria-label="Delivery summary"
                  style={{ background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', boxShadow: 'var(--fl-shadow)' }}>
                  <div className="flex items-center gap-3">
                    <ItemIcon icon={Truck} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[17px] font-bold leading-snug truncate" style={{ color: 'var(--fl-ink)' }}>
                        {supplierDisplay ? `${supplierDisplay} ${sending ? 'dispatch' : 'delivery'}` : 'Select supplier'}
                      </p>
                      <p className="text-[13px] leading-snug truncate" style={{ color: 'var(--fl-muted)' }}>
                        {[selectedOrder?.reference ? `Invoice / order ${selectedOrder.reference}` : null,
                          `${items.length} item${items.length === 1 ? '' : 's'}`,
                          categorySummary || null].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[15px] font-bold" style={{ color: 'var(--fl-ink)', fontVariantNumeric: 'tabular-nums' }}>{format(new Date(), 'h:mm a')}</p>
                      <p className="text-xs" style={{ color: 'var(--fl-muted)' }}>{sending ? 'Sending' : 'Received'} {format(new Date(`${val('date') || today()}T00:00:00`), 'EEE d MMM')}</p>
                    </div>
                  </div>
                  <div className="mt-3.5 space-y-2.5 pt-3.5" style={{ borderTop: '1px solid var(--fl-border)' }}>
                    {!sending && orders.length > 0 && (
                      <select value={selectedOrderId} aria-label="Expected supplier order" className={inputCls} style={inputStyle}
                        onChange={(e) => { const order = orders.find((o) => o.id === e.target.value); if (order) applyOrder(order); else { setSelectedOrderId(''); setItems([emptyItem()]); resetGrouped(); } }}>
                        <option value="">No expected order — enter manually</option>
                        {orders.map((o) => <option key={o.id} value={o.id}>{o.supplierName} · expected {o.expectedDate}{o.reference ? ` · ${o.reference}` : ''} · {o.items.length} items</option>)}
                      </select>
                    )}
                    <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-2.5">
                      {suppliers.length > 0 ? (
                        <select value={val('supplierId')} aria-label="Supplier" className={inputCls} style={inputStyle}
                          onChange={(e) => chooseSupplier(e.target.value)}>
                          <option value="">Select supplier… *</option>
                          {suppliers.map((sup) => <option key={sup.id} value={sup.id}>{sup.name}</option>)}
                          <option value="__other">Other / not listed…</option>
                        </select>
                      ) : (
                        <input value={val('supplierName')} placeholder="Supplier *" aria-label="Supplier"
                          onChange={(e) => set('supplierName', e.target.value)} className={inputCls} style={inputStyle} />
                      )}
                      <input type="date" value={val('date')} aria-label="Date"
                        onChange={(e) => set('date', e.target.value)} className={inputCls} style={inputStyle} />
                    </div>
                    {suppliers.length > 0 && val('supplierId') === '__other' && (
                      <input value={val('supplierName')} placeholder="Supplier name *" aria-label="Supplier name"
                        onChange={(e) => set('supplierName', e.target.value)} className={inputCls} style={inputStyle} />
                    )}
                    <div className="flex gap-2" role="group" aria-label="Direction">
                      {([['receiving', 'Receiving (delivery in)'], ['sending', 'Sending (goods out)']] as const).map(([v, label]) => (
                        <button key={v} type="button" aria-pressed={(val('direction') || 'receiving') === v}
                          onClick={() => set('direction', v)}
                          className="flex-1 min-h-[44px] rounded-full px-3 text-sm font-semibold active:scale-95"
                          style={(val('direction') || 'receiving') === v
                            ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                            : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' }}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              ) : (<>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                Delivery arrived? Pick supplier, add each item, tap its temperature — Kaio checks the limit for you.
              </p>
              {select('direction', 'Direction', [
                { value: 'receiving', label: 'Receiving (delivery in)' },
                { value: 'sending', label: 'Sending (goods out)' },
              ])}
              {val('direction') !== 'sending' && orders.length > 0 && (
                <Field label="Expected supplier order" hint="Pick the order that arrived — items, quantities and categories fill in for item-by-item checking.">
                  <select value={selectedOrderId} aria-label="Expected supplier order" className={inputCls} style={inputStyle}
                    onChange={(e) => { const order = orders.find((o) => o.id === e.target.value); if (order) applyOrder(order); else { setSelectedOrderId(''); setItems([emptyItem()]); resetGrouped(); } }}>
                    <option value="">No expected order — enter manually</option>
                    {orders.map((o) => <option key={o.id} value={o.id}>{o.supplierName} · expected {o.expectedDate}{o.reference ? ` · ${o.reference}` : ''} · {o.items.length} items</option>)}
                  </select>
                </Field>
              )}
              {suppliers.length > 0 ? (
                <>
                  <Field label="Supplier *">
                    <select value={val('supplierId')} onChange={(e) => chooseSupplier(e.target.value)} className={inputCls} style={inputStyle} aria-label="Supplier *">
                      <option value="">Select supplier…</option>
                      {suppliers.map((sup) => <option key={sup.id} value={sup.id}>{sup.name}</option>)}
                      <option value="__other">Other / not listed…</option>
                    </select>
                  </Field>
                  {val('supplierId') === '__other' &&
                    text('supplierName', 'Supplier name *', { placeholder: 'e.g. Bidfood, Gilmours' })}
                </>
              ) : text('supplierName', 'Supplier *', { placeholder: 'e.g. Bidfood, Gilmours', hint: 'Add suppliers in Suppliers & Deliveries to get a dropdown next time.' })}
              </>)}
              {!sending && orders.length > 0 && (
                <button type="button" onClick={() => { setPickerOrderIds(null); setShowOrderPicker(true); }}
                  className="w-full min-h-[48px] rounded-full text-sm font-bold active:scale-[0.99]"
                  style={{ background: 'var(--fl-lime, #171717)', color: 'var(--fl-on-lime, #ffffff)', border: '1px solid var(--fl-lime, #171717)' }}>
                  Select delivered items from order ({orders.length})
                </button>
              )}
              {groupedMode && (
                <GroupedDeliveryFlow
                  items={items}
                  state={grouped}
                  onState={(patch) => setGrouped((prev) => ({ ...prev, ...patch }))}
                  exceptionOpenIds={exceptionOpenIds}
                  onToggleException={toggleException}
                  onChooseException={chooseException}
                  onUpdateItem={updateItem}
                  recorder={recorder}
                />
              )}
              {!groupedMode && (
              <div className={videoReceiving ? 'fl-card rounded-[18px] px-4 pt-4 pb-2' : 'space-y-3'}
                style={videoReceiving ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', boxShadow: 'var(--fl-shadow)' } : undefined}>
                {videoReceiving ? (
                  <div className="flex items-center justify-between gap-3 pb-1">
                    <h2 className="text-[17px] font-bold" style={{ color: 'var(--fl-ink)' }}>Items</h2>
                    <span className="text-sm font-bold" style={{ color: 'var(--fl-lime-deep)' }}>{checkedCount} of {items.length} checked</span>
                  </div>
                ) : (
                <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Items</span>
                )}
                {items.map((item, i) => {
                  const verdict = assessReceivingItem(item);
                  const cat = RECEIVING_CATEGORIES.find((c) => c.value === item.storageClass);
                  const itemOk = itemChecked(item);
                  const expanded = !videoReceiving || !collapsedItemIds.has(item.id);
                  const FoodIcon = itemIconFor(item.name, item.storageClass);
                  const rowPill = itemOk
                    ? { tone: 'pass' as const, text: '✓ Checked' }
                    : verdict === 'fail' || item.condition === 'damaged' || item.condition === 'missing'
                      ? { tone: 'fail' as const, text: item.condition && item.condition !== 'ok' ? item.condition : '✗ Fail' }
                      : item.condition === 'short' || (item.expectedQuantity && Number(item.quantity || 0) < Number(item.expectedQuantity))
                        ? { tone: 'warn' as const, text: 'Short' }
                        : { tone: 'neutral' as const, text: 'Check' };
                  return (
                  <div key={item.id}
                    className={videoReceiving ? '' : 'rounded-xl p-3 space-y-3'}
                    style={videoReceiving
                      ? { borderTop: i === 0 ? undefined : '1px solid var(--fl-border)' }
                      : { background: 'var(--bg-alt)', border: verdict === 'fail' ? '2px solid #dc2626' : undefined }}>
                    {videoReceiving && (
                      <button type="button" aria-expanded={expanded}
                        aria-label={`${item.name.trim() || `Item ${i + 1}`} — ${rowPill.text}. Tap to ${expanded ? 'collapse' : 'edit'}`}
                        onClick={() => setCollapsedItemIds((prev) => { const n = new Set(prev); if (expanded) n.add(item.id); else n.delete(item.id); return n; })}
                        className="flex w-full items-center gap-3 py-3 text-left min-h-[56px]">
                        <FlCheckbox checked={itemOk} />
                        <span className="grid w-8 shrink-0 place-items-center" aria-hidden="true">
                          <FoodIcon size={22} strokeWidth={2} style={{ color: 'var(--fl-lime-deep)' }} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold leading-snug break-words" style={{ color: 'var(--fl-ink)' }}>
                            {item.name.trim() || 'New item'}
                            {item.quantity.trim() && <span className="font-medium" style={{ color: 'var(--fl-muted)' }}> x{item.quantity}{item.unit ? ` ${item.unit}` : ''}</span>}
                          </span>
                          <span className="block text-xs leading-snug" style={{ color: 'var(--fl-muted)' }}>
                            {[cat?.label, cat?.limit, item.batch ? `Batch ${item.batch}` : null,
                              item.tempC != null ? `${item.tempC}°C` : null,
                              item.storageClass === 'frozen' && item.frozenFirm != null ? (item.frozenFirm ? 'Frozen firm' : 'Not firm') : null,
                            ].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {item.quantity.trim() && (
                          <span className="shrink-0 text-[15px] font-medium" style={{ color: 'var(--fl-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            x{item.quantity}{item.unit && item.unit !== 'packs' && item.unit !== 'each' ? ` ${item.unit}` : ''}
                          </span>
                        )}
                        <FlPill tone={rowPill.tone}>{rowPill.text}</FlPill>
                        <ChevronDown size={18} className="shrink-0 transition-transform" style={{ color: 'var(--fl-muted)', transform: expanded ? 'rotate(180deg)' : undefined }} />
                      </button>
                    )}
                    {expanded && (
                    <div className={videoReceiving ? 'space-y-3 pb-4 pl-1' : 'space-y-3'}>
                    <div className="flex gap-2">
                      <input value={item.name} placeholder="Item name *" aria-label={`Item ${i + 1} name`}
                        onChange={(e) => updateItem(item.id, { name: e.target.value })}
                        className={`${inputCls} flex-1 min-w-0`} style={inputStyle} />
                      {items.length > 1 && (
                        <button type="button" aria-label={`Remove item ${i + 1}`}
                          onClick={() => setItems(items.filter((it) => it.id !== item.id))}
                          className="w-11 min-h-[44px] flex items-center justify-center rounded-xl text-red-400 shrink-0">
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                    <div>
                      <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>Category</span>
                      <div className="flex flex-wrap gap-2" role="group" aria-label={`Item ${i + 1} category`}>
                        {RECEIVING_CATEGORIES.map((c) => (
                          <button key={c.value} type="button" aria-pressed={item.storageClass === c.value}
                            onClick={() => { const y = window.scrollY; updateItem(item.id, { storageClass: c.value, tempC: c.value === 'dry' ? null : item.tempC, frozenFirm: c.value === 'frozen' ? item.frozenFirm ?? null : null }); requestAnimationFrame(() => window.scrollTo(0, y)); }}
                            className={`min-h-[44px] px-3 text-sm font-semibold active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
                            style={isNew
                              ? (item.storageClass === c.value
                                ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                                : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' })
                              : (item.storageClass === c.value
                                ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                                : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' })}>
                            {c.label} <span style={{ opacity: 0.75 }}>{c.limit}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="col-span-2 min-w-0">
                        {isNew && <span className="fl-label block mb-1" style={{ color: 'var(--fl-muted)' }}>Batch / lot</span>}
                        <input value={item.batch ?? ''} placeholder="Batch / lot" aria-label={`Item ${i + 1} batch`}
                          onChange={(e) => updateItem(item.id, { batch: e.target.value })}
                          className={inputCls} style={inputStyle} />
                      </div>
                      <div className="min-w-0">
                        {isNew && <span className="fl-label block mb-1" style={{ color: 'var(--fl-muted)' }}>{item.expectedQuantity ? 'Received *' : 'Qty *'}</span>}
                        <input value={item.quantity} placeholder={item.expectedQuantity ? "Received *" : "Qty *"} inputMode="decimal" aria-label={`Item ${i + 1} quantity`}
                          onChange={(e) => updateItem(item.id, { quantity: e.target.value })}
                          className={inputCls} style={inputStyle} />
                      </div>
                      <div className="min-w-0">
                        {isNew && <span className="fl-label block mb-1" style={{ color: 'var(--fl-muted)' }}>Unit</span>}
                        <select value={item.unit ?? 'packs'} aria-label={`Item ${i + 1} unit`}
                          onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                          className={inputCls} style={inputStyle}>
                          {RECEIVING_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </div>
                    </div>
                    {item.expectedQuantity && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Expected {item.expectedQuantity} {item.unit} — quantity above is received. Check this item:</p>
                        <div className="flex flex-wrap gap-2" role="group" aria-label={`Item ${i + 1} condition`}>
                          {(['ok','short','damaged','missing'] as const).map((c) => (
                            <button key={c} type="button" aria-pressed={(item.condition ?? 'ok') === c}
                              onClick={() => updateItem(item.id, { condition: c, quantity: c === 'missing' ? '0' : item.quantity === '0' ? item.expectedQuantity ?? '' : item.quantity, tempC: c === 'missing' ? null : item.tempC })}
                              className={`min-h-[44px] px-3 text-sm font-semibold capitalize active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
                              style={isNew
                                ? ((item.condition ?? 'ok') === c
                                  ? (c === 'ok'
                                    ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                                    : c === 'short'
                                      ? { background: 'var(--fl-warn-bg)', color: 'var(--fl-warn-text)', border: '1px solid var(--fl-warn-text)' }
                                      : { background: 'var(--fl-fail-bg)', color: 'var(--fl-fail-text)', border: '1px solid var(--fl-fail-text)' })
                                  : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' })
                                : ((item.condition ?? 'ok') === c
                                  ? { background: c === 'ok' ? '#22c55e' : '#b45309', color: '#fff' }
                                  : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' })}>
                              {c === 'ok' ? 'OK / full' : c}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {item.storageClass === 'frozen' && item.condition !== 'missing' && (
                      <YesNo yesIsGood label="Frozen firm / solid?" value={item.frozenFirm ?? null}
                        onChange={(v) => updateItem(item.id, { frozenFirm: v })} />
                    )}
                    {item.condition !== 'missing' && item.storageClass !== 'dry' && item.storageClass !== 'ambient' && (
                      <div>
                        <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>
                          Temperature °C {item.storageClass === 'frozen' ? '(optional)' : '*'} — limit {cat?.limit}
                        </span>
                        <div className="flex flex-wrap gap-2" role="group" aria-label={`Item ${i + 1} temperature picker`}>
                          {receivingTempChips(item.storageClass).map((n) => {
                            const ok = assessReceivingItem({ ...item, tempC: n, frozenFirm: item.storageClass === 'frozen' ? true : item.frozenFirm }) === 'pass'
                              || (item.storageClass === 'frozen' && n <= -18);
                            const selected = item.tempC === n;
                            return (
                              <button key={n} type="button" aria-pressed={selected}
                                aria-label={`${n} degrees`}
                                onClick={() => updateItem(item.id, { tempC: n })}
                                className={`min-h-[44px] min-w-[52px] px-2 text-sm font-bold active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
                                style={isNew
                                  ? (selected
                                    ? (ok
                                      ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
                                      : { background: 'var(--fl-fail-bg)', color: 'var(--fl-fail-text)', border: '1px solid var(--fl-fail-text)' })
                                    : { background: 'var(--fl-surface)', color: ok ? 'var(--fl-lime-deep)' : '#dc2626', border: `1px solid ${ok ? 'var(--fl-border)' : '#fca5a5'}` })
                                  : (selected
                                    ? { background: ok ? '#22c55e' : '#ef4444', color: '#fff' }
                                    : { background: 'var(--bg-card)', color: ok ? 'var(--navy)' : '#dc2626', border: `1px solid ${ok ? 'var(--border)' : '#fca5a5'}` })}>
                                {n}°
                              </button>
                            );
                          })}
                          <input type="number" inputMode="decimal" placeholder="Exact °C" aria-label={`Item ${i + 1} exact temperature`}
                            value={item.tempC ?? ''}
                            onChange={(e) => updateItem(item.id, { tempC: num(e.target.value) })}
                            className={`${inputCls} w-28`} style={inputStyle} />
                        </div>
                      </div>
                    )}
                    <Verdict state={verdict}
                      passText={item.storageClass === 'frozen' ? 'Frozen firm — OK' : `Within limit (${cat?.limit})`}
                      failText={item.storageClass === 'frozen' ? 'Not frozen firm — corrective action + photo required below' : `Out of limit (${cat?.limit}) — corrective action + photo required below`} />
                    </div>
                    )}
                  </div>
                  );
                })}
                <button type="button" onClick={() => { const it = emptyItem(); setItems([...items, it]); setExpandedItemId(it.id); }}
                  className={`w-full min-h-[48px] text-sm font-semibold flex items-center justify-center gap-2 ${videoReceiving ? 'rounded-full my-3' : 'btn-outline rounded-xl'}`}
                  style={videoReceiving ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', color: 'var(--fl-lime-deep)' } : undefined}>
                  <Plus size={16} /> Add item
                </button>
              </div>
              )}
              {!groupedMode && resultCards.length > 0 && (
                <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-3" aria-label="Delivery temperature results">
                  {resultCards.map((card) => (
                    <div key={card.key} className="fl-card rounded-[18px] p-4" style={{ background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', boxShadow: 'var(--fl-shadow)' }}>
                      <p className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--fl-muted)' }}>
                        <card.icon size={15} style={{ color: 'var(--fl-lime-deep)' }} /> {card.label}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--fl-ink)', fontSize: 34, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{card.value}</span>
                        <FlPill tone={card.tone}>{card.pill}</FlPill>
                      </div>
                      <p className="mt-1.5 text-[13px] leading-snug" style={{ color: 'var(--fl-muted)' }}>{card.detail}</p>
                      {card.pct != null && (
                        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--fl-border)' }} aria-hidden="true">
                          <div className="h-full rounded-full" style={{ width: `${card.pct}%`, background: card.tone === 'fail' ? '#dc2626' : 'var(--fl-lime)' }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {deliveryIssues.length > 0 && (
                <div className={`${isNew ? 'fl-card rounded-2xl' : 'rounded-xl'} p-3`} role="alert"
                  style={isNew ? { background: 'var(--fl-fail-bg)', border: '1px solid #fca5a5' } : { background: 'rgba(220,38,38,0.08)', border: '1px solid #fca5a5' }}>
                  <p className="text-sm font-bold flex items-center gap-1.5" style={{ color: isNew ? 'var(--fl-fail-text)' : '#dc2626' }}>
                    <AlertTriangle size={16} /> Out of limit — {deliveryIssues.join('; ')}
                  </p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                    {groupedMode
                      ? 'Choose the corrective action and add a photo before confirming.'
                      : 'Anything wrong is set to Yes. Choose what you did and add a photo before saving.'}
                  </p>
                </div>
              )}
              <div className={videoReceiving ? 'fl-card rounded-[18px] p-4 space-y-4' : 'space-y-4'}
                style={videoReceiving ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', boxShadow: 'var(--fl-shadow)' } : undefined}>
              {groupedMode ? (
                anythingWrong && (
                  <h2 className="text-[17px] font-bold" style={{ color: 'var(--fl-ink)' }}>
                    Problem — corrective action + photo
                  </h2>
                )
              ) : (
                <YesNo label="Anything wrong? (damaged, packaging, use-by, smell, short delivery…)" value={anythingWrong ? true : problems} onChange={setProblems} />
              )}
              {anythingWrong && (
                <>
                  {area('problemDetail', 'What was wrong?', deliveryIssues.join('; ') || 'What was wrong?')}
                  <div>
                    <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>Corrective action * — tap one</span>
                    <div className="flex flex-wrap gap-2">
                      {RECEIVING_CORRECTIVE_ACTIONS.map((a) => (
                        <button key={a} type="button" aria-pressed={val('correctiveAction') === a}
                          onClick={() => set('correctiveAction', a)}
                          className={`min-h-[44px] px-3 text-sm font-semibold active:scale-95 ${isNew ? 'rounded-full' : 'rounded-xl'}`}
                          style={isNew
                            ? (val('correctiveAction') === a
                              ? { background: 'var(--fl-warn-bg)', color: 'var(--fl-warn-text)', border: '1px solid var(--fl-warn-text)' }
                              : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' })
                            : (val('correctiveAction') === a
                              ? { background: '#b45309', color: '#fff' }
                              : { background: 'var(--bg-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' })}>
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                  {area('correctiveAction', 'Corrective action detail *', 'e.g. Returned to supplier, discarded, rapid-chilled…')}
                </>
              )}
              <div>
                <span className={`block mb-1 ${isNew ? 'fl-label' : 'text-sm font-medium'}`} style={{ color: isNew ? 'var(--fl-muted)' : 'var(--text)' }}>
                  Photo evidence {anythingWrong ? '* (required — anything wrong / out of limit)' : '(optional)'}
                </span>
                {photo ? (
                  <div className="relative">
                    <img src={photo} alt="Receiving / sending evidence" className="w-full max-w-full h-auto rounded-xl" />
                    <button type="button" aria-label="Remove photo"
                      onClick={() => { setPhoto(''); if (photoRef.current) photoRef.current.value = ''; }}
                      className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center rounded-xl"
                      style={{ background: 'var(--bg-card)', color: 'var(--text)' }}>
                      <X size={18} />
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => photoRef.current?.click()}
                    className={`btn-outline w-full min-h-[44px] text-sm font-semibold flex items-center justify-center gap-2 ${isNew ? 'rounded-full' : 'rounded-xl'}`}>
                    <Camera size={16} /> Take / choose photo
                  </button>
                )}
                <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden
                  onChange={handlePhoto} aria-label="Upload photo" />
              </div>
              </div>
              {!videoReceiving && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Saving asks for PIN sign-off (when PINs are on), writes the audit trail, and this delivery is included in the Verification Pack.
              </p>
              )}
            </>
          )}

          {kind === 'diaryTopics' && (
            <>
              {select('topic', 'Diary topic', [
                { value: '', label: 'Select a topic…' },
                ...DIARY_TOPICS.map((t) => ({ value: t, label: t })),
              ])}
              {area('note', 'Note', 'What happened?')}
              {area('actionTaken', 'Action taken (optional)')}
            </>
          )}

          {kind === 'pestChecks' && (
            <>
              <YesNo label="Signs of pests?" value={pestSigns} onChange={setPestSigns} />
              {pestSigns && (
                <>
                  {area('detail', 'Pest signs detail', 'Droppings, gnawing, live insects, where…')}
                  {area('correctiveAction', 'Corrective action', 'e.g. Pest contractor called, food discarded, gaps sealed…')}
                </>
              )}
            </>
          )}

          {kind === 'maintenance' && (
            <>
              {text('areaOrEquipment', 'Area / equipment', { placeholder: 'e.g. Walk-in chiller, back door seal' })}
              {area('issue', 'Issue / task')}
              {select('status', 'Status', [
                { value: 'open', label: 'Open — needs doing' },
                { value: 'done', label: 'Done' },
              ])}
              {area('actionTaken', 'Action taken')}
              {text('completedBy', 'Completed by', { placeholder: recorder })}
            </>
          )}

          {kind === 'foodRecalls' && (
            <>
              {text('product', 'Product *')}
              {text('batchOrLot', 'Batch / lot')}
              {text('supplierName', 'Supplier')}
              {area('reason', 'Recall reason *', 'e.g. Undeclared allergen, contamination…')}
              {text('quantityOnHand', 'Quantity on hand')}
              {area('actionTaken', 'Action taken *', 'Removed from sale, quarantined, returned, destroyed…')}
              {text('notified', 'Notified', { placeholder: 'Supplier / MPI / customers' })}
              {select('status', 'Status', [
                { value: 'open', label: 'Open' },
                { value: 'closed', label: 'Closed' },
              ])}
            </>
          )}

          {kind === 'hotHolding' && (
            <>
              {text('food', 'Food *', { placeholder: 'e.g. Butter chicken' })}
              {text('time', 'Time', { type: 'time' })}
              {text('tempC', 'Temperature (°C) *', { type: 'number', hint: 'Must stay at or above 60°C.' })}
              <Verdict state={assessHotHolding(num(val('tempC')))} passText="At or above 60°C" failText="Below 60°C — reheat to 75°C or discard" />
              {area('correctiveAction', 'Corrective action (required below 60°C)')}
            </>
          )}

          {kind === 'reheating' && (
            <>
              {text('food', 'Food *')}
              {text('method', 'Method', { placeholder: 'e.g. Oven 180°C, microwave, stovetop' })}
              {text('tempC', 'Temperature (°C) *', { type: 'number', hint: 'Reheat rapidly to at least 75°C, once only.' })}
              <Verdict state={assessReheating(num(val('tempC')))} passText="At or above 75°C" failText="Below 75°C — keep reheating" />
              {area('correctiveAction', 'Corrective action (required below 75°C)')}
            </>
          )}

          {kind === 'cooling' && (
            <>
              {text('food', 'Food *', { placeholder: 'e.g. Cooked rice, curry' })}
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                Stage 1: 60°C → 21°C within 2 hours. Stage 2: 21°C → 5°C within a further 4 hours.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {text('startTempC', 'Start temp (°C)', { type: 'number' })}
                {text('startTime', 'Start time', { type: 'time' })}
                {text('midTempC', 'Stage 1 temp (°C)', { type: 'number' })}
                {text('midTime', 'Stage 1 time', { type: 'time' })}
                {text('endTempC', 'Stage 2 temp (°C)', { type: 'number' })}
                {text('endTime', 'Stage 2 time', { type: 'time' })}
              </div>
              {coolingPreview && (val('midTempC') || val('endTempC')) && (
                <Verdict state={coolingPreview.pass ? 'pass' : 'fail'}
                  passText="Both cooling stages met"
                  failText={coolingPreview.problems.join('; ')} />
              )}
              {area('correctiveAction', 'Corrective action (required if a stage is missed)')}
            </>
          )}

          {kind === 'meatPoultry' && (
            <>
              {select('protein', 'Protein', [
                { value: 'meat', label: 'Meat' },
                { value: 'poultry', label: 'Poultry' },
              ])}
              {text('product', 'Product *', { placeholder: 'e.g. Chicken thighs, beef patties' })}
              {text('batch', 'Batch')}
              {text('tempC', 'Core temperature (°C) *', { type: 'number', hint: 'Weekly batch check — at least 75°C.' })}
              <Verdict state={assessMeatPoultry(num(val('tempC')))} passText="At or above 75°C" failText="Below 75°C — keep cooking" />
              {area('correctiveAction', 'Corrective action (required below 75°C)')}
            </>
          )}

          {kind === 'calibration' && (
            <>
              {text('thermometerId', 'Thermometer ID *', { placeholder: 'e.g. T-001' })}
              {select('method', 'Method', [
                { value: 'ice-point', label: 'Ice point (expected 0°C)' },
                { value: 'boiling-point', label: 'Boiling point (expected 100°C)' },
                { value: 'boiling-altitude', label: 'Boiling point adjusted for altitude' },
              ])}
              {val('method') === 'boiling-altitude' &&
                text('altitudeM', 'Altitude (metres above sea level)', {
                  type: 'number',
                  hint: 'Boiling point drops ~1°C per 285 m.',
                })}
              {text('readingC', 'Reading (°C) *', { type: 'number' })}
              {calibrationPreview && val('readingC') !== '' && (
                <Verdict state={calibrationPreview.accurate ? 'pass' : 'fail'}
                  passText={`Accurate (expected ${calibrationPreview.expectedC}°C, ±1°C)`}
                  failText={`Inaccurate (expected ${calibrationPreview.expectedC}°C, ±1°C) — adjust or replace`} />
              )}
              {area('actionTaken', 'Action taken (required if inaccurate)')}
            </>
          )}

          {errors.length > 0 && (
            <div className={`${isNew ? 'fl-card rounded-2xl' : 'rounded-xl'} p-3 space-y-1`} role="alert"
              style={isNew ? { background: 'var(--fl-fail-bg)', border: '1px solid #fca5a5' } : { background: 'var(--bg-alt)' }}>
              {errors.map((e) => (
                <p key={e} className="flex items-center gap-1.5 text-sm" style={{ color: '#dc2626' }}>
                  <AlertTriangle size={14} className="shrink-0" /> <span className="min-w-0 break-words">{e}</span>
                </p>
              ))}
            </div>
          )}
          {savedMsg && (
            <p className="flex items-center gap-1.5 text-sm font-medium" role="status" style={{ color: isNew ? 'var(--fl-lime-deep)' : 'var(--navy)' }}>
              {isNew ? <FlPill tone="pass">Saved</FlPill> : <CheckCircle2 size={16} />} {savedMsg}
            </p>
          )}
          <button type="button" onClick={handleSave}
            className={`btn-primary w-full ${isNew ? 'min-h-[56px] rounded-full text-[16px] font-bold flex items-center justify-center gap-2' : 'min-h-[44px] rounded-xl text-sm font-semibold'}`}
            style={isNew ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: 'none' } : undefined}>
            {editing ? <>Save changes</> : videoReceiving ? <>{sending ? 'Confirm Sending' : 'Confirm Delivery'} <ArrowRight size={19} /></> : <>Save {CHOMP_KIND_LABELS[kind]} record</>}
          </button>
          {videoReceiving && (
            <div className="space-y-1.5 pt-1 text-center">
              {anythingWrong ? (
                <p className="flex items-center justify-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--fl-fail-text)' }}>
                  <Camera size={15} /> Photo required — add evidence above before confirming
                </p>
              ) : (
                <p className="flex items-center justify-center gap-1.5 text-[13px]" style={{ color: 'var(--fl-muted)' }}>
                  <Camera size={15} /> Photos optional unless there is a problem
                </p>
              )}
              <p className="flex items-center justify-center gap-1.5 text-[13px]" style={{ color: 'var(--fl-muted)' }}>
                <ShieldCheck size={15} /> Food safety record saved automatically
              </p>
              <p className="text-xs" style={{ color: 'var(--fl-muted)' }}>
                PIN sign-off (when PINs are on) and audit trail on save · Included in the Verification Pack
              </p>
            </div>
          )}
        </div>
      </Reveal>

      <div className="space-y-3">
        <h3 className="text-base font-bold" style={{ color: isNew ? 'var(--fl-ink)' : 'var(--text)' }}>
          {CHOMP_KIND_LABELS[kind]} history ({records.length})
        </h3>
        {records.length === 0 && (
          <div className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-8 text-center`}
            style={isNew ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)' } : undefined}>
            <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No records yet</p>
          </div>
        )}
        {records.map((r) => (
          <div key={r.id} className={`${isNew ? 'fl-card' : 'card'} rounded-2xl p-4 flex items-start justify-between gap-3`}
            style={isNew ? { background: 'var(--fl-surface)', border: '1px solid var(--fl-border)' } : undefined}>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>{summariseRecord(kind, r)}</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {r.date} · {r.recorder || 'Recorder'}{r.signed ? ' · PIN signed' : ''}
                {r.editedBy ? ` · Edited by ${r.editedBy}${r.editedAt ? ` · ${r.editedAt.slice(0, 10)}` : ''}` : ''}
              </p>
              {kind === 'receivingSending' && 'photoDataUrl' in r && r.photoDataUrl && (
                <img src={r.photoDataUrl} alt="Record evidence" className="mt-2 w-full max-w-xs h-auto rounded-xl" />
              )}
            </div>
            {!restricted && (
<button type="button" onClick={() => loadRecordForEdit(r, kind)} aria-label="Edit record"
              className="w-11 h-11 flex items-center justify-center rounded-xl active:scale-95 transition-all shrink-0" style={{ color: 'var(--text-muted)' }}>
              <Pencil size={17} />
            </button>
)}
            {!restricted && (
<button type="button" onClick={() => handleDelete(r.id)} aria-label="Delete record"
              className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 active:scale-95 transition-all shrink-0">
              <Trash2 size={18} />
            </button>
)}
          </div>
        ))}
      </div>


      {showOrderPicker && (
        <>
          <div className="sheet-overlay" onClick={() => setShowOrderPicker(false)} aria-hidden />
          <div className="sheet p-5" role="dialog" aria-modal="true" aria-label="Select delivered items">
            <div className="sheet-handle" />
            <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--text)' }}>Select delivered items</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>Tap an order — supplier and all its items fill in automatically. No typing needed.</p>
            <div className="space-y-3 max-h-[65vh] overflow-y-auto">
              {(pickerOrderIds ? orders.filter((o) => pickerOrderIds.includes(o.id)) : orders).map((o) => (
                <button key={o.id} type="button" onClick={() => { applyOrder(o); setShowOrderPicker(false); }}
                  className="w-full text-left rounded-2xl p-4 active:scale-[0.99]"
                  style={{ background: 'var(--bg-alt)', border: selectedOrderId === o.id ? '2px solid var(--fl-lime, #171717)' : '1px solid var(--border)' }}>
                  <span className="block font-bold" style={{ color: 'var(--text)' }}>{o.supplierName} · {o.items.length} items</span>
                  <span className="block text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Expected {o.expectedDate}{o.reference ? ` · ${o.reference}` : ''}</span>
                  <span className="block text-sm leading-relaxed" style={{ color: 'var(--text)' }}>
                    {o.items.map((i) => `${i.name} ×${i.quantity} ${i.unit}`).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setShowOrderPicker(false)} className="btn-outline w-full min-h-[48px] rounded-full mt-4 text-sm font-semibold">Enter manually instead</button>
          </div>
        </>
      )}
      {pending && (
        <div className="modal-overlay" style={{ background: 'rgba(0,0,0,0.5)' }} {...pinSheetProps} aria-label={`Sign off ${CHOMP_KIND_LABELS[kind]} record`}>
          <PinSignOff
            title={`Sign off ${CHOMP_KIND_LABELS[kind]} record`}
            onSigned={(so) => { commit(pending, so); setPending(null); }}
            onCancel={() => setPending(null)}
          />
        </div>
      )}
    </div>
  );
}

export default DailyRecords;
