import { useCallback, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  AlertTriangle, Camera, CheckCircle2, ClipboardList, Plus, Trash2, X,
} from 'lucide-react';
import { load, save } from '../lib/storage';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { pinsEnabled, pinSessionSignOff, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import PinSignOff from './PinSignOff';
import { useSheetA11y } from './useSheetA11y';
import { completeSupplierOrder, openSupplierOrders, receivingItemsFromOrder } from '../lib/supplierOrders';
import { Reveal } from './motion';
import {
  CHOMP_KEYS, CHOMP_KIND_LABELS, DIARY_TOPICS, RECEIVING_CATEGORIES, RECEIVING_CORRECTIVE_ACTIONS,
  RECEIVING_UNITS, addChompRecord, assessCalibration, assessCooling,
  assessHotHolding, assessMeatPoultry, assessReceivingItem, assessReheating,
  listChompRecords, newRecordId, receivingIssues, receivingTempChips, summariseRecord, validateRecord,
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
  return (
    <label className="block min-w-0">
      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</span>
      {children}
      {hint && <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
    </label>
  );
}

const inputCls = 'glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 rounded-xl text-base sm:text-sm';
const inputStyle = { color: 'var(--text)' } as const;

function YesNo({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean) => void }) {
  return (
    <div>
      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</span>
      <div className="flex gap-2" role="group" aria-label={label}>
        {([true, false] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className="flex-1 min-h-[44px] rounded-xl text-sm font-semibold transition-all active:scale-95"
            style={value === v
              ? { background: v ? '#b45309' : 'var(--navy)', color: 'var(--btn-primary-text)' }
              : { background: 'var(--bg-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}
          >
            {v ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
    </div>
  );
}

function Verdict({ state, passText, failText }: { state: 'pass' | 'fail' | 'na'; passText: string; failText: string }) {
  if (state === 'na') return null;
  const pass = state === 'pass';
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
  const [problems, setProblems] = useState<boolean | null>(null);
  const [pestSigns, setPestSigns] = useState<boolean | null>(null);
  const [photo, setPhoto] = useState('');
  const photoRef = useRef<HTMLInputElement>(null);

  const [orders, setOrders] = useState(() => openSupplierOrders());
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const suppliers = useMemo<StoredSupplier[]>(() => {
    const stored = load<StoredSupplier[]>(STORAGE_KEYS.suppliers, []);
    return Array.isArray(stored) ? stored.filter((s) => s?.id && s?.name) : [];
  }, []);

  const switchKind = (next: ChompKind) => {
    kindRef.current = next;
    setKind(next);
    setRecords(listChompRecords(next));
    setF({ date: today() });
    setItems([emptyItem()]);
    setProblems(null);
    setPestSigns(null);
    setPhoto('');
    setSelectedOrderId('');
    setOrders(openSupplierOrders());
    setErrors([]);
    setSavedMsg('');
  };

  const base = useCallback(() => ({
    id: newRecordId(),
    date: val('date') || today(),
    recorder,
    signed: false,
    createdAt: new Date().toISOString(),
  }), [f, recorder]); // eslint-disable-line react-hooks/exhaustive-deps -- val reads f

  const buildRecord = (): ChompRecord => {
    switch (kind) {
      case 'receivingSending': {
        const order = orders.find((o) => o.id === selectedOrderId);
        const picked = suppliers.find((s) => s.id === (order?.supplierId || val('supplierId')));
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
    const { errors: errs, saved } = addChompRecord(kind, record, signOff);
    if (errs.length) { setErrors(errs); return; }
    if (!saved) { setErrors(['Could not save on this device — see the storage warning above.']); return; }
    if (kind === 'receivingSending' && 'orderId' in record && record.orderId) {
      completeSupplierOrder(record.orderId, record.id, record.items, signOff);
      setOrders(openSupplierOrders());
      setSelectedOrderId('');
    }
    setRecords(listChompRecords(kind));
    setErrors([]);
    setSavedMsg(`${CHOMP_KIND_LABELS[kind]} record saved${signOff.signed ? ` (signed by ${signOff.staffName})` : ''}.`);
    setF({ date: today() });
    setItems([emptyItem()]);
    setProblems(null);
    setPestSigns(null);
    setPhoto('');
  };

  const handleSave = () => {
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
  const deliveryIssues = kind === 'receivingSending' ? receivingIssues(items) : [];
  const anythingWrong = problems === true || deliveryIssues.length > 0;
  const updateItem = (id: string, patch: Partial<ReceivingItem>) => {
    const next = items.map((it) => it.id === id ? { ...it, ...patch } : it);
    setItems(next);
    if (receivingIssues(next).length) setProblems(true);
  };
  const calibrationPreview = kind === 'calibration'
    ? assessCalibration((val('method') || 'ice-point') as CalibrationMethod, num(val('readingC')), num(val('altitudeM')))
    : null;

  return (
    <div className="space-y-4 content-area px-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] min-w-0">
      <Reveal>
        <div className="card rounded-2xl p-4" style={{ background: 'linear-gradient(135deg, var(--navy), var(--navy-bright))' }}>
          <h2 className="flex items-center gap-2 text-lg font-bold" style={{ color: 'var(--btn-primary-text)' }}>
            <ClipboardList size={20} /> Kaio Records
          </h2>
          <p className="text-sm mt-1" style={{ color: 'var(--btn-primary-text)', opacity: 0.85 }}>
            Receiving &amp; sending, recalls, hot holding, reheating, cooling and more.
          </p>
        </div>
      </Reveal>

      <div className="flex gap-2 scroll-row-x pb-1 -mx-4 px-4" role="tablist" aria-label="Record type">
        {KINDS.map((k) => (
          <button
            key={k} type="button" role="tab" aria-selected={kind === k}
            onClick={() => switchKind(k)}
            className="shrink-0 whitespace-nowrap min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-all active:scale-95"
            style={kind === k
              ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
              : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}
          >
            {CHOMP_KIND_LABELS[k]}
          </button>
        ))}
      </div>

      <Reveal key={kind}>
        <div className="card rounded-2xl p-4 space-y-4">
          <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
            New {CHOMP_KIND_LABELS[kind]} Record
          </h3>
          {text('date', 'Date', { type: 'date' })}

          {kind === 'receivingSending' && (
            <>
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
                    onChange={(e) => {
                      const id = e.target.value; setSelectedOrderId(id);
                      const order = orders.find((o) => o.id === id);
                      if (order) { setItems(receivingItemsFromOrder(order)); set('supplierId', order.supplierId); setProblems(null); }
                      else setItems([emptyItem()]);
                    }}>
                    <option value="">No expected order — enter manually</option>
                    {orders.map((o) => <option key={o.id} value={o.id}>{o.supplierName} · expected {o.expectedDate}{o.reference ? ` · ${o.reference}` : ''} · {o.items.length} items</option>)}
                  </select>
                </Field>
              )}
              {suppliers.length > 0 ? (
                <>
                  {select('supplierId', 'Supplier *', [
                    { value: '', label: 'Select supplier…' },
                    ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                    { value: '__other', label: 'Other / not listed…' },
                  ])}
                  {val('supplierId') === '__other' &&
                    text('supplierName', 'Supplier name *', { placeholder: 'e.g. Bidfood, Gilmours' })}
                </>
              ) : text('supplierName', 'Supplier *', { placeholder: 'e.g. Bidfood, Gilmours', hint: 'Add suppliers in Suppliers & Deliveries to get a dropdown next time.' })}
              <div className="space-y-3">
                <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Items</span>
                {items.map((item, i) => {
                  const verdict = assessReceivingItem(item);
                  const cat = RECEIVING_CATEGORIES.find((c) => c.value === item.storageClass);
                  return (
                  <div key={item.id} className="rounded-xl p-3 space-y-3" style={{ background: 'var(--bg-alt)', border: verdict === 'fail' ? '2px solid #dc2626' : undefined }}>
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
                      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Category</span>
                      <div className="flex flex-wrap gap-2" role="group" aria-label={`Item ${i + 1} category`}>
                        {RECEIVING_CATEGORIES.map((c) => (
                          <button key={c.value} type="button" aria-pressed={item.storageClass === c.value}
                            onClick={() => updateItem(item.id, { storageClass: c.value, tempC: c.value === 'dry' ? null : item.tempC, frozenFirm: c.value === 'frozen' ? item.frozenFirm ?? null : null })}
                            className="min-h-[44px] px-3 rounded-xl text-sm font-semibold active:scale-95"
                            style={item.storageClass === c.value
                              ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                              : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                            {c.label} <span style={{ opacity: 0.75 }}>{c.limit}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input value={item.batch ?? ''} placeholder="Batch / lot" aria-label={`Item ${i + 1} batch`}
                        onChange={(e) => updateItem(item.id, { batch: e.target.value })}
                        className={`${inputCls} col-span-2`} style={inputStyle} />
                      <input value={item.quantity} placeholder={item.expectedQuantity ? "Received *" : "Qty *"} inputMode="decimal" aria-label={`Item ${i + 1} quantity`}
                        onChange={(e) => updateItem(item.id, { quantity: e.target.value })}
                        className={inputCls} style={inputStyle} />
                      <select value={item.unit ?? 'packs'} aria-label={`Item ${i + 1} unit`}
                        onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                        className={inputCls} style={inputStyle}>
                        {RECEIVING_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                    {item.expectedQuantity && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Expected {item.expectedQuantity} {item.unit} — quantity above is received. Check this item:</p>
                        <div className="flex flex-wrap gap-2" role="group" aria-label={`Item ${i + 1} condition`}>
                          {(['ok','short','damaged','missing'] as const).map((c) => (
                            <button key={c} type="button" aria-pressed={(item.condition ?? 'ok') === c}
                              onClick={() => updateItem(item.id, { condition: c, quantity: c === 'missing' ? '0' : item.quantity === '0' ? item.expectedQuantity ?? '' : item.quantity, tempC: c === 'missing' ? null : item.tempC })}
                              className="min-h-[44px] px-3 rounded-xl text-sm font-semibold capitalize active:scale-95"
                              style={(item.condition ?? 'ok') === c
                                ? { background: c === 'ok' ? '#22c55e' : '#b45309', color: '#fff' }
                                : { background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                              {c === 'ok' ? 'OK / full' : c}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {item.storageClass === 'frozen' && item.condition !== 'missing' && (
                      <YesNo label="Frozen firm / solid?" value={item.frozenFirm ?? null}
                        onChange={(v) => updateItem(item.id, { frozenFirm: v })} />
                    )}
                    {item.condition !== 'missing' && item.storageClass !== 'dry' && item.storageClass !== 'ambient' && (
                      <div>
                        <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>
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
                                className="min-h-[44px] min-w-[52px] px-2 rounded-xl text-sm font-bold active:scale-95"
                                style={selected
                                  ? { background: ok ? '#22c55e' : '#ef4444', color: '#fff' }
                                  : { background: 'var(--bg-card)', color: ok ? 'var(--navy)' : '#dc2626', border: `1px solid ${ok ? 'var(--border)' : '#fca5a5'}` }}>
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
                  );
                })}
                <button type="button" onClick={() => setItems([...items, emptyItem()])}
                  className="btn-outline w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
                  <Plus size={16} /> Add item
                </button>
              </div>
              {deliveryIssues.length > 0 && (
                <div className="rounded-xl p-3" role="alert" style={{ background: 'rgba(220,38,38,0.08)', border: '1px solid #fca5a5' }}>
                  <p className="text-sm font-bold flex items-center gap-1.5" style={{ color: '#dc2626' }}>
                    <AlertTriangle size={16} /> Out of limit — {deliveryIssues.join('; ')}
                  </p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                    Anything wrong is set to Yes. Choose what you did and add a photo before saving.
                  </p>
                </div>
              )}
              <YesNo label="Anything wrong? (damaged, packaging, use-by, smell, short delivery…)" value={anythingWrong ? true : problems} onChange={setProblems} />
              {anythingWrong && (
                <>
                  {area('problemDetail', 'What was wrong?', deliveryIssues.join('; ') || 'What was wrong?')}
                  <div>
                    <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Corrective action * — tap one</span>
                    <div className="flex flex-wrap gap-2">
                      {RECEIVING_CORRECTIVE_ACTIONS.map((a) => (
                        <button key={a} type="button" aria-pressed={val('correctiveAction') === a}
                          onClick={() => set('correctiveAction', a)}
                          className="min-h-[44px] px-3 rounded-xl text-sm font-semibold active:scale-95"
                          style={val('correctiveAction') === a
                            ? { background: '#b45309', color: '#fff' }
                            : { background: 'var(--bg-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                  {area('correctiveAction', 'Corrective action detail *', 'e.g. Returned to supplier, discarded, rapid-chilled…')}
                </>
              )}
              <div>
                <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>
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
                    className="btn-outline w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
                    <Camera size={16} /> Take / choose photo
                  </button>
                )}
                <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden
                  onChange={handlePhoto} aria-label="Upload photo" />
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Saving asks for PIN sign-off (when PINs are on), writes the audit trail, and this delivery is included in the Verification Pack.
              </p>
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
            <div className="rounded-xl p-3 space-y-1" role="alert" style={{ background: 'var(--bg-alt)' }}>
              {errors.map((e) => (
                <p key={e} className="flex items-center gap-1.5 text-sm" style={{ color: '#dc2626' }}>
                  <AlertTriangle size={14} className="shrink-0" /> <span className="min-w-0 break-words">{e}</span>
                </p>
              ))}
            </div>
          )}
          {savedMsg && (
            <p className="flex items-center gap-1.5 text-sm font-medium" role="status" style={{ color: 'var(--navy)' }}>
              <CheckCircle2 size={16} /> {savedMsg}
            </p>
          )}
          <button type="button" onClick={handleSave}
            className="btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold">
            Save {CHOMP_KIND_LABELS[kind]} record
          </button>
        </div>
      </Reveal>

      <div className="space-y-3">
        <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
          {CHOMP_KIND_LABELS[kind]} history ({records.length})
        </h3>
        {records.length === 0 && (
          <div className="card rounded-2xl p-8 text-center">
            <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No records yet</p>
          </div>
        )}
        {records.map((r) => (
          <div key={r.id} className="card rounded-2xl p-4 flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>{summariseRecord(kind, r)}</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {r.date} · {r.recorder || 'Recorder'}{r.signed ? ' · PIN signed' : ''}
              </p>
              {kind === 'receivingSending' && 'photoDataUrl' in r && r.photoDataUrl && (
                <img src={r.photoDataUrl} alt="Record evidence" className="mt-2 w-full max-w-xs h-auto rounded-xl" />
              )}
            </div>
            <button type="button" onClick={() => handleDelete(r.id)} aria-label="Delete record"
              className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 active:scale-95 transition-all shrink-0">
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>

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
