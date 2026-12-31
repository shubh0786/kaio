import { useState, useCallback, useId } from 'react';
import { load, save } from '../lib/storage';
import { Plus, ChevronDown, ChevronUp, Flame, CalendarDays, Pencil, Trash2, CheckCircle2, Thermometer, Clock, User, FileText, StickyNote, X, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import { loadPdfTools, addPdfTitle, TABLE_HEAD_STYLE, lastAutoTableY } from '../lib/exportPdf';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo, deleteWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById, type EditedMeta } from '../lib/recordEdit';
import { toast } from '../lib/toast';
import { useSheetA11y } from './useSheetA11y';
import { staffRestricted } from '../lib/roles';
import {
  cookingAttemptQualifies, cookingQualifyingCount, isCookingProven,
  weeklyCookingCheckStatus,
} from '../lib/recordsStatus';
import { COOKING_TIERS_LABEL } from '../lib/mpiRules';

/** Hold options offered for new records (S39-00006 tiers via mpiRules).
 *  Legacy keys stay in the type so stored attempts remain readable. */
type HoldKey = '30s' | '3m' | '15m' | '1m' | '2m' | '10m';
const HOLD_OPTIONS: { key: HoldKey; label: string }[] = [
  { key: '30s', label: '30 secs (needs ≥75°C)' },
  { key: '3m', label: '3 mins (needs ≥70°C)' },
  { key: '15m', label: '15 mins (needs ≥65°C)' },
];
const holdMinutesFor = (key: HoldKey | undefined): string | undefined =>
  key === '30s' ? '0.5' : key === '3m' ? '3' : key === '15m' ? '15'
    : key === '1m' ? '1' : key === '2m' ? '2' : key === '10m' ? '10' : undefined;
const holdKeyForMinutes = (mins: string | undefined): HoldKey | undefined =>
  mins === '0.5' ? '30s' : mins === '3' ? '3m' : mins === '15' ? '15m'
    : mins === '1' ? '1m' : mins === '2' ? '2m' : mins === '10' ? '10m' : undefined;

interface CookingAttempt extends EditedMeta {
  date: string;
  finalTemp: string;
  timeMinutes: string;
  recorder: string;
  notes: string;
  isProvingRecord?: boolean;
  holdKey?: HoldKey;
}
interface CookingMethod extends EditedMeta { id: string; dishName: string; method: string; attempts: CookingAttempt[]; provenDate: string; }
interface WeeklyCookingCheck extends EditedMeta { id: string; dishId: string; date: string; temperature: string; holdKey?: CookingAttempt['holdKey']; timeMinutes?: string; recorder: string; notes: string; }

const METHODS_KEY = STORAGE_KEYS.cookingMethods;
const CHECKS_KEY = STORAGE_KEYS.weeklyCookingChecks;

function emptyMethod(): CookingMethod {
  return { id: '', dishName: '', method: '', attempts: [], provenDate: '' };
}

function emptyAttempt(recorder: string): CookingAttempt {
  return {
    date: format(new Date(), 'yyyy-MM-dd'),
    finalTemp: '',
    timeMinutes: '',
    recorder,
    notes: '',
    isProvingRecord: true,
    holdKey: '30s',
  };
}

function emptyCheck(recorder: string): WeeklyCookingCheck {
  return { id: '', dishId: '', date: format(new Date(), 'yyyy-MM-dd'), temperature: '', holdKey: '30s', recorder, notes: '' };
}

function InputField({ label, value, onChange, type = 'text', placeholder = '', inputMode }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</label>
      <input id={id} type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} inputMode={inputMode}
        className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }} />
    </div>
  );
}

function AreaField({ label, value, onChange, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>{label}</label>
      <textarea id={id} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={2}
        className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl resize-y" style={{ color: 'var(--text)' }} />
    </div>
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

function ProgressDots({ count, max = 3 }: { count: number; max?: number }) {
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: max }).map((_, i) => (
        <div key={i} className="w-2.5 h-2.5 rounded-full transition-colors"
          style={{ background: i < count ? 'var(--navy)' : 'var(--border)' }} />
      ))}
      <span className="text-xs font-medium ml-1" style={{ color: 'var(--text-muted)' }}>{count}/{max}</span>
    </div>
  );
}

