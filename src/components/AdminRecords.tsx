import { useMemo, useState } from 'react';
import {
  AlertTriangle, Building2, CalendarOff, CheckCircle2, ClipboardList,
  FolderOpen, Plus, Trash2, Truck, Users, Wrench,
} from 'lucide-react';
import { load } from '../lib/storage';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { toast } from '../lib/toast';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { useNewDesign } from './ItemIcon';
import EquipmentRegister from './EquipmentRegister';
import {
  DOCUMENT_FOLDERS, PHOTO_REQUIREMENT_LABELS, PHOTO_REQUIREMENTS,
  TASK_CATEGORIES, TASK_SEGMENTS, WEEKDAY_LABELS,
  activeReceivers, documentAlerts, documentsByFolder, emptySupplierExtras,
  expandWeeklyClosed, loadDocuments, loadReceivers, loadSupplierExtras,
  loadTaskTemplates, loadTeamAccess, loadTrainingAssignments,
  loadTrainingReviews, loadWeeklyClosedRules, pendingAssignmentsFor,
  reassignTraining, reviewFor, saveDocuments, saveReceivers,
  safeDocumentHref, saveSupplierExtras, saveTaskTemplates, saveTeamAccess,
  saveTrainingAssignments, saveTrainingReviews, saveWeeklyClosedRules,
  supplierProfileCompleteness, tasksByCategory, teamAccessFor,
  upsertSupplierExtras, upsertTeamAccess, verifyTraining,
  type AdminDocument, type AdminTaskTemplate, type DocumentFolder,
  type PhotoRequirement, type Receiver, type SupplierExtras,
  type TaskCategory, type TaskSegment, type TeamAccess,
  type WeeklyClosedRule,
} from '../lib/chompAdmin';

/**
 * Admin records: only the pieces Kaio was missing.
 * Self-contained — coordinator mounts it (e.g. under Settings) and passes the
 * signed-in recorder name. Existing supplier/staff/training records are read
 * from their current stores; everything new lives under kaio-chomp-* keys
 * (see lib/chompAdmin.ts). One-off closed days stay in Phase3Cards
 * ClosedDaysCard; certificate expiry stays in expiry.ts.
 */

interface ExistingSupplier { id: string; name: string; [key: string]: unknown }
interface ExistingStaff { id: string; name: string; position?: string }
interface ExistingTraining { id: string; staffId: string; staffName: string; topic: string; date: string; competent?: boolean }

type Section = 'suppliers' | 'documents' | 'closed' | 'team' | 'tasks' | 'equipment';

