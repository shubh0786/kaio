import { useState, useId } from 'react';
import { load, save } from '../lib/storage';
import { Plus, ChevronDown, ChevronUp, Pencil } from 'lucide-react';
import { format } from 'date-fns';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { FieldError, fieldA11yProps, invalidFieldStyle } from './FieldError';
import { prefersReducedMotion, useBetaCollapseDelete } from '../lib/betaTransitions';
import { useSheetA11y } from './useSheetA11y';
import { staffRestricted } from '../lib/roles';
import { validateComplaint, type ComplaintErrors } from '../lib/mpiRecords';
import { applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById, type EditedMeta } from '../lib/recordEdit';

interface Complaint extends EditedMeta {
  id: string;
  customerName: string;
  contact: string;
  purchaseDate: string;
  affectedFood: string;
  /** Batch/lot of the affected food. Absent on legacy records. */
  batchLot?: string;
  /** Suspected cause. Absent on legacy records. */
  cause?: string;
  complaint: string;
  actionTaken: string;
  prevention: string;
  recordedBy: string;
  createdAt: string;
}

const STORAGE_KEY = STORAGE_KEYS.complaints;

export default function CustomerComplaints({ recorder }: { recorder: string }) {
  // Beta-only delete collapse; live / reduced-motion deletes immediately
  // with no extra classes, exactly as before.
  const { requestDelete, collapseClass: betaCollapseClass } = useBetaCollapseDelete();
  const collapseClass = (id: string) => (prefersReducedMotion() ? '' : betaCollapseClass(id));
  const [complaints, setComplaints] = useState<Complaint[]>(() => load(STORAGE_KEY, []));
  const [showSheet, setShowSheet] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm(recorder));
  const [errors, setErrors] = useState<ComplaintErrors>({});
  const [saveError, setSaveError] = useState('');

  function emptyForm(rec: string) {
    return {
      customerName: '',
      contact: '',
      purchaseDate: format(new Date(), "yyyy-MM-dd'T'HH:mm"),
      affectedFood: '',
      batchLot: '',
      cause: '',
      complaint: '',
      actionTaken: '',
      prevention: '',
      recordedBy: rec,
    };
  }

  const openSheet = () => {
    setEditingId(null);
    setForm(emptyForm(recorder));
    setErrors({});
    setShowSheet(true);
  };

  const openEdit = (c: Complaint) => {
    if (staffRestricted()) return;
    setEditingId(c.id);
    setForm({
      customerName: c.customerName ?? '', contact: c.contact ?? '',
      purchaseDate: c.purchaseDate ?? '', affectedFood: c.affectedFood ?? '',
      batchLot: c.batchLot ?? '', cause: c.cause ?? '',
      complaint: c.complaint ?? '', actionTaken: c.actionTaken ?? '',
      prevention: c.prevention ?? '', recordedBy: c.recordedBy ?? '',
    });
    setErrors({});
    setSaveError('');
    setShowSheet(true);
  };

  const addComplaint = () => {
    if (staffRestricted()) return;
    const nextErrors = validateComplaint(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const entry: Complaint = {
      id: crypto.randomUUID(),
      ...form,
      createdAt: new Date().toISOString(),
    };
    if (editingId) {
      const original = complaints.find((c) => c.id === editingId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, { ...form }, recorder);
      const updated = replaceRecordById(complaints, edited);
      if (!save(STORAGE_KEY, updated)) {
        setSaveError('Not saved — device storage could not be written. Your edit is still here; free up space and tap Save again.');
        return;
      }
      setSaveError('');
      setComplaints(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'complaints', edited.id, 'edit',
        `Complaint edited: ${recordEditDiff(original, edited, { redact: ['customerName', 'contact'] })}`);
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    const updated = [entry, ...complaints];
    if (!save(STORAGE_KEY, updated)) {
      // K12: keep the draft open and editable; do not claim it saved.
      setSaveError('Not saved — device storage could not be written. Your complaint draft is still here; free up space and tap Save again.');
      return;
    }
    setSaveError('');
    setComplaints(updated);
    setShowSheet(false);
  };

  const deleteComplaint = (id: string) => {
    if (staffRestricted()) return;
    const name = complaints.find((c) => c.id === id)?.customerName ?? 'customer';
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    deleteListItemWithUndo({
      label: `Complaint from ${name}`,
      id,
      getItems: () => load<Complaint[]>(STORAGE_KEY, []),
      persist: (next) => { setComplaints(next); save(STORAGE_KEY, next); },
      onDelete: (removed) => appendAudit(signOff, 'complaints', removed.id, 'delete',
        `Complaint deleted: ${removed.customerName} — ${removed.complaint}`),
      onUndo: (removed) => appendAudit(signOff, 'complaints', removed.id, 'create',
        `Complaint restored (undo delete): ${removed.customerName} — ${removed.complaint}`),
    });
  };

  const set = (field: string, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  // Manager-only (defence in depth: App routing already keeps staff
  // out, but never render these records for a staff session/mode).
  if (staffRestricted()) {
    return (
      <div className="space-y-4 content-area px-4">
        <div className="card rounded-2xl p-8 text-center">
          <p className="text-sm" style={{ color: 'var(--text-faint)' }}>This is manager-only.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 content-area px-4">
      {complaints.length === 0 && (
        <div className="card rounded-2xl p-8 text-center">
          <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No complaints recorded</p>
        </div>
      )}

      <div className="space-y-3">
        {complaints.map((c) => {
          const isExpanded = expandedId === c.id;
          return (
            <div key={c.id} className={`card rounded-2xl p-4 ${collapseClass(c.id)}`}>
              <div
                className="flex items-start justify-between gap-3 cursor-pointer"
                onClick={() => setExpandedId(isExpanded ? null : c.id)}
              >
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{c.customerName}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-faint)' }}>{c.purchaseDate}</p>
                  {!isExpanded && (
                    <p className="text-sm mt-1 line-clamp-2" style={{ color: 'var(--text-muted)' }}>{c.complaint}</p>
                  )}
                </div>
                <div className="shrink-0 w-11 h-11 flex items-center justify-center">
                  {isExpanded ? (
                    <ChevronUp size={20} style={{ color: 'var(--text-faint)' }} />
                  ) : (
                    <ChevronDown size={20} style={{ color: 'var(--text-faint)' }} />
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="mt-3 pt-3 border-t space-y-3" style={{ borderColor: 'var(--border)' }}>
                  {c.contact && <DetailRow label="Contact" value={c.contact} />}
                  {c.affectedFood && <DetailRow label="Affected Food" value={c.affectedFood} />}
                  {c.batchLot && <DetailRow label="Batch / Lot" value={c.batchLot} />}
                  {c.cause && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Suspected Cause</p>
                      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{c.cause}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Complaint</p>
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{c.complaint}</p>
                  </div>
                  {c.actionTaken && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Action Taken</p>
                      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{c.actionTaken}</p>
                    </div>
                  )}
                  {c.prevention && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Prevention</p>
                      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{c.prevention}</p>
                    </div>
                  )}
                  <p className="text-xs" style={{ color: 'var(--text-faint)' }}>Recorded by {c.recordedBy}</p>
                  {editedLabel(c) && <p className="text-xs" style={{ color: 'var(--text-faint)' }}>{editedLabel(c)}</p>}
                  <button
                    onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                    className="w-full py-3 min-h-[44px] rounded-xl text-sm font-semibold btn-outline active:scale-[0.97] transition-all flex items-center justify-center gap-2"
                  >
                    <Pencil size={15} /> Edit Complaint
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); requestDelete(c.id, () => deleteComplaint(c.id)); }}
                    className="w-full py-3 min-h-[44px] rounded-xl text-sm font-semibold text-red-500 bg-danger-light active:scale-[0.97] transition-all"
                  >
                    Delete Complaint
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button onClick={openSheet} className="fab" aria-label="Add new complaint">
        <Plus size={26} />
      </button>

      {showSheet && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label={editingId ? 'Edit complaint' : 'New complaint'}>
            <div className="sheet-handle" />
            <div className="p-5 space-y-4">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{editingId ? 'Edit Complaint' : 'New Complaint'}</h3>
              <InputField label="Customer Name" id="complaint-customer-name" error={errors.customerName} value={form.customerName} onChange={(v) => set('customerName', v)} />
              <InputField label="Contact Details" value={form.contact} onChange={(v) => set('contact', v)} />
              <InputField label="Date/Time of Purchase" value={form.purchaseDate} onChange={(v) => set('purchaseDate', v)} type="datetime-local" />
              <InputField label="Affected Food *" id="complaint-affected-food" error={errors.affectedFood} value={form.affectedFood} onChange={(v) => set('affectedFood', v)} />
              <InputField label="Batch / Lot * (write “unknown” if untraceable)" id="complaint-batch-lot" error={errors.batchLot} value={form.batchLot} onChange={(v) => set('batchLot', v)} />
              <AreaField label="Suspected Cause * (write “not yet known” while investigating)" id="complaint-cause" error={errors.cause} value={form.cause} onChange={(v) => set('cause', v)} />
              <AreaField label="Complaint Description" id="complaint-description" error={errors.complaint} value={form.complaint} onChange={(v) => set('complaint', v)} />
              <AreaField label="Action Taken Immediately" value={form.actionTaken} onChange={(v) => set('actionTaken', v)} />
              <AreaField label="Steps to Prevent Recurrence" value={form.prevention} onChange={(v) => set('prevention', v)} />
              <InputField label="Recorded By" value={form.recordedBy} onChange={(v) => set('recordedBy', v)} />
              {saveError && <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--kaio-danger-text)' }}>{saveError}</p>}
              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowSheet(false)} className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  Cancel
                </button>
                <button onClick={addComplaint} className="btn-primary flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  {editingId ? 'Save Changes' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function InputField({ label, value, onChange, type = 'text', id: idProp, error }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; id?: string; error?: string;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</label>
      <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)}
        style={invalidFieldStyle(error)} {...fieldA11yProps(id, error)}
        className="glass-input w-full px-4 py-3 rounded-xl text-sm" />
      <FieldError fieldId={id}>{error}</FieldError>
    </div>
  );
}

function AreaField({ label, value, onChange, id: idProp, error }: {
  label: string; value: string; onChange: (v: string) => void; id?: string; error?: string;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</label>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={3}
        style={invalidFieldStyle(error)} {...fieldA11yProps(id, error)}
        className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-y" />
      <FieldError fieldId={id}>{error}</FieldError>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center">
      <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span className="text-sm truncate min-w-0" style={{ color: 'var(--text-secondary)' }}>{value}</span>
    </div>
  );
}