export default function CookingValidation({ recorder }: { recorder: string }) {
  const restricted = staffRestricted(); // manager edits (delete) hidden/refused for staff
  const [methods, setMethods] = useState<CookingMethod[]>(() => load(METHODS_KEY, []));
  const [checks, setChecks] = useState<WeeklyCookingCheck[]>(() => load(CHECKS_KEY, []));
  const [activeTab, setActiveTab] = useState<'prove' | 'weekly'>('prove');
  const [showSheet, setShowSheet] = useState(false);
  const [sheetMode, setSheetMode] = useState<'addDish' | 'addAttempt' | 'addCheck'>('addDish');
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [methodForm, setMethodForm] = useState<CookingMethod>(emptyMethod());
  const [attemptForm, setAttemptForm] = useState<CookingAttempt>(emptyAttempt(recorder));
  const [attemptTargetId, setAttemptTargetId] = useState('');
  const [checkForm, setCheckForm] = useState<WeeklyCookingCheck>(emptyCheck(recorder));
  const [editing, setEditing] = useState<{ kind: 'dish' | 'attempt' | 'check'; id: string; attemptIndex?: number } | null>(null);

  const persistMethods = useCallback((m: CookingMethod[]) => { setMethods(m); return save(METHODS_KEY, m); }, []);
  const persistChecks = useCallback((c: WeeklyCookingCheck[]) => { setChecks(c); return save(CHECKS_KEY, c); }, []);

  // Proven = 3 CONSECUTIVE qualifying proving records (S39-00006 tiers
  // in mpiRules); a failed, trial or below-tier attempt resets the streak.
  const isProven = (m: CookingMethod) => isCookingProven(m.attempts);
  const qualifying = (m: CookingMethod) => cookingQualifyingCount(m.attempts);

  const openAddDish = () => { setEditing(null); setMethodForm(emptyMethod()); setSheetMode('addDish'); setShowSheet(true); };
  const openAddAttempt = (id: string) => { setEditing(null); setAttemptTargetId(id); setAttemptForm(emptyAttempt(recorder)); setSheetMode('addAttempt'); setShowSheet(true); };
  const openAddCheck = () => { setEditing(null); setCheckForm(emptyCheck(recorder)); setSheetMode('addCheck'); setShowSheet(true); };

  const openEditDish = (m: CookingMethod) => {
    if (staffRestricted()) return;
    setEditing({ kind: 'dish', id: m.id });
    setMethodForm({ ...emptyMethod(), ...m, attempts: m.attempts });
    setSheetMode('addDish'); setShowSheet(true);
  };
  const openEditAttempt = (m: CookingMethod, index: number) => {
    if (staffRestricted()) return;
    const a = m.attempts[index];
    if (!a) return;
    setEditing({ kind: 'attempt', id: m.id, attemptIndex: index });
    setAttemptTargetId(m.id);
    setAttemptForm({
      ...emptyAttempt(recorder), ...a,
      holdKey: a.holdKey ?? holdKeyForMinutes(a.timeMinutes),
    });
    setSheetMode('addAttempt'); setShowSheet(true);
  };
  const openEditCheck = (c: WeeklyCookingCheck) => {
    if (staffRestricted()) return;
    setEditing({ kind: 'check', id: c.id });
    setCheckForm({ ...emptyCheck(recorder), ...c });
    setSheetMode('addCheck'); setShowSheet(true);
  };

  const saveDish = () => {
    if (!methodForm.dishName.trim()) return;
    if (editing?.kind === 'dish') {
      if (staffRestricted()) return;
      const original = methods.find(m => m.id === editing.id);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, {
        dishName: methodForm.dishName.trim(), method: methodForm.method,
      }, recorder);
      if (!persistMethods(replaceRecordById(methods, edited))) {
        toast.error('Dish could not be saved — device storage may be full.');
        return;
      }
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'cooking', edited.id, 'edit',
        `Cooking method edited: ${recordEditDiff(original, edited, { exclude: ['attempts'] })}`);
      toast.success('Dish saved');
      setEditing(null);
      setShowSheet(false);
      return;
    }
    persistMethods([...methods, { ...methodForm, id: crypto.randomUUID() }]);
    setShowSheet(false);
  };

  const saveAttempt = () => {
    if (!attemptForm.finalTemp.trim() || !attemptForm.holdKey) return;
    const holdMinutes = holdMinutesFor(attemptForm.holdKey) ?? '';
    const payload: CookingAttempt = { ...attemptForm, timeMinutes: holdMinutes };
    if (editing?.kind === 'attempt') {
      if (staffRestricted()) return;
      const method = methods.find(m => m.id === editing.id);
      const original = method?.attempts[editing.attemptIndex ?? -1];
      if (!method || !original) { setShowSheet(false); return; }
      const editedAttempt = applyRecordEdit(original, { ...payload }, recorder);
      const newAttempts = method.attempts.map((a, i) => (i === editing.attemptIndex ? editedAttempt : a));
      const proven = isCookingProven(newAttempts);
      const editedMethod = {
        ...method, attempts: newAttempts,
        provenDate: proven ? (method.provenDate || editedAttempt.date || format(new Date(), 'yyyy-MM-dd')) : '',
      };
      if (!persistMethods(replaceRecordById(methods, editedMethod))) {
        toast.error('Attempt could not be saved — device storage may be full.');
        return;
      }
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'cooking', method.id, 'edit',
        `Cooking attempt #${(editing.attemptIndex ?? 0) + 1} edited (${method.dishName}): ${recordEditDiff(original, editedAttempt)}`);
      toast.success('Attempt saved');
      setEditing(null);
      setShowSheet(false);
      return;
    }
    const updated = methods.map(m => {
      if (m.id !== attemptTargetId) return m;
      const newAttempts = [...m.attempts, payload];
      const provenDate = isCookingProven(newAttempts) ? (m.provenDate || format(new Date(), 'yyyy-MM-dd')) : '';
      return { ...m, attempts: newAttempts, provenDate };
    });
    persistMethods(updated);
    setShowSheet(false);
  };

  const deleteMethod = (id: string) => {
    if (staffRestricted()) return;
    // Cascade: snapshot the method (with attempts) and its weekly checks
    // (with positions) so undo restores both lists exactly.
    const currentMethods = load<CookingMethod[]>(METHODS_KEY, []);
    const methodIndex = currentMethods.findIndex(m => m.id === id);
    if (methodIndex === -1) return;
    const removedMethod = JSON.parse(JSON.stringify(currentMethods[methodIndex])) as CookingMethod;
    const removedChecks = load<WeeklyCookingCheck[]>(CHECKS_KEY, [])
      .map((check, index) => ({ check, index }))
      .filter(({ check }) => check.dishId === id)
      .map(({ check, index }) => ({
        check: JSON.parse(JSON.stringify(check)) as WeeklyCookingCheck,
        index,
      }));
    const detail = `${removedMethod.dishName} (${removedMethod.attempts.length} attempt${removedMethod.attempts.length === 1 ? '' : 's'}, ${removedChecks.length} weekly check${removedChecks.length === 1 ? '' : 's'})`;
    deleteWithUndo({
      label: removedMethod.dishName,
      remove: () => {
        persistMethods(load<CookingMethod[]>(METHODS_KEY, []).filter(m => m.id !== id));
        persistChecks(load<WeeklyCookingCheck[]>(CHECKS_KEY, []).filter(c => c.dishId !== id));
      },
      restore: () => {
        const latestMethods = load<CookingMethod[]>(METHODS_KEY, []);
        if (!latestMethods.some(m => m.id === id)) {
          const nextMethods = [...latestMethods];
          nextMethods.splice(Math.min(methodIndex, nextMethods.length), 0, removedMethod);
          persistMethods(nextMethods);
        }
        const nextChecks = [...load<WeeklyCookingCheck[]>(CHECKS_KEY, [])];
        for (const { check, index } of removedChecks) {
          if (!nextChecks.some(c => c.id === check.id)) {
            nextChecks.splice(Math.min(index, nextChecks.length), 0, check);
          }
        }
        persistChecks(nextChecks);
      },
      onDelete: () => appendAudit(
        unsignedSignOff(recorder), 'cooking', removedMethod.id, 'delete',
        `Cooking method deleted: ${detail}`,
      ),
      onUndo: () => appendAudit(
        unsignedSignOff(recorder), 'cooking', removedMethod.id, 'create',
        `Cooking method restored (undo delete): ${detail}`,
      ),
    });
  };

  const saveCheck = () => {
    if (!checkForm.dishId || !checkForm.temperature.trim()) return;
    const timeMinutes = holdMinutesFor(checkForm.holdKey);
    if (editing?.kind === 'check') {
      if (staffRestricted()) return;
      const original = checks.find(c => c.id === editing.id);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, { ...checkForm, timeMinutes }, recorder);
      if (!persistChecks(replaceRecordById(checks, edited))) {
        toast.error('Weekly check could not be saved — device storage may be full.');
        return;
      }
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'cooking', edited.id, 'edit',
        `Weekly cooking check edited (${getDishName(edited.dishId)}): ${recordEditDiff(original, edited)}`);
      toast.success('Weekly check saved');
      setEditing(null);
      setShowSheet(false);
      return;
    }
    persistChecks([{ ...checkForm, timeMinutes, id: crypto.randomUUID(), recorder }, ...checks]);
    setShowSheet(false);
  };

  const deleteCheck = (id: string) => {
    if (staffRestricted()) return;
    const check = checks.find(c => c.id === id);
    const dishName = check ? methods.find(m => m.id === check.dishId)?.dishName : undefined;
    deleteListItemWithUndo({
      label: dishName ? `Weekly check for ${dishName}` : 'Weekly check',
      id,
      getItems: () => load<WeeklyCookingCheck[]>(CHECKS_KEY, []),
      persist: persistChecks,
      onDelete: (removed) => appendAudit(
        unsignedSignOff(recorder), 'cooking', removed.id, 'delete',
        `Weekly cooking check deleted: ${dishName ?? 'unknown dish'} (${removed.date}, ${removed.temperature}°C, recorded by ${removed.recorder || 'not recorded'})`,
      ),
      onUndo: (removed) => appendAudit(
        unsignedSignOff(recorder), 'cooking', removed.id, 'create',
        `Weekly cooking check restored (undo delete): ${dishName ?? 'unknown dish'} (${removed.date}, ${removed.temperature}°C, recorded by ${removed.recorder || 'not recorded'})`,
      ),
    });
  };

  const getDishName = (id: string) => methods.find(m => m.id === id)?.dishName || 'Unknown';
  const provenMethods = methods.filter(isProven);

  const exportPDF = async () => {
    const { jsPDF, autoTable } = await loadPdfTools();
    const doc = new jsPDF();
    addPdfTitle(doc, 'Cooking Process Validation (CAR 4)');

    autoTable(doc, {
      startY: 34,
      head: [['Dish', 'Method', 'Consecutive qualifying', 'Proven Date']],
      body: methods.map(m => [
        m.dishName,
        m.method || '—',
        `${qualifying(m)}/3 consecutive qualifying`,
        isProven(m) && m.provenDate ? format(new Date(m.provenDate), 'dd MMM yyyy') : isProven(m) ? 'Proven' : 'Not yet',
      ]),
      styles: { fontSize: 8 },
      headStyles: TABLE_HEAD_STYLE,
    });

    const methodsTableEnd = lastAutoTableY(doc, 60);

    if (methods.some(m => m.attempts.length > 0)) {
      doc.setFontSize(12);
      doc.text('Proving Attempts', 14, methodsTableEnd + 10);

      const attemptRows: string[][] = [];
      methods.forEach(m => {
        m.attempts.forEach((a, i) => {
          attemptRows.push([m.dishName, `#${i + 1}`, a.date ? format(new Date(a.date), 'dd MMM yyyy') : '—', `${a.finalTemp}°C`, `${a.timeMinutes} min`, a.isProvingRecord === false ? 'Trial — not counted, resets streak' : cookingAttemptQualifies(a) ? 'Qualifying' : 'Does not qualify — resets streak', a.recorder, a.notes || '—']);
        });
      });

      autoTable(doc, {
        startY: methodsTableEnd + 14,
        head: [['Dish', 'Attempt', 'Date', 'Final Temp', 'Time', 'Result', 'Recorder', 'Notes']],
        body: attemptRows,
        styles: { fontSize: 7 },
        headStyles: TABLE_HEAD_STYLE,
      });
    }

    if (checks.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.text('Weekly Validation Checks', 14, 20);

      autoTable(doc, {
        startY: 26,
        head: [['Dish', 'Date', 'Temperature', 'Result', 'Recorder', 'Notes']],
        body: checks.map(c => [
          getDishName(c.dishId),
          c.date ? format(new Date(c.date), 'dd MMM yyyy') : '—',
          `${c.temperature}°C`,
          weeklyCookingCheckStatus(c) === 'pass' ? 'Pass' : weeklyCookingCheckStatus(c) === 'fail' ? 'Fail' : 'Incomplete',
          c.recorder,
          c.notes || '—',
        ]),
        styles: { fontSize: 8 },
        headStyles: TABLE_HEAD_STYLE,
      });
    }

    doc.save(`cooking-validation-${format(new Date(), 'yyyy-MM-dd')}.pdf`);
  };

  return (
    <div className="space-y-4 content-area px-4 p-4 pb-24">

      <div className="flex gap-2">
        <button type="button" onClick={() => setActiveTab('prove')}
          className="flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all"
          style={activeTab === 'prove' ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}>
          <Flame size={16} /> Prove Method
        </button>
        <button type="button" onClick={() => setActiveTab('weekly')}
          className="flex-1 min-h-[44px] px-4 py-3 rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-all"
          style={activeTab === 'weekly' ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}>
          <CalendarDays size={16} /> Weekly Checks
        </button>
      </div>

      {activeTab === 'prove' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Prove each cooking method with 3 consecutive qualifying proving records ({COOKING_TIERS_LABEL}; a failed or trial batch restarts the count), then validate weekly.
            </p>
            {methods.length > 0 && (
              <button type="button" onClick={exportPDF}
                className="btn-outline min-h-[36px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0"
                title="Export cooking validation as PDF">
                <FileText size={14} /> Export PDF
              </button>
            )}
          </div>
          {methods.length === 0 ? (
            <div className="card rounded-2xl p-8 text-center shadow-sm" style={{ color: 'var(--text)' }}>
              <Flame size={32} className="mx-auto mb-2 opacity-30" />
              <p className="font-medium" style={{ color: 'var(--text-muted)' }}>No cooking methods added yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Tap + to add a dish to validate</p>
            </div>
          ) : (
            methods.map(m => {
              const proven = isProven(m);
              const isExpanded = expandedId === m.id;
              return (
                <div key={m.id} className="card rounded-2xl overflow-hidden shadow-sm">
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : m.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{ background: proven ? 'rgba(52,211,153,0.15)' : 'rgba(245,158,11,0.15)' }}>
                          {proven ? <CheckCircle2 size={16} className="text-green-500" /> : <Flame size={16} className="text-amber-500" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-sm truncate" style={{ color: 'var(--text)' }}>{m.dishName}</p>
                            {proven && (
                              <span className="text-xs font-bold px-2 py-0.5 rounded-full badge-success shrink-0">PROVEN</span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5">
                            {m.method && <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{m.method}</p>}
                            <ProgressDots count={Math.min(qualifying(m), 3)} />
                          </div>
                        </div>
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp size={18} style={{ color: 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-faint)' }} />}
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-3" style={{ borderTop: '1px solid var(--border)' }}>
                      <DetailRow label="Method" value={m.method} icon={<FileText size={13} />} />
                      {proven && m.provenDate && <DetailRow label="Proven Date" value={format(new Date(m.provenDate), 'dd MMM yyyy')} icon={<CheckCircle2 size={13} className="text-green-500" />} />}

                      {m.attempts.length > 0 && (
                        <div className="space-y-2 mt-2">
                          <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--navy)' }}>Attempts</p>
                          {m.attempts.map((a, i) => (
                            <div key={i} className="rounded-xl p-3 space-y-1" style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}>
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold" style={{ color: 'var(--navy)' }}>Attempt #{i + 1}</span>
                                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.date ? format(new Date(a.date), 'dd MMM yyyy') : '—'}</span>
                              </div>
                              <DetailRow label="Final Temp" value={`${a.finalTemp}°C`} icon={<Thermometer size={13} />} />
                              <DetailRow
                                label="Core held for"
                                value={
                                  a.holdKey === '3m'
                                    ? '3 minutes'
                                    : a.holdKey === '15m'
                                      ? '15 minutes'
                                      : a.holdKey === '1m'
                                        ? '1 minute (legacy)'
                                        : a.holdKey === '2m'
                                          ? '2 minutes (legacy)'
                                          : a.holdKey === '10m'
                                            ? '10 minutes (legacy)'
                                            : a.holdKey === '30s'
                                              ? '30 seconds'
                                              : `${a.timeMinutes} min`
                                }
                                icon={<Clock size={13} />}
                              />
                              <DetailRow
                                label="Result"
                                value={a.isProvingRecord === false ? 'Trial — not counted, resets streak' : cookingAttemptQualifies(a) ? 'Qualifying proving record' : 'Does not qualify (below MPI tier) — resets streak'}
                                icon={<FileText size={13} />}
                              />
                              <DetailRow label="Recorder" value={a.recorder} icon={<User size={13} />} />
                              {a.notes && <DetailRow label="Notes" value={a.notes} icon={<StickyNote size={13} />} />}
                              {editedLabel(a) && <p className="text-xs" style={{ color: 'var(--text-faint)' }}>{editedLabel(a)}</p>}
                              {!restricted && (
                                <button type="button" onClick={() => openEditAttempt(m, i)}
                                  className="min-h-[44px] px-3 rounded-xl btn-outline flex items-center gap-2 text-sm font-medium">
                                  <Pencil size={14} /> Edit attempt
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex gap-2 mt-3 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                        <button type="button" onClick={() => openAddAttempt(m.id)}
                          className="flex-1 min-h-[44px] px-4 rounded-xl btn-outline flex items-center justify-center gap-2 text-sm font-medium">
                          <Thermometer size={14} /> Record Attempt
                        </button>
                        {!restricted && (
                          <button type="button" onClick={() => openEditDish(m)}
                            className="min-h-[44px] px-4 rounded-xl btn-outline flex items-center justify-center gap-2 text-sm font-medium">
                            <Pencil size={14} /> Edit
                          </button>
                        )}
                        {!restricted && (
<button type="button" onClick={() => deleteMethod(m.id)}
                          className="min-h-[44px] px-4 rounded-xl text-red-500 hover-danger flex items-center justify-center gap-2 text-sm font-medium">
                          <Trash2 size={14} /> Delete
                        </button>
)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'weekly' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Once a cooking method is proven, validate it weekly to ensure continued compliance.
            </p>
            {checks.length > 0 && (
              <button type="button" onClick={exportPDF}
                className="btn-outline min-h-[36px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0"
                title="Export cooking validation as PDF">
                <FileText size={14} /> Export PDF
              </button>
            )}
          </div>
          {checks.length === 0 ? (
            <div className="card rounded-2xl p-8 text-center shadow-sm" style={{ color: 'var(--text)' }}>
              <CalendarDays size={32} className="mx-auto mb-2 opacity-30" />
              <p className="font-medium" style={{ color: 'var(--text-muted)' }}>No weekly checks recorded yet</p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Tap + to record a weekly validation check</p>
            </div>
          ) : (
            checks.map(c => {
              const status = weeklyCookingCheckStatus(c);
              const isExpanded = expandedId === c.id;
              return (
                <div key={c.id} className="card rounded-2xl overflow-hidden shadow-sm">
                  <button type="button" onClick={() => setExpandedId(isExpanded ? null : c.id)}
                    className="w-full flex items-center justify-between min-h-[44px] px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: status === 'pass' ? 'rgba(52,211,153,0.15)' : status === 'fail' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)' }}>
                          <Thermometer size={16} className={status === 'pass' ? 'text-green-500' : status === 'fail' ? 'text-red-500' : 'text-amber-500'} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate" style={{ color: 'var(--text)' }}>{getDishName(c.dishId)}</p>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {c.date ? format(new Date(c.date), 'EEE dd MMM yyyy') : '—'}
                            <span> · {c.temperature}°C</span>
                            <span> · {status === 'pass' ? 'Pass' : status === 'fail' ? 'Fail' : 'Incomplete'}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp size={18} style={{ color: 'var(--text-faint)' }} /> : <ChevronDown size={18} style={{ color: 'var(--text-faint)' }} />}
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
                      <DetailRow label="Dish" value={getDishName(c.dishId)} icon={<Flame size={13} />} />
                      <DetailRow label="Temperature" value={`${c.temperature}°C`} icon={<Thermometer size={13} />} />
                      <DetailRow label="Recorder" value={c.recorder} icon={<User size={13} />} />
                      {c.notes && <DetailRow label="Notes" value={c.notes} icon={<StickyNote size={13} />} />}
                      {editedLabel(c) && <p className="text-xs" style={{ color: 'var(--text-faint)' }}>{editedLabel(c)}</p>}
                      <div className="flex justify-end gap-2 mt-3 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                        {!restricted && (
                          <button type="button" onClick={() => openEditCheck(c)}
                            className="min-h-[44px] px-4 rounded-xl btn-outline flex items-center justify-center gap-2 text-sm font-medium">
                            <Pencil size={14} /> Edit
                          </button>
                        )}
                        {!restricted && (
<button type="button" onClick={() => deleteCheck(c.id)}
                          className="min-h-[44px] px-4 rounded-xl text-red-500 hover-danger flex items-center justify-center gap-2 text-sm font-medium">
                          <Trash2 size={14} /> Delete
                        </button>
)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      <button type="button" onClick={activeTab === 'prove' ? openAddDish : openAddCheck}
        className="fab" aria-label={activeTab === 'prove' ? 'Add cooking method' : 'Add weekly check'}>
        <Plus className="w-7 h-7" />
      </button>

      {showSheet && sheetMode === 'addDish' && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet p-6" {...sheetProps} aria-label={editing?.kind === 'dish' ? 'Edit cooking method' : 'Add cooking method'}>
            <div className="sheet-handle" />
            <h3 className="text-lg font-semibold mb-4" style={{ color: 'var(--text)' }}>{editing?.kind === 'dish' ? 'Edit Cooking Method' : 'Add Cooking Method'}</h3>
            <div className="space-y-3">
              <InputField label="Dish Name *" value={methodForm.dishName} onChange={v => setMethodForm({ ...methodForm, dishName: v })} placeholder="e.g. Sausage Rolls, Sausages" />
              <AreaField label="Cooking Method" value={methodForm.method} onChange={v => setMethodForm({ ...methodForm, method: v })} placeholder="e.g. Bake at 180°C for 25 min, internal temp ≥75°C" />
            </div>
            <div className="flex gap-2 justify-end mt-6">
              <button type="button" onClick={() => setShowSheet(false)} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel</button>
              <button type="button" onClick={saveDish} disabled={!methodForm.dishName.trim()}
                className="btn-primary min-h-[44px] px-4 rounded-xl text-sm disabled:opacity-40">{editing?.kind === 'dish' ? 'Save Changes' : 'Add Dish'}</button>
            </div>
          </div>
        </>
      )}

      {showSheet && sheetMode === 'addAttempt' && (() => {
        const targetMethod = methods.find(m => m.id === attemptTargetId);
        const doneCount = targetMethod ? cookingQualifyingCount(targetMethod.attempts) : 0;
        const provingLabel = `${Math.min(doneCount, 3)} of 3 Qualifying Proving Records Completed`;
        const tempChoices = Array.from({ length: 21 }, (_, i) => String(65 + i));
        const canDone = Boolean(attemptForm.finalTemp.trim() && attemptForm.holdKey);
        return (
          <>
            <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
            <div className="sheet p-0 flex flex-col max-h-[min(92vh,800px)] overflow-hidden" {...sheetProps} aria-label="Record cooking attempt">
              <div className="sheet-handle shrink-0" />
              <div className="px-5 pt-2 pb-3 flex items-start gap-2 border-b shrink-0" style={{ borderColor: 'var(--border)' }}>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold leading-tight" style={{ color: 'var(--text)' }}>
                    {targetMethod?.dishName || 'Dish'} – {provingLabel}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                      <AlertTriangle size={12} /> Requires proving
                    </span>
                  </div>
                </div>
                <button type="button" onClick={() => setShowSheet(false)} className="p-2 rounded-lg shrink-0" style={{ color: 'var(--text-faint)' }} aria-label="Close">
                  <X size={20} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                <p className="text-sm italic leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {targetMethod?.method?.trim()
                    || `Bake or cook until golden and fully cooked. Check the internal temperature in the centre/thickest part using a calibrated probe thermometer. Qualifying tiers: ${COOKING_TIERS_LABEL}. Below 65°C, continue cooking and recheck before serving or display.`}
                </p>

                <div>
                  <p className="text-sm font-semibold mb-2" style={{ color: 'var(--text)' }}>Is this a proving record?</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAttemptForm({ ...attemptForm, isProvingRecord: true })}
                      className="min-h-[44px] px-5 rounded-xl text-sm font-semibold border-2 transition-all"
                      style={
                        attemptForm.isProvingRecord !== false
                          ? { borderColor: '#2563eb', color: '#2563eb', background: 'rgba(37,99,235,0.08)' }
                          : { borderColor: 'var(--border)', color: 'var(--text-muted)' }
                      }
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttemptForm({ ...attemptForm, isProvingRecord: false })}
                      className="min-h-[44px] px-5 rounded-xl text-sm font-semibold border-2 transition-all"
                      style={
                        attemptForm.isProvingRecord === false
                          ? { borderColor: '#2563eb', color: '#2563eb', background: 'rgba(37,99,235,0.08)' }
                          : { borderColor: 'var(--border)', color: 'var(--text-muted)' }
                      }
                    >
                      No
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-sm font-medium mb-2" style={{ color: 'var(--text)' }}>Temperature</p>
                  <div className="flex items-stretch gap-2">
                    <div
                      className="flex-1 overflow-x-auto flex gap-1.5 pb-2 snap-x snap-mandatory rounded-xl px-1"
                      style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}
                    >
                      {tempChoices.map((t) => {
                        const active = attemptForm.finalTemp === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setAttemptForm({ ...attemptForm, finalTemp: t })}
                            className="snap-center shrink-0 min-w-[44px] min-h-[44px] rounded-lg text-sm font-semibold transition-all"
                            style={
                              active
                                ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                                : { color: 'var(--text-muted)', background: 'var(--bg-card)' }
                            }
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1 min-w-[72px] rounded-xl px-2 border" style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={attemptForm.finalTemp}
                        onChange={(e) => setAttemptForm({ ...attemptForm, finalTemp: e.target.value })}
                        className="w-full bg-transparent text-sm font-semibold outline-none min-w-0 py-2"
                        style={{ color: 'var(--text)' }}
                        placeholder="—"
                      />
                      <span className="text-xs opacity-50">°C</span>
                    </div>
                  </div>
                </div>

                <div>
                  <p className="text-sm font-medium mb-2" style={{ color: 'var(--text)' }}>
                    Enter the time the core temperature held for
                  </p>
                  <div className="space-y-2">
                    {HOLD_OPTIONS.map((o) => (
                      <label key={o.key} className="flex items-center gap-3 cursor-pointer min-h-[44px]">
                        <input
                          type="radio"
                          name="holdKey"
                          checked={attemptForm.holdKey === o.key}
                          onChange={() => setAttemptForm({ ...attemptForm, holdKey: o.key })}
                          className="w-4 h-4 accent-[#2563eb]"
                        />
                        <span className="text-sm" style={{ color: 'var(--text)' }}>{o.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <InputField label="Date" value={attemptForm.date} onChange={v => setAttemptForm({ ...attemptForm, date: v })} type="date" />
                <InputField label="Recorded By" value={attemptForm.recorder} onChange={v => setAttemptForm({ ...attemptForm, recorder: v })} placeholder="Name" />
                <AreaField label="Notes (optional)" value={attemptForm.notes} onChange={v => setAttemptForm({ ...attemptForm, notes: v })} placeholder="Any observations..." />
              </div>
              <div className="px-5 py-4 border-t flex justify-end shrink-0" style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  onClick={saveAttempt}
                  disabled={!canDone}
                  className="min-h-[48px] px-8 rounded-xl text-sm font-bold disabled:opacity-40"
                  style={
                    canDone
                      ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                      : { background: 'var(--border)', color: 'var(--text-faint)' }
                  }
                >
                  Done
                </button>
              </div>
            </div>
          </>
        );
      })()}

      {showSheet && sheetMode === 'addCheck' && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet p-6" {...sheetProps} aria-label="Record weekly cooking check">
            <div className="sheet-handle" />
            <h3 className="text-lg font-semibold mb-4" style={{ color: 'var(--text)' }}>Record Weekly Check</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>Dish (proven methods only) *</label>
                <select value={checkForm.dishId} onChange={e => setCheckForm({ ...checkForm, dishId: e.target.value })}
                  title="Select dish"
                  className="glass-input w-full min-h-[44px] px-4 rounded-xl" style={{ color: 'var(--text)' }}>
                  <option value="">Select dish</option>
                  {(checkForm.dishId && !provenMethods.some(m => m.id === checkForm.dishId) ? [...provenMethods, ...methods.filter(m => m.id === checkForm.dishId)] : provenMethods).map(m => <option key={m.id} value={m.id}>{m.dishName}</option>)}
                </select>
                {provenMethods.length === 0 && (
                  <p className="text-xs mt-1 text-amber-500">Prove a cooking method first (3 consecutive qualifying proving records)</p>
                )}
              </div>
              <InputField label="Date" value={checkForm.date} onChange={v => setCheckForm({ ...checkForm, date: v })} type="date" />
              <InputField label="Internal Temperature (°C) *" value={checkForm.temperature} onChange={v => setCheckForm({ ...checkForm, temperature: v })} type="number" placeholder="e.g. 75" inputMode="decimal" />
              <div>
                <p className="text-sm font-medium mb-2" style={{ color: 'var(--text)' }}>Core held for *</p>
                <div className="space-y-2">
                  {HOLD_OPTIONS.map((o) => (
                    <label key={o.key} className="flex items-center gap-3 cursor-pointer min-h-[44px]">
                      <input type="radio" name="weeklyHoldKey" checked={checkForm.holdKey === o.key}
                        onChange={() => setCheckForm({ ...checkForm, holdKey: o.key })} className="w-4 h-4 accent-[#2563eb]" />
                      <span className="text-sm" style={{ color: 'var(--text)' }}>{o.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <InputField label="Recorded By" value={checkForm.recorder} onChange={v => setCheckForm({ ...checkForm, recorder: v })} placeholder="Name" />
              <AreaField label="Notes" value={checkForm.notes} onChange={v => setCheckForm({ ...checkForm, notes: v })} placeholder="Any observations..." />
            </div>
            <div className="flex gap-2 justify-end mt-6">
              <button type="button" onClick={() => setShowSheet(false)} className="btn-outline min-h-[44px] px-4 rounded-xl text-sm">Cancel</button>
              <button type="button" onClick={saveCheck} disabled={!checkForm.dishId || !checkForm.temperature.trim()}
                className="btn-primary min-h-[44px] px-4 rounded-xl text-sm disabled:opacity-40">{editing?.kind === 'check' ? 'Save Changes' : 'Save Check'}</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