const today = () => new Date().toISOString().slice(0, 10);
const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now()}-${Math.random()}`);

function Field({ label, value, onChange, type = 'text', placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</span>
      <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        className="glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 rounded-xl text-base sm:text-sm" style={{ color: 'var(--text)' }} />
    </label>
  );
}

function Area({ label, value, onChange, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</span>
      <textarea value={value} placeholder={placeholder} rows={3} onChange={(e) => onChange(e.target.value)}
        className="glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 py-3 rounded-xl resize-y text-base sm:text-sm" style={{ color: 'var(--text)' }} />
    </label>
  );
}

function Select<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}
        className="glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 rounded-xl text-base sm:text-sm" style={{ color: 'var(--text)' }}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`min-h-[44px] max-w-full px-3 rounded-full text-sm font-medium break-words ${active ? 'btn-primary' : 'btn-outline'}`}>
      {children}
    </button>
  );
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="min-h-[44px] px-2.5 sm:px-3 rounded-xl text-red-500 flex items-center gap-1 text-sm font-medium shrink-0">
      <Trash2 size={14} /> Delete
    </button>
  );
}

/** Undoable admin-list delete with audit (delete + restore entries). */
function deleteAdminItem<T extends { id: string }>(recorder: string, opts: {
  what: string;
  id: string;
  getItems: () => T[];
  persist: (next: T[]) => void;
}) {
  const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
  deleteListItemWithUndo({
    label: opts.what,
    id: opts.id,
    getItems: opts.getItems,
    persist: opts.persist,
    onDelete: (removed) => appendAudit(signOff, 'chomp-admin', removed.id, 'delete', `${opts.what} deleted`),
    onUndo: (removed) => appendAudit(signOff, 'chomp-admin', removed.id, 'create', `${opts.what} restored (undo delete)`),
  });
}

export default function AdminRecords({ recorder = 'Manager' }: { recorder?: string }) {
  const isNew = useNewDesign();
  const [section, setSection] = useState<Section>(() => {
    // Today cards deep-link here via a one-shot session flag.
    try {
      if (sessionStorage.getItem('kaio-open-admin-section') === 'equipment') {
        return 'equipment';
      }
    } catch { /* session storage unavailable */ }
    return 'suppliers';
  });

  const suppliers = useMemo(() => load<ExistingSupplier[]>(STORAGE_KEYS.suppliers, []), []);
  const staff = useMemo(() => load<ExistingStaff[]>(STORAGE_KEYS.staffList, []), []);
  const training = useMemo(() => load<ExistingTraining[]>(STORAGE_KEYS.trainingRecords, []), []);

  const [extras, setExtras] = useState<SupplierExtras[]>(loadSupplierExtras);
  const [receivers, setReceivers] = useState<Receiver[]>(loadReceivers);
  const [documents, setDocuments] = useState<AdminDocument[]>(loadDocuments);
  const [weeklyRules, setWeeklyRules] = useState<WeeklyClosedRule[]>(loadWeeklyClosedRules);
  const [teamAccess, setTeamAccess] = useState<TeamAccess[]>(loadTeamAccess);
  const [reviews, setReviews] = useState(loadTrainingReviews);
  const [assignments, setAssignments] = useState(loadTrainingAssignments);
  const [templates, setTemplates] = useState<AdminTaskTemplate[]>(loadTaskTemplates);

  const sections: { key: Section; label: string; icon: React.ReactNode }[] = [
    { key: 'suppliers', label: 'Suppliers', icon: <Truck size={15} /> },
    { key: 'documents', label: 'Documents', icon: <FolderOpen size={15} /> },
    { key: 'closed', label: 'Closed days', icon: <CalendarOff size={15} /> },
    { key: 'team', label: 'Team', icon: <Users size={15} /> },
    { key: 'tasks', label: 'Tasks', icon: <ClipboardList size={15} /> },
    { key: 'equipment', label: 'Equipment', icon: <Wrench size={15} /> },
  ];

  return (
    <div className="space-y-4 content-area px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] min-h-dvh min-w-0" style={{ background: isNew ? 'var(--fl-paper)' : 'var(--bg-alt)' }}>
      <div className="section-header flex items-center gap-2">
        <Building2 className="w-5 h-5" style={{ color: 'var(--navy)' }} />
        Admin
      </div>

      <div className="flex gap-2 flex-wrap" role="tablist" aria-label="Admin sections">
        {sections.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={section === s.key}
            onClick={() => { try { sessionStorage.removeItem('kaio-open-admin-section'); } catch { /* ignore */ } setSection(s.key); }}
            className={`min-h-[44px] max-w-full px-3 ${isNew ? 'rounded-full' : 'rounded-xl'} font-medium text-sm flex items-center gap-1.5 ${section === s.key ? 'btn-primary' : 'btn-outline'}`}>
            {s.icon} {s.label}
          </button>
        ))}
      </div>

      {section === 'suppliers' && (
        <SuppliersSection
          recorder={recorder}
          suppliers={suppliers} extras={extras} receivers={receivers}
          onExtras={(next) => { setExtras(next); saveSupplierExtras(next); }}
          onReceivers={(next) => { setReceivers(next); saveReceivers(next); }}
        />
      )}
      {section === 'documents' && (
        <DocumentsSection recorder={recorder} documents={documents}
          onChange={(next) => { setDocuments(next); saveDocuments(next); }} />
      )}
      {section === 'closed' && (
        <ClosedSection recorder={recorder} rules={weeklyRules}
          onChange={(next) => { setWeeklyRules(next); saveWeeklyClosedRules(next); }} />
      )}
      {section === 'team' && (
        <TeamSection
          staff={staff} training={training} recorder={recorder}
          teamAccess={teamAccess} reviews={reviews} assignments={assignments}
          onTeamAccess={(next) => { setTeamAccess(next); saveTeamAccess(next); }}
          onReviews={(next) => { setReviews(next); saveTrainingReviews(next); }}
          onAssignments={(next) => { setAssignments(next); saveTrainingAssignments(next); }}
        />
      )}
      {section === 'equipment' && <EquipmentRegister recorder={recorder} />}
      {section === 'tasks' && (
        <TasksSection recorder={recorder} templates={templates}
          onChange={(next) => { setTemplates(next); saveTaskTemplates(next); }} />
      )}
    </div>
  );
}

/* ---------------- Suppliers extras + receivers ---------------- */

function SuppliersSection({ recorder, suppliers, extras, receivers, onExtras, onReceivers }: {
  recorder: string;
  suppliers: ExistingSupplier[]; extras: SupplierExtras[]; receivers: Receiver[];
  onExtras: (next: SupplierExtras[]) => void; onReceivers: (next: Receiver[]) => void;
}) {
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const selected = suppliers.find((s) => s.id === supplierId);
  const current = extras.find((e) => e.supplierId === supplierId) ?? emptySupplierExtras(supplierId);
  const [form, setForm] = useState<SupplierExtras | null>(null);
  const draft = form && form.supplierId === supplierId ? form : current;
  const completeness = selected ? supplierProfileCompleteness(selected, draft) : null;

  const [receiverForm, setReceiverForm] = useState({ name: '', role: '', phone: '', notes: '' });

  return (
    <div className="space-y-4">
      <div className="card rounded-2xl p-4 space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Supplier profile — extra details</h3>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Name, contact, email, phone, products, MPI registration and approval live in Suppliers &amp; Deliveries.
          Address, website and delivery details complete the 12-field profile here.
        </p>
        {suppliers.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Add a supplier in Suppliers &amp; Deliveries first, then fill in its extra details here.</p>
        ) : (
          <>
            <Select label="Supplier" value={supplierId}
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(id) => { setSupplierId(id); setForm(null); }} />
            {completeness && (
              <p className="text-xs font-medium break-words" style={{ color: 'var(--navy)' }}>
                Profile {completeness.filled}/{completeness.total} fields
                {completeness.missing.length > 0 && ` — missing: ${completeness.missing.join(', ')}`}
              </p>
            )}
            <Area label="Address" value={draft.address} placeholder="Street, suburb, city, postcode"
              onChange={(v) => setForm({ ...draft, address: v })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Website" value={draft.website} placeholder="https://…" onChange={(v) => setForm({ ...draft, website: v })} />
              <Field label="Account number" value={draft.accountNumber} onChange={(v) => setForm({ ...draft, accountNumber: v })} />
              <Field label="Delivery days" value={draft.deliveryDays} placeholder="e.g. Mon, Wed, Fri" onChange={(v) => setForm({ ...draft, deliveryDays: v })} />
              <Field label="Order cut-off" value={draft.orderCutoff} placeholder="e.g. 2pm day before" onChange={(v) => setForm({ ...draft, orderCutoff: v })} />
            </div>
            <button type="button" className="btn-primary min-h-[44px] px-4 rounded-xl text-sm font-medium"
              onClick={() => { onExtras(upsertSupplierExtras(extras, draft)); setForm(null); toast.success('Supplier details saved'); }}>
              Save supplier details
            </button>
          </>
        )}
      </div>

      <div className="card rounded-2xl p-4 space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>
          Receivers ({activeReceivers(receivers).length} active)
        </h3>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          People authorised to receive and check deliveries. Inactive receivers stay on record for past deliveries.
        </p>
        {receivers.map((r) => (
          <div key={r.id} className="flex flex-col gap-1 min-[520px]:flex-row min-[520px]:items-center min-[520px]:justify-between min-[520px]:gap-2 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="min-w-0">
              <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                {r.name}{r.role ? ` · ${r.role}` : ''}{r.active ? '' : ' (inactive)'}
              </p>
              {(r.phone || r.notes) && <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{[r.phone, r.notes].filter(Boolean).join(' · ')}</p>}
            </div>
            <div className="flex items-center shrink-0 flex-wrap">
              <button type="button" className="btn-outline min-h-[44px] px-3 rounded-xl text-sm"
                onClick={() => onReceivers(receivers.map((x) => x.id === r.id ? { ...x, active: !x.active } : x))}>
                {r.active ? 'Deactivate' : 'Activate'}
              </button>
              <DeleteButton label={`Delete receiver ${r.name}`}
                onClick={() => deleteAdminItem(recorder, {
                  what: `Receiver ${r.name}`, id: r.id, getItems: loadReceivers, persist: onReceivers,
                })} />
            </div>
          </div>
        ))}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Receiver name *" value={receiverForm.name} onChange={(v) => setReceiverForm({ ...receiverForm, name: v })} />
          <Field label="Role" value={receiverForm.role} placeholder="e.g. Chef, Duty manager" onChange={(v) => setReceiverForm({ ...receiverForm, role: v })} />
          <Field label="Phone" type="tel" value={receiverForm.phone} onChange={(v) => setReceiverForm({ ...receiverForm, phone: v })} />
          <Field label="Notes" value={receiverForm.notes} onChange={(v) => setReceiverForm({ ...receiverForm, notes: v })} />
        </div>
        <button type="button" disabled={!receiverForm.name.trim()}
          className="btn-primary min-h-[44px] px-4 rounded-xl text-sm font-medium flex items-center gap-1.5 disabled:opacity-40"
          onClick={() => {
            onReceivers([...receivers, { id: uid(), ...receiverForm, name: receiverForm.name.trim(), active: true }]);
            setReceiverForm({ name: '', role: '', phone: '', notes: '' });
          }}>
          <Plus size={15} /> Add receiver
        </button>
      </div>
    </div>
  );
}

/* ---------------- Documents ---------------- */

function DocumentsSection({ recorder, documents, onChange }: {
  recorder: string;
  documents: AdminDocument[]; onChange: (next: AdminDocument[]) => void;
}) {
  const [folder, setFolder] = useState<DocumentFolder | 'All'>('All');
  const [form, setForm] = useState({ folder: 'Licences' as DocumentFolder, title: '', expiryDate: '', owner: '', notes: '', link: '' });
  const alerts = useMemo(() => documentAlerts(documents, today()), [documents]);
  const grouped = useMemo(() => documentsByFolder(documents), [documents]);
  const visibleFolders = folder === 'All' ? DOCUMENT_FOLDERS : [folder];

  return (
    <div className="space-y-4">
      {alerts.length > 0 && (
        <div className="card rounded-2xl p-4 space-y-2" role="alert">
          <h3 className="font-semibold text-sm flex items-center gap-2" style={{ color: 'var(--text)' }}>
            <AlertTriangle size={16} className="text-amber-500" /> Expiry alerts
          </h3>
          {alerts.map((a) => (
            <p key={a.document.id} className="text-sm break-words" style={{ color: a.state === 'expired' ? '#dc2626' : 'var(--text)' }}>
              {a.message}
            </p>
          ))}
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <Chip active={folder === 'All'} onClick={() => setFolder('All')}>All folders</Chip>
        {DOCUMENT_FOLDERS.map((f) => (
          <Chip key={f} active={folder === f} onClick={() => setFolder(f)}>{f} ({grouped[f].length})</Chip>
        ))}
      </div>

      {visibleFolders.map((f) => grouped[f].length > 0 && (
        <div key={f} className="card rounded-2xl p-4 space-y-1">
          <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>{f}</h3>
          {grouped[f].map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{d.title}</p>
                <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
                  {[d.expiryDate ? `Expires ${d.expiryDate}` : 'No expiry', d.owner, d.notes].filter(Boolean).join(' · ')}
                  {safeDocumentHref(d.link) && <> · <a href={safeDocumentHref(d.link)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--navy)' }}>Open link</a></>}
                </p>
              </div>
              <DeleteButton label={`Delete document ${d.title}`}
                onClick={() => deleteAdminItem(recorder, {
                  what: `Document ${d.title}`, id: d.id, getItems: loadDocuments, persist: onChange,
                })} />
            </div>
          ))}
        </div>
      ))}
      {documents.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No documents yet. File your food control plan, licences, SOPs and menus below with expiry dates to get alerts.</p>
      )}

      <div className="card rounded-2xl p-4 space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Add document</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Folder" value={form.folder}
            options={DOCUMENT_FOLDERS.map((f) => ({ value: f, label: f }))}
            onChange={(v) => setForm({ ...form, folder: v })} />
          <Field label="Title *" value={form.title} placeholder="e.g. Food registration certificate"
            onChange={(v) => setForm({ ...form, title: v })} />
          <Field label="Expiry date" type="date" value={form.expiryDate} onChange={(v) => setForm({ ...form, expiryDate: v })} />
          <Field label="Owner / holder" value={form.owner} onChange={(v) => setForm({ ...form, owner: v })} />
          <Field label="Link (optional)" value={form.link} placeholder="https://…" onChange={(v) => setForm({ ...form, link: v })} />
          <Field label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
        </div>
        <button type="button" disabled={!form.title.trim()}
          className="btn-primary min-h-[44px] px-4 rounded-xl text-sm font-medium flex items-center gap-1.5 disabled:opacity-40"
          onClick={() => {
            onChange([...documents, { id: uid(), ...form, title: form.title.trim() }]);
            setForm({ ...form, title: '', expiryDate: '', owner: '', notes: '', link: '' });
          }}>
          <Plus size={15} /> Add document
        </button>
      </div>
    </div>
  );
}

/* ---------------- Closed days (weekly repeating) ---------------- */

function ClosedSection({ recorder, rules, onChange }: {
  recorder: string;
  rules: WeeklyClosedRule[]; onChange: (next: WeeklyClosedRule[]) => void;
}) {
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const upcoming = useMemo(() => {
    const start = today();
    const endDate = new Date(`${start}T00:00:00Z`);
    endDate.setUTCDate(endDate.getUTCDate() + 27);
    const end = endDate.toISOString().slice(0, 10);
    return expandWeeklyClosed(start, end, rules);
  }, [rules]);

  const toggleDay = (day: number) =>
    setWeekdays((days) => days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort());

  return (
    <div className="space-y-4">
      <div className="card rounded-2xl p-4 space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Repeating weekly closed days</h3>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          For regular closures like “closed Mondays”. One-off holidays and shutdowns are managed in Settings → Closed days.
        </p>
        {rules.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No weekly closures recorded.</p>}
        {rules.map((r) => (
          <div key={r.id} className="flex flex-col gap-1 min-[520px]:flex-row min-[520px]:items-center min-[520px]:justify-between min-[520px]:gap-2 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="min-w-0">
              <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                Closed {r.weekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')}{r.note ? ` — ${r.note}` : ''}
              </p>
              {(r.from || r.until) && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {r.from ? `From ${r.from}` : ''}{r.from && r.until ? ' · ' : ''}{r.until ? `Until ${r.until}` : ''}
                </p>
              )}
            </div>
            <DeleteButton label="Delete weekly closure" onClick={() => deleteAdminItem(recorder, {
              what: `Weekly closure (${r.weekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')}${r.note ? ` — ${r.note}` : ''})`,
              id: r.id, getItems: loadWeeklyClosedRules, persist: onChange,
            })} />
          </div>
        ))}
        {upcoming.length > 0 && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Next 4 weeks: {upcoming.slice(0, 8).join(', ')}{upcoming.length > 8 ? '…' : ''}
          </p>
        )}
        <div>
          <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Closed every</span>
          <div className="flex gap-2 flex-wrap">
            {WEEKDAY_LABELS.map((label, day) => (
              <Chip key={label} active={weekdays.includes(day)} onClick={() => toggleDay(day)}>{label}</Chip>
            ))}
          </div>
        </div>
        <Field label="Reason (optional)" value={note} placeholder="e.g. Closed Mondays" onChange={setNote} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="From (optional)" type="date" value={from} onChange={setFrom} />
          <Field label="Until (optional)" type="date" value={until} onChange={setUntil} />
        </div>
        <button type="button" disabled={weekdays.length === 0}
          className="btn-primary min-h-[44px] px-4 rounded-xl text-sm font-medium flex items-center gap-1.5 disabled:opacity-40"
          onClick={() => {
            onChange([...rules, { id: uid(), weekdays, note: note.trim(), from, until }]);
            setWeekdays([]); setNote(''); setFrom(''); setUntil('');
          }}>
          <Plus size={15} /> Add weekly closure
        </button>
      </div>
    </div>
  );
}

