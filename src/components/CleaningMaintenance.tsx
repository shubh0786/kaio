import { useState } from 'react';
import { load, save } from '../lib/storage';
import { Plus, Trash2, Sparkles, Wrench, Pencil } from 'lucide-react';
import { format } from 'date-fns';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById, type EditedMeta } from '../lib/recordEdit';
import { toast } from '../lib/toast';
import CleaningMap from './CleaningMap';
import { LateEntryField } from './LateEntryField';
import { lateReasonRequired, validateLateEntry, withLateAuditDetail } from '../lib/lateEntry';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { prefersReducedMotion, useBetaCollapseDelete } from '../lib/betaTransitions';
import { useSheetA11y } from './useSheetA11y';
import { staffRestricted } from '../lib/roles';

interface CleaningEntry extends EditedMeta {
  id: string;
  date: string;
  task: string;
  cleanedBy: string;
}

interface MaintenanceEntry extends EditedMeta {
  id: string;
  date: string;
  task: string;
  completedBy: string;
}

type Tab = 'cleaning' | 'maintenance';

const CLEANING_KEY = STORAGE_KEYS.cleaningLog;
const MAINTENANCE_KEY = STORAGE_KEYS.maintenanceLog;

export default function CleaningMaintenance({ recorder }: { recorder: string }) {
  const restricted = staffRestricted(); // manager edits (delete) hidden/refused for staff
  // Beta-only delete collapse (both tabs); live / reduced-motion deletes
  // immediately with no extra classes, exactly as before.
  const { requestDelete, collapseClass: betaCollapseClass } = useBetaCollapseDelete();
  const collapseClass = (id: string) => (prefersReducedMotion() ? '' : betaCollapseClass(id));
  const [tab, setTab] = useState<Tab>('cleaning');
  const [cleaningEntries, setCleaningEntries] = useState<CleaningEntry[]>(() => load(CLEANING_KEY, []));
  const [maintenanceEntries, setMaintenanceEntries] = useState<MaintenanceEntry[]>(() => load(MAINTENANCE_KEY, []));
  const [showSheet, setShowSheet] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));

  const [formDate, setFormDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [formTask, setFormTask] = useState('');
  const [formPerson, setFormPerson] = useState(recorder);
  const [enteredAt, setEnteredAt] = useState(() => new Date().toISOString());
  const [lateReason, setLateReason] = useState('');
  const [lateError, setLateError] = useState<string | undefined>();

  const resetForm = () => {
    setFormDate(format(new Date(), 'yyyy-MM-dd'));
    setFormTask('');
    setFormPerson(recorder);
    setEnteredAt(new Date().toISOString());
    setLateReason('');
    setLateError(undefined);
  };

  const openSheet = () => {
    setEditingId(null);
    resetForm();
    setShowSheet(true);
  };

  const openEdit = (entry: CleaningEntry | MaintenanceEntry, entryTab: Tab) => {
    if (staffRestricted()) return;
    setTab(entryTab);
    setEditingId(entry.id);
    setFormDate(entry.date);
    setFormTask(entry.task);
    setFormPerson(entryTab === 'cleaning'
      ? (entry as CleaningEntry).cleanedBy
      : (entry as MaintenanceEntry).completedBy);
    setEnteredAt(new Date().toISOString());
    setLateReason('');
    setLateError(undefined);
    setShowSheet(true);
  };

  const addCleaning = () => {
    if (!formTask.trim()) return;
    if (editingId) {
      if (staffRestricted()) return;
      const original = cleaningEntries.find((e) => e.id === editingId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, {
        date: formDate, task: formTask.trim(), cleanedBy: formPerson.trim(),
      }, recorder);
      const updated = replaceRecordById(cleaningEntries, edited);
      if (!save(CLEANING_KEY, updated)) {
        toast.error('Cleaning entry could not be saved — device storage may be full.');
        return;
      }
      setCleaningEntries(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'cleaning', edited.id, 'edit',
        `Cleaning entry edited: ${recordEditDiff(original, edited)}`);
      toast.success('Cleaning entry saved');
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    if (lateReasonRequired(formDate, enteredAt)) { const err = validateLateEntry(lateReason); if (err) { setLateError(err); return; } }
    const entry: CleaningEntry = {
      id: crypto.randomUUID(),
      date: formDate,
      task: formTask.trim(),
      cleanedBy: formPerson.trim(),
    };
    const updated = [entry, ...cleaningEntries];
    setCleaningEntries(updated);
    save(CLEANING_KEY, updated);
    appendAudit(
      unsignedSignOff(recorder),
      'cleaning',
      entry.id,
      'complete',
      withLateAuditDetail(`Cleaning completed: ${entry.task} (${entry.date}, cleaned by ${entry.cleanedBy || 'not recorded'})`, lateReason),
    );
    setShowSheet(false);
  };

  const addMaintenance = () => {
    if (!formTask.trim()) return;
    if (editingId) {
      if (staffRestricted()) return;
      const original = maintenanceEntries.find((e) => e.id === editingId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, {
        date: formDate, task: formTask.trim(), completedBy: formPerson.trim(),
      }, recorder);
      const updated = replaceRecordById(maintenanceEntries, edited);
      if (!save(MAINTENANCE_KEY, updated)) {
        toast.error('Maintenance entry could not be saved — device storage may be full.');
        return;
      }
      setMaintenanceEntries(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'cleaning', edited.id, 'edit',
        `Maintenance entry edited: ${recordEditDiff(original, edited)}`);
      toast.success('Maintenance entry saved');
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    if (lateReasonRequired(formDate, enteredAt)) { const err = validateLateEntry(lateReason); if (err) { setLateError(err); return; } }
    const entry: MaintenanceEntry = {
      id: crypto.randomUUID(),
      date: formDate,
      task: formTask.trim(),
      completedBy: formPerson.trim(),
    };
    const updated = [entry, ...maintenanceEntries];
    setMaintenanceEntries(updated);
    save(MAINTENANCE_KEY, updated);
    appendAudit(
      unsignedSignOff(recorder),
      'cleaning',
      entry.id,
      'complete',
      withLateAuditDetail(`Maintenance completed: ${entry.task} (${entry.date}, completed by ${entry.completedBy || 'not recorded'})`, lateReason),
    );
    setShowSheet(false);
  };

  // Edits and deletes are audited: changing the log must not silently
  // erase its history.
  const deleteCleaning = (id: string) => {
    if (staffRestricted()) return;
    deleteListItemWithUndo({
      label: cleaningEntries.find((e) => e.id === id)?.task ?? 'Cleaning entry',
      id,
      getItems: () => load<CleaningEntry[]>(CLEANING_KEY, []),
      persist: (next) => { setCleaningEntries(next); save(CLEANING_KEY, next); },
      onDelete: (removed) => appendAudit(
        unsignedSignOff(recorder),
        'cleaning',
        removed.id,
        'delete',
        `Cleaning entry deleted: ${removed.task} (${removed.date}, cleaned by ${removed.cleanedBy || 'not recorded'})`,
      ),
      onUndo: (removed) => appendAudit(
        unsignedSignOff(recorder),
        'cleaning',
        removed.id,
        'create',
        `Cleaning entry restored (undo delete): ${removed.task} (${removed.date}, cleaned by ${removed.cleanedBy || 'not recorded'})`,
      ),
    });
  };

  const deleteMaintenance = (id: string) => {
    if (staffRestricted()) return;
    deleteListItemWithUndo({
      label: maintenanceEntries.find((e) => e.id === id)?.task ?? 'Maintenance entry',
      id,
      getItems: () => load<MaintenanceEntry[]>(MAINTENANCE_KEY, []),
      persist: (next) => { setMaintenanceEntries(next); save(MAINTENANCE_KEY, next); },
      onDelete: (removed) => appendAudit(
        unsignedSignOff(recorder),
        'cleaning',
        removed.id,
        'delete',
        `Maintenance entry deleted: ${removed.task} (${removed.date}, completed by ${removed.completedBy || 'not recorded'})`,
      ),
      onUndo: (removed) => appendAudit(
        unsignedSignOff(recorder),
        'cleaning',
        removed.id,
        'create',
        `Maintenance entry restored (undo delete): ${removed.task} (${removed.date}, completed by ${removed.completedBy || 'not recorded'})`,
      ),
    });
  };

  const handleSubmit = () => {
    if (tab === 'cleaning') addCleaning();
    else addMaintenance();
  };

  const entries = tab === 'cleaning' ? cleaningEntries : maintenanceEntries;

  return (
    <div className="space-y-4 content-area px-4">
      <div className="card rounded-2xl p-1.5 flex gap-1">
        <button
          onClick={() => setTab('cleaning')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all ${
            tab === 'cleaning' ? 'shadow-md' : ''
          }`}
          style={tab === 'cleaning' ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}
        >
          <Sparkles size={16} /> Cleaning
        </button>
        <button
          onClick={() => setTab('maintenance')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all ${
            tab === 'maintenance' ? 'shadow-md' : ''
          }`}
          style={tab === 'maintenance' ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}
        >
          <Wrench size={16} /> Maintenance
        </button>
      </div>

      {tab === 'cleaning' && <CleaningMap recorder={recorder} />}

      {entries.length === 0 && (
        <div className="card rounded-2xl p-8 text-center">
          <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No entries yet</p>
        </div>
      )}

      <div className="space-y-3">
        {tab === 'cleaning' &&
          cleaningEntries.map((e) => (
            <div key={e.id} className={`card rounded-2xl p-4 ${collapseClass(e.id)}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{e.task}</p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>{e.date}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--navy)' }}>Cleaned by {e.cleanedBy}</p>
                  {editedLabel(e) && <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{editedLabel(e)}</p>}
                </div>
                {!restricted && (
<button
                  onClick={() => openEdit(e, 'cleaning')}
                  aria-label={`Edit cleaning entry ${e.task}`}
                  className="w-11 h-11 flex items-center justify-center rounded-xl active:scale-95 transition-all shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil size={17} />
                </button>
)}
                {!restricted && (
<button
                  onClick={() => requestDelete(e.id, () => deleteCleaning(e.id))}
                  aria-label="Delete entry"
                  className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 hover-danger active:scale-95 transition-all shrink-0"
                >
                  <Trash2 size={18} />
                </button>
)}
              </div>
            </div>
          ))}

        {tab === 'maintenance' &&
          maintenanceEntries.map((e) => (
            <div key={e.id} className={`card rounded-2xl p-4 ${collapseClass(e.id)}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{e.task}</p>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>{e.date}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--navy)' }}>By {e.completedBy}</p>
                  {editedLabel(e) && <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{editedLabel(e)}</p>}
                </div>
                {!restricted && (
<button
                  onClick={() => openEdit(e, 'maintenance')}
                  aria-label={`Edit maintenance entry ${e.task}`}
                  className="w-11 h-11 flex items-center justify-center rounded-xl active:scale-95 transition-all shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil size={17} />
                </button>
)}
                {!restricted && (
<button
                  onClick={() => requestDelete(e.id, () => deleteMaintenance(e.id))}
                  aria-label="Delete entry"
                  className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 hover-danger active:scale-95 transition-all shrink-0"
                >
                  <Trash2 size={18} />
                </button>
)}
              </div>
            </div>
          ))}
      </div>

      <button onClick={openSheet} className="fab" aria-label="Add new entry">
        <Plus size={26} />
      </button>

      {showSheet && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label={editingId ? 'Edit entry' : tab === 'cleaning' ? 'New cleaning entry' : 'New maintenance entry'}>
            <div className="sheet-handle" />
            <div className="p-5 space-y-4">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                {editingId ? 'Edit' : 'New'} {tab === 'cleaning' ? 'Cleaning' : 'Maintenance'} Entry
              </h3>
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Date</label>
                <input
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  aria-label="Date"
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Task Completed</label>
                <input
                  type="text"
                  value={formTask}
                  onChange={(e) => setFormTask(e.target.value)}
                  placeholder="Describe the task..."
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  {tab === 'cleaning' ? 'Cleaned By' : 'Completed By'}
                </label>
                <input
                  type="text"
                  value={formPerson}
                  onChange={(e) => setFormPerson(e.target.value)}
                  aria-label={tab === 'cleaning' ? 'Cleaned By' : 'Completed By'}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                />
              </div>
              {!editingId && <LateEntryField recordedFor={formDate} enteredAt={enteredAt} value={lateReason} onChange={setLateReason} error={lateError} />}
              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowSheet(false)} className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  Cancel
                </button>
                <button onClick={handleSubmit} className="btn-primary flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  Save
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
