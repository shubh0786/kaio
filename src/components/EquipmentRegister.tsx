import { useState } from 'react';
import { format } from 'date-fns';
import { Wrench } from 'lucide-react';
import {
  EQUIPMENT_KINDS, EQUIPMENT_STATUSES, createEquipmentItem, equipmentCounts,
  equipmentDueState, loadEquipment, logEquipmentService, saveEquipment,
  sortedEquipment, type EquipmentItem, type EquipmentKind, type EquipmentStatus,
} from '../lib/equipment';
import { formatNzDate, nzToIso } from '../lib/nzDate';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { toast } from '../lib/toast';
import { deleteListItemWithUndo } from '../lib/undoDelete';

const card = {
  background: 'var(--fl-surface)', border: '1px solid var(--fl-border)',
  borderRadius: 18, boxShadow: 'var(--fl-shadow)', color: 'var(--fl-ink)',
} as const;
const inputCls = 'glass-input w-full min-w-0 min-h-[48px] px-3.5 rounded-xl text-base sm:text-sm';
const labelCls = 'block text-sm font-semibold mb-1';

function pill(state: string): React.CSSProperties {
  const tone = state === 'overdue'
    ? { background: 'var(--fl-fail-bg)', color: 'var(--fl-fail-text)' }
    : state === 'due-soon'
      ? { background: 'var(--fl-warn-bg)', color: 'var(--fl-warn-text)' }
      : { background: 'var(--fl-pale)', color: 'var(--fl-lime-deep)' };
  return { ...tone, display: 'inline-flex', padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' };
}

/** Equipment & service register: items, due dates, service log. */
export default function EquipmentRegister({ recorder }: { recorder: string }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [items, setItems] = useState<EquipmentItem[]>(loadEquipment);
  const [form, setForm] = useState({ name: '', kind: 'Fridge' as EquipmentKind, location: '', status: 'In use' as EquipmentStatus, dueNz: '', notes: '' });
  const [error, setError] = useState('');
  const [serviceFor, setServiceFor] = useState<string | null>(null);
  const [service, setService] = useState({ dateNz: '', by: recorder, notes: '', nextDueNz: '' });

  const counts = equipmentCounts(items, today);
  const sorted = sortedEquipment(items, today);
  const signOff = () => pinSessionSignOff() ?? unsignedSignOff(recorder);
  const persist = (next: EquipmentItem[]) => {
    setItems(next);
    if (!saveEquipment(next)) toast.error('Could not save on this device (storage may be full).');
  };

  const add = () => {
    const due = form.dueNz.trim() ? nzToIso(form.dueNz) : '';
    if (form.dueNz.trim() && !due) {
      setError('Service due date must be a real date in dd/mm/yyyy format, e.g. 05/01/2027.');
      return;
    }
    try {
      const item = createEquipmentItem({
        id: crypto.randomUUID(), name: form.name, kind: form.kind,
        location: form.location, status: form.status,
        serviceDueDate: due ?? '', notes: form.notes,
      });
      persist([item, ...items]);
      appendAudit(signOff(), 'equipment', item.id, 'create',
        `Equipment registered: ${item.name} (${item.kind})${item.location ? ` at ${item.location}` : ''}${item.serviceDueDate ? `, service due ${formatNzDate(item.serviceDueDate)}` : ''}`);
      setForm({ name: '', kind: 'Fridge', location: '', status: 'In use', dueNz: '', notes: '' });
      setError('');
      toast.success(`${item.name} added to the register`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that equipment.');
    }
  };

  const logService = (item: EquipmentItem) => {
    const date = service.dateNz.trim() ? nzToIso(service.dateNz) : today;
    const nextDue = service.nextDueNz.trim() ? nzToIso(service.nextDueNz) : '';
    if (!date || (service.nextDueNz.trim() && !nextDue)) {
      setError('Service dates must be real dates in dd/mm/yyyy format, e.g. 05/01/2027.');
      return;
    }
    try {
      persist(logEquipmentService(items, item.id, {
        entryId: crypto.randomUUID(), date, by: service.by || recorder,
        notes: service.notes, nextDueDate: nextDue ?? '',
      }));
      appendAudit(signOff(), 'equipment', item.id, 'complete',
        `Service logged: ${item.name} on ${formatNzDate(date)} by ${service.by || recorder}${nextDue ? `, next due ${formatNzDate(nextDue)}` : ''}${service.notes.trim() ? ` — ${service.notes.trim()}` : ''}`);
      setServiceFor(null);
      setService({ dateNz: '', by: recorder, notes: '', nextDueNz: '' });
      setError('');
      toast.success(`Service logged for ${item.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not log that service.');
    }
  };

  const remove = (item: EquipmentItem) => {
    const so = signOff();
    deleteListItemWithUndo({
      label: `Equipment (${item.name})`,
      id: item.id,
      getItems: loadEquipment,
      persist,
      onDelete: (removed) => appendAudit(so, 'equipment', removed.id, 'delete', `Equipment removed from register: ${removed.name}`),
      onUndo: (removed) => appendAudit(so, 'equipment', removed.id, 'create', `Equipment restored (undo delete): ${removed.name}`),
    });
  };

  return (
    <div className="space-y-4">
      <section aria-label="Add equipment" className="fl-card p-4 md:p-5 space-y-3" style={card}>
        <h3 className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
          <Wrench size={20} style={{ color: 'var(--fl-lime-deep)' }} /> Equipment &amp; service register
        </h3>
        <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>
          {counts.total === 0
            ? 'Register fridges, freezers, ovens and thermometers with their service or calibration due dates.'
            : `${counts.total} item${counts.total === 1 ? '' : 's'} · ${counts.overdue} service overdue · ${counts.dueSoon} due within 30 days${counts.outOfService ? ` · ${counts.outOfService} out of service` : ''}`}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-name">Name</label>
            <input id="equip-name" className={inputCls} value={form.name} placeholder="e.g. Walk-in chiller"
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-kind">Type</label>
            <select id="equip-kind" className={inputCls} value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as EquipmentKind })}>
              {EQUIPMENT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-location">Location</label>
            <input id="equip-location" className={inputCls} value={form.location} placeholder="e.g. Kitchen"
              onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </div>
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-status">Status</label>
            <select id="equip-status" className={inputCls} value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as EquipmentStatus })}>
              {EQUIPMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-due">Service / calibration due (dd/mm/yyyy)</label>
            <input id="equip-due" className={inputCls} value={form.dueNz} inputMode="numeric" placeholder="05/01/2027"
              onChange={(e) => setForm({ ...form, dueNz: e.target.value })} />
          </div>
          <div className="min-w-0">
            <label className={labelCls} htmlFor="equip-notes">Notes (optional)</label>
            <input id="equip-notes" className={inputCls} value={form.notes} placeholder="e.g. Probe thermometer, blue"
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--fl-fail-text)' }}>{error}</p>}
        <button type="button" onClick={add}
          className="w-full sm:w-auto min-h-[48px] px-6 rounded-full text-sm font-bold"
          style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
          Add equipment
        </button>
      </section>

      <section aria-label="Registered equipment" className="space-y-3">
        {sorted.length === 0 && (
          <div className="fl-card p-5 text-sm" style={{ ...card, color: 'var(--fl-muted)' }}>
            No equipment registered yet.
          </div>
        )}
        {sorted.map((item) => {
          const state = equipmentDueState(item, today);
          const last = item.serviceLog[0];
          return (
            <article key={item.id} className="fl-card p-4 space-y-3" style={card}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[12rem]">
                  <p className="font-bold leading-snug break-words">{item.name}</p>
                  <p className="text-sm mt-0.5 break-words" style={{ color: 'var(--fl-muted)' }}>
                    {item.kind}{item.location ? ` · ${item.location}` : ''} · {item.status}
                    {item.serviceDueDate ? ` · service due ${formatNzDate(item.serviceDueDate)}` : ' · no service date set'}
                  </p>
                  {item.notes && <p className="text-sm mt-0.5 break-words" style={{ color: 'var(--fl-muted)' }}>{item.notes}</p>}
                  {last && (
                    <p className="text-xs mt-1 break-words" style={{ color: 'var(--fl-muted)' }}>
                      Last service {formatNzDate(last.date)}{last.by ? ` by ${last.by}` : ''}{last.notes ? ` — ${last.notes}` : ''}
                    </p>
                  )}
                </div>
                <span style={pill(state)}>
                  {state === 'overdue' ? 'Service overdue' : state === 'due-soon' ? 'Due soon' : state === 'ok' ? 'In date' : 'No date'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button"
                  onClick={() => { setServiceFor(serviceFor === item.id ? null : item.id); setError(''); }}
                  aria-expanded={serviceFor === item.id}
                  className="min-h-[48px] px-5 rounded-full text-sm font-bold"
                  style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
                  Log service done
                </button>
                <button type="button" onClick={() => remove(item)}
                  className="min-h-[48px] px-5 rounded-full text-sm font-semibold"
                  style={{ border: '1px solid var(--fl-border)', color: 'var(--fl-fail-text)', background: 'var(--fl-surface)' }}>
                  Remove
                </button>
              </div>
              {serviceFor === item.id && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={`svc-date-${item.id}`}>Service date (dd/mm/yyyy)</label>
                    <input id={`svc-date-${item.id}`} className={inputCls} value={service.dateNz} inputMode="numeric"
                      placeholder="Today if blank" onChange={(e) => setService({ ...service, dateNz: e.target.value })} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={`svc-by-${item.id}`}>Done by</label>
                    <input id={`svc-by-${item.id}`} className={inputCls} value={service.by}
                      onChange={(e) => setService({ ...service, by: e.target.value })} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={`svc-notes-${item.id}`}>Notes</label>
                    <input id={`svc-notes-${item.id}`} className={inputCls} value={service.notes}
                      placeholder="e.g. Calibrated against ice water"
                      onChange={(e) => setService({ ...service, notes: e.target.value })} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={`svc-next-${item.id}`}>Next due (dd/mm/yyyy)</label>
                    <input id={`svc-next-${item.id}`} className={inputCls} value={service.nextDueNz} inputMode="numeric"
                      placeholder="05/07/2027" onChange={(e) => setService({ ...service, nextDueNz: e.target.value })} />
                  </div>
                  <button type="button" onClick={() => logService(item)}
                    className="min-h-[48px] px-6 rounded-full text-sm font-bold sm:col-span-2 sm:justify-self-start"
                    style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
                    Save service record
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