/* ---------------- Team: app flag + training verify/reassign ---------------- */

function TeamSection({ staff, training, recorder, teamAccess, reviews, assignments, onTeamAccess, onReviews, onAssignments }: {
  staff: ExistingStaff[]; training: ExistingTraining[]; recorder: string;
  teamAccess: TeamAccess[]; reviews: ReturnType<typeof loadTrainingReviews>;
  assignments: ReturnType<typeof loadTrainingAssignments>;
  onTeamAccess: (next: TeamAccess[]) => void;
  onReviews: (next: ReturnType<typeof loadTrainingReviews>) => void;
  onAssignments: (next: ReturnType<typeof loadTrainingAssignments>) => void;
}) {
  const [reassignTarget, setReassignTarget] = useState<Record<string, string>>({});
  const staffName = (id: string) => staff.find((s) => s.id === id)?.name ?? 'Unknown';

  if (staff.length === 0) {
    return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Add staff in Staff &amp; Training first, then set app access and verify training here.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="card rounded-2xl p-4 space-y-1">
        <h3 className="font-semibold text-sm mb-1" style={{ color: 'var(--text)' }}>App access</h3>
        <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
          “No-app” team members don’t use Kaio themselves — a manager records checks and training for them.
        </p>
        {staff.map((member) => {
          const access = teamAccessFor(teamAccess, member.id);
          const pending = pendingAssignmentsFor(assignments, member.id);
          return (
            <div key={member.id} className="py-2 space-y-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-sm font-medium break-words min-w-0" style={{ color: 'var(--text)' }}>
                  {member.name}{member.position ? ` · ${member.position}` : ''}
                  <span className="ml-2 text-xs font-bold" style={{ color: access.hasApp ? 'var(--navy)' : 'var(--text-muted)' }}>
                    {access.hasApp ? 'APP' : 'NO-APP'}
                  </span>
                </p>
                <div className="flex gap-2">
                  <Chip active={access.hasApp}
                    onClick={() => onTeamAccess(upsertTeamAccess(teamAccess, { ...access, hasApp: true }))}>Has app</Chip>
                  <Chip active={!access.hasApp}
                    onClick={() => onTeamAccess(upsertTeamAccess(teamAccess, { ...access, hasApp: false, inviteStatus: 'not-invited' }))}>No app</Chip>
                </div>
              </div>
              {access.hasApp && (
                <Select label={`Invite status — ${member.name}`} value={access.inviteStatus}
                  options={[
                    { value: 'not-invited', label: 'Not invited' },
                    { value: 'invited', label: 'Invited' },
                    { value: 'active', label: 'Active' },
                  ]}
                  onChange={(v) => onTeamAccess(upsertTeamAccess(teamAccess, { ...access, inviteStatus: v }))} />
              )}
              {pending.length > 0 && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Pending training: {pending.map((a) => a.topic).join(', ')}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="card rounded-2xl p-4 space-y-1">
        <h3 className="font-semibold text-sm mb-1" style={{ color: 'var(--text)' }}>Training verification</h3>
        {training.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No training records yet.</p>}
        {training.map((record) => {
          const review = reviewFor(reviews, record.id);
          const target = reassignTarget[record.id] ?? staff.find((s) => s.id !== record.staffId)?.id ?? '';
          return (
            <div key={record.id} className="py-2 space-y-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <p className="text-sm" style={{ color: 'var(--text)' }}>
                <span className="font-medium">{record.topic}</span> — {record.staffName || staffName(record.staffId)} · {record.date}
                {record.competent === false ? ' · not yet competent' : ''}
              </p>
              <p className="text-xs font-medium" style={{ color: review.status === 'verified' ? 'var(--navy)' : 'var(--text-muted)' }}>
                {review.status === 'verified' && `Verified by ${review.verifiedBy || recorder}`}
                {review.status === 'reassigned' && `Reassigned to ${staffName(review.reassignedToStaffId)}`}
                {review.status === 'pending' && 'Awaiting verification'}
              </p>
              <div className="flex flex-col gap-2 min-[520px]:flex-row min-[520px]:flex-wrap min-[520px]:items-end">
                <button type="button" disabled={review.status === 'verified'}
                  className="btn-primary min-h-[44px] px-3 rounded-xl text-sm font-medium flex items-center gap-1.5 disabled:opacity-40 self-start min-[520px]:self-auto"
                  onClick={() => onReviews(verifyTraining(reviews, record.id, recorder, new Date().toISOString()))}>
                  <CheckCircle2 size={14} /> Verify
                </button>
                <div className="flex-1 min-w-0 w-full min-[520px]:w-auto min-[520px]:min-w-[160px]">
                  <Select label={`Reassign “${record.topic}” to`} value={target}
                    options={staff.filter((s) => s.id !== record.staffId).map((s) => ({ value: s.id, label: s.name }))}
                    onChange={(v) => setReassignTarget({ ...reassignTarget, [record.id]: v })} />
                </div>
                <button type="button" disabled={!target}
                  className="btn-outline min-h-[44px] px-3 rounded-xl text-sm font-medium disabled:opacity-40 self-start min-[520px]:self-auto"
                  onClick={() => {
                    const next = reassignTraining(reviews, assignments, {
                      trainingId: record.id, topic: record.topic, toStaffId: target,
                      assignedBy: recorder, nowIso: new Date().toISOString(), assignmentId: uid(),
                    });
                    onReviews(next.reviews);
                    onAssignments(next.assignments);
                  }}>
                  Reassign
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Task templates ---------------- */

function TasksSection({ recorder, templates, onChange }: {
  recorder: string;
  templates: AdminTaskTemplate[]; onChange: (next: AdminTaskTemplate[]) => void;
}) {
  const [form, setForm] = useState({
    name: '', category: 'Food' as TaskCategory, segment: 'Kitchen' as TaskSegment,
    photoRequirement: 'off' as PhotoRequirement, instructions: '', frequencyLabel: '',
  });
  const grouped = useMemo(() => tasksByCategory(templates), [templates]);

  return (
    <div className="space-y-4">
      {TASK_CATEGORIES.map((category) => grouped[category].length > 0 && (
        <div key={category} className="card rounded-2xl p-4 space-y-1">
          <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>{category}</h3>
          {grouped[category].map((task) => (
            <div key={task.id} className="flex flex-col gap-1 min-[520px]:flex-row min-[520px]:items-start min-[520px]:justify-between min-[520px]:gap-2 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="min-w-0">
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                  {task.name}{task.active ? '' : ' (inactive)'}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {[task.segment, `Photo: ${PHOTO_REQUIREMENT_LABELS[task.photoRequirement]}`, task.frequencyLabel].filter(Boolean).join(' · ')}
                </p>
                {task.instructions && <p className="text-xs mt-1 whitespace-pre-wrap break-words" style={{ color: 'var(--text-muted)' }}>{task.instructions}</p>}
              </div>
              <div className="flex items-center shrink-0 flex-wrap">
                <button type="button" className="btn-outline min-h-[44px] px-3 rounded-xl text-sm"
                  onClick={() => onChange(templates.map((t) => t.id === task.id ? { ...t, active: !t.active } : t))}>
                  {task.active ? 'Deactivate' : 'Activate'}
                </button>
                <DeleteButton label={`Delete task ${task.name}`}
                  onClick={() => deleteAdminItem(recorder, {
                    what: `Task template ${task.name}`, id: task.id, getItems: loadTaskTemplates, persist: onChange,
                  })} />
              </div>
            </div>
          ))}
        </div>
      ))}
      {templates.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No task templates yet. Categories cover Food, Equipment, Team, Facility and Supporting, split by Kitchen / FOH segment.
        </p>
      )}

      <div className="card rounded-2xl p-4 space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Add task template</h3>
        <Field label="Task name *" value={form.name} placeholder="e.g. Opening chiller temps"
          onChange={(v) => setForm({ ...form, name: v })} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select label="Category" value={form.category}
            options={TASK_CATEGORIES.map((c) => ({ value: c, label: c }))}
            onChange={(v) => setForm({ ...form, category: v })} />
          <Select label="Segment" value={form.segment}
            options={TASK_SEGMENTS.map((s) => ({ value: s, label: s }))}
            onChange={(v) => setForm({ ...form, segment: v })} />
          <Select label="Photo" value={form.photoRequirement}
            options={PHOTO_REQUIREMENTS.map((p) => ({ value: p, label: PHOTO_REQUIREMENT_LABELS[p] }))}
            onChange={(v) => setForm({ ...form, photoRequirement: v })} />
        </div>
        <Field label="Frequency" value={form.frequencyLabel} placeholder="e.g. Daily, Weekly (Thursday)"
          onChange={(v) => setForm({ ...form, frequencyLabel: v })} />
        <Area label="Instructions" value={form.instructions}
          placeholder="Step-by-step: what to check, limits, and what to do if it fails"
          onChange={(v) => setForm({ ...form, instructions: v })} />
        <button type="button" disabled={!form.name.trim()}
          className="btn-primary min-h-[44px] px-4 rounded-xl text-sm font-medium flex items-center gap-1.5 disabled:opacity-40"
          onClick={() => {
            onChange([...templates, { id: uid(), ...form, name: form.name.trim(), active: true }]);
            setForm({ ...form, name: '', instructions: '', frequencyLabel: '' });
          }}>
          <Plus size={15} /> Add task
        </button>
      </div>
    </div>
  );
}
