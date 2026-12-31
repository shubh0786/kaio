import { useState, useId } from 'react';
import { load, save } from '../lib/storage';
import { Plus, Trash2, Users, BookOpen, Thermometer, ChevronRight, Grid, FileDown, Check, X, Star, GraduationCap, ClipboardList, Pencil } from 'lucide-react';
import { format } from 'date-fns';
import { loadPdfTools, addPdfTitle, TABLE_HEAD_STYLE, lastAutoTableY } from '../lib/exportPdf';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { hasPinFor, pinSessionSignOff, removeStaffPin, unsignedSignOff } from '../lib/pinAuth';
import { toast } from '../lib/toast';
import TrainingQuizzes, { WorkReadyCard } from './TrainingQuizzes';
import TrainingAssignments from './TrainingAssignments';
import type { QuizAttempt } from '../lib/trainingQuizzes';
import { useSheetA11y } from './useSheetA11y';
import { staffRestricted } from '../lib/roles';
import { validateSicknessRecord, validateTrainingRecord } from '../lib/mpiRecords';
import { applyRecordEdit, editedLabel, recordEditDiff, replaceRecordById, type EditedMeta } from '../lib/recordEdit';

const TFCP_TOPICS = [
  'Temperature control (fridge/chiller)',
  'Cooking poultry & minced meat',
  'Cooling and freezing',
  'Reheating food',
  'Food allergen management',
  'Thermometer calibration',
  'Suppliers and receiving goods',
  'Cleaning and sanitising',
  'Personal hygiene',
  'Health and sickness',
  'Food storage and stock rotation',
  'Cross contamination prevention',
  'Complaint handling',
];

interface StaffMember extends EditedMeta {
  id: string;
  name: string;
  position: string;
  startDate: string;
  email: string;
  phone: string;
  isManager?: boolean;
}

interface TrainingRecord extends EditedMeta {
  id: string;
  staffId: string;
  staffName: string;
  topic: string;
  /** Legacy names for the two signatures; mirrored on every new save. */
  employeeSigned: string;
  supervisorSigned: string;
  /** Trainee signature (person trained). Absent on legacy records. */
  traineeSignature?: string;
  /** Trainer signature (person who trained/verified). Absent on legacy. */
  trainerSignature?: string;
  date: string;
  competent: boolean;
}

interface SicknessRecord extends EditedMeta {
  id: string;
  name: string;
  symptoms: string;
  date: string;
  actionTaken: string;
  /** Date returned/cleared to work; '' or absent = not back yet. */
  returnDate?: string;
}

type Tab = 'staff' | 'assignments' | 'training' | 'quizzes' | 'sickness' | 'matrix';

const STAFF_KEY = STORAGE_KEYS.staffList;
const TRAINING_KEY = STORAGE_KEYS.trainingRecords;
const SICKNESS_KEY = STORAGE_KEYS.sicknessLog;

export default function StaffTraining({
  recorder,
  auditMode = false,
  onLeaveAudit,
  venueTitle,
}: {
  recorder: string;
  auditMode?: boolean;
  onLeaveAudit?: () => void;
  venueTitle?: string;
}) {
  const [tab, setTab] = useState<Tab>(() => {
    // Today cards deep-link here via a one-shot session flag.
    try {
      if (sessionStorage.getItem('kaio-open-staff-tab') === 'assignments') {
        return 'assignments';
      }
    } catch { /* session storage unavailable */ }
    return 'staff';
  });
  const [staff, setStaff] = useState<StaffMember[]>(() => load(STAFF_KEY, []));
  const [training, setTraining] = useState<TrainingRecord[]>(() => {
    const raw = load<TrainingRecord[]>(TRAINING_KEY, []);
    return raw.map((t) => ({ ...t, competent: t.competent ?? true }));
  });
  const [sickness, setSickness] = useState<SicknessRecord[]>(() => load(SICKNESS_KEY, []));
  const [showSheet, setShowSheet] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
  const detailSheetProps = useSheetA11y(detailId !== null, () => setDetailId(null));

  const [staffForm, setStaffForm] = useState({
    name: '', position: '', startDate: format(new Date(), 'yyyy-MM-dd'), email: '', phone: '', isManager: false,
  });
  const [trainingForm, setTrainingForm] = useState({ staffId: '', topic: '', customTopic: '', traineeSignature: '', trainerSignature: '', date: format(new Date(), 'yyyy-MM-dd'), competent: true });
  const [sicknessForm, setSicknessForm] = useState({ name: '', symptoms: '', date: format(new Date(), 'yyyy-MM-dd'), actionTaken: '', returnDate: '' });
  const [formError, setFormError] = useState('');

  const openEditStaff = (member: StaffMember) => {
    setEditingId(member.id);
    setStaffForm({
      name: member.name, position: member.position ?? '', startDate: member.startDate ?? '',
      email: member.email ?? '', phone: member.phone ?? '', isManager: !!member.isManager,
    });
    setFormError('');
    setDetailId(null);
    setShowSheet(true);
  };

  const openEditTraining = (record: TrainingRecord) => {
    setEditingId(record.id);
    const knownTopic = TFCP_TOPICS.includes(record.topic);
    setTrainingForm({
      staffId: record.staffId,
      topic: knownTopic ? record.topic : '__other__',
      customTopic: knownTopic ? '' : record.topic,
      traineeSignature: record.traineeSignature || record.employeeSigned || '',
      trainerSignature: record.trainerSignature || record.supervisorSigned || '',
      date: record.date,
      competent: record.competent ?? true,
    });
    setFormError('');
    setShowSheet(true);
  };

  const openEditSickness = (record: SicknessRecord) => {
    setEditingId(record.id);
    setSicknessForm({
      name: record.name, symptoms: record.symptoms, date: record.date,
      actionTaken: record.actionTaken ?? '', returnDate: record.returnDate ?? '',
    });
    setFormError('');
    setShowSheet(true);
  };

  const openSheet = () => {
    setEditingId(null);
    if (tab === 'staff') setStaffForm({ name: '', position: '', startDate: format(new Date(), 'yyyy-MM-dd'), email: '', phone: '', isManager: false });
    if (tab === 'training') setTrainingForm({ staffId: staff[0]?.id || '', topic: '', customTopic: '', traineeSignature: '', trainerSignature: '', date: format(new Date(), 'yyyy-MM-dd'), competent: true });
    if (tab === 'sickness') setSicknessForm({ name: '', symptoms: '', date: format(new Date(), 'yyyy-MM-dd'), actionTaken: '', returnDate: '' });
    setFormError('');
    setShowSheet(true);
  };

  const addStaff = () => {
    if (!staffForm.name.trim()) return;
    if (editingId) {
      const original = staff.find((m) => m.id === editingId);
      if (!original) { setShowSheet(false); return; }
      // isManager:false must clear a previous manager flag, so the patch
      // carries it explicitly; role revalidation then locks any live
      // session whose role no longer matches (demotion is immediate).
      const edited = applyRecordEdit(original, {
        ...staffForm, name: staffForm.name.trim(),
        isManager: staffForm.isManager ? true : undefined,
      }, recorder);
      const updated = replaceRecordById(staff, edited);
      if (!save(STAFF_KEY, updated)) {
        toast.error('Staff member could not be saved — device storage may be full.');
        return;
      }
      setStaff(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'staff', edited.id, 'edit',
        `Staff member edited: ${recordEditDiff(original, edited, { redact: ['email', 'phone'] })}`);
      toast.success(`${edited.name} saved`);
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    const entry: StaffMember = { id: crypto.randomUUID(), ...staffForm, isManager: staffForm.isManager || undefined };
    const updated = [entry, ...staff];
    setStaff(updated);
    save(STAFF_KEY, updated);
    setShowSheet(false);
  };

  const deleteStaff = (id: string) => {
    const name = staff.find((s) => s.id === id)?.name ?? 'this staff member';
    const hadPin = hasPinFor(id);
    if (!confirm(`Delete ${name}? Their training records will stay on file.${hadPin ? ' Their PIN will be removed so it can no longer sign records.' : ''}`)) return;
    // Capture sign-off before PIN removal ends that person's session (M3).
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    // Remove the PIN first, fail closed: if that write fails, the staff
    // member is not deleted either, so no orphan PIN is left signing.
    if (hadPin && !removeStaffPin(id)) {
      appendAudit(signOff, 'training', id, 'delete',
        `Staff deletion stopped: PIN for ${name} could not be removed (storage may be full), so ${name} was not deleted.`);
      toast.error(`Could not remove ${name}’s PIN (device storage may be full), so they were not deleted. Free up space and try again.`);
      return;
    }
    const updated = staff.filter((s) => s.id !== id);
    if (!save(STAFF_KEY, updated)) {
      appendAudit(signOff, 'training', id, 'delete',
        `Staff deletion failed to save for ${name}${hadPin ? '; their PIN was removed' : ''}.`);
      toast.error(hadPin
        ? `${name} could not be deleted (device storage may be full), but their PIN was removed. Free up space and try again.`
        : `${name} could not be deleted (device storage may be full). Free up space and try again.`);
      return;
    }
    setStaff(updated);
    appendAudit(signOff, 'training', id, 'delete',
      `Staff member deleted: ${name}.${hadPin ? ' Their PIN was removed.' : ' No PIN was set.'} Training records kept.`);
    setDetailId(null);
  };

  const addTraining = () => {
    const resolvedTopic = trainingForm.topic === '__other__' ? trainingForm.customTopic.trim() : trainingForm.topic;
    const error = validateTrainingRecord({
      staffId: trainingForm.staffId, topic: resolvedTopic, date: trainingForm.date,
      traineeSignature: trainingForm.traineeSignature,
      trainerSignature: trainingForm.trainerSignature,
    });
    if (error) { setFormError(error); return; }
    setFormError('');
    const staffMember = staff.find((s) => s.id === trainingForm.staffId);
    const traineeSignature = trainingForm.traineeSignature.trim();
    const trainerSignature = trainingForm.trainerSignature.trim();
    const entry: TrainingRecord = {
      id: crypto.randomUUID(),
      staffId: trainingForm.staffId,
      staffName: staffMember?.name || '',
      topic: resolvedTopic,
      employeeSigned: traineeSignature,
      supervisorSigned: trainerSignature,
      traineeSignature,
      trainerSignature,
      date: trainingForm.date,
      competent: trainingForm.competent,
    };
    if (editingId) {
      const original = training.find((t) => t.id === editingId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, {
        staffId: entry.staffId,
        // Keep the historical name snapshot if the person left the list.
        staffName: entry.staffName || original.staffName,
        topic: entry.topic,
        employeeSigned: entry.employeeSigned,
        supervisorSigned: entry.supervisorSigned,
        traineeSignature: entry.traineeSignature,
        trainerSignature: entry.trainerSignature,
        date: entry.date,
        competent: entry.competent,
      }, recorder);
      const updated = replaceRecordById(training, edited);
      if (!save(TRAINING_KEY, updated)) {
        setFormError('Not saved — device storage could not be written. Free up space and tap Save again.');
        return;
      }
      setTraining(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'training', edited.id, 'edit',
        `Training record edited: ${recordEditDiff(original, edited)}`);
      toast.success('Training record saved');
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    const updated = [entry, ...training];
    setTraining(updated);
    save(TRAINING_KEY, updated);
    setShowSheet(false);
  };

  // Quiz pass -> competent training record (once per topic), so the matrix,
  // Work Ready score and verification pack all pick it up.
  const recordQuizPass = (attempt: QuizAttempt) => {
    const already = training.some(
      (t) => t.staffId === attempt.staffId && t.topic === attempt.topic && t.competent,
    );
    if (already) return;
    const entry: TrainingRecord = {
      id: crypto.randomUUID(),
      staffId: attempt.staffId,
      staffName: attempt.staffName,
      topic: attempt.topic,
      employeeSigned: attempt.staffName,
      supervisorSigned: recorder,
      traineeSignature: attempt.staffName,
      trainerSignature: recorder,
      date: attempt.date,
      competent: true,
    };
    const updated = [entry, ...training];
    setTraining(updated);
    save(TRAINING_KEY, updated);
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    appendAudit(signOff, 'training', entry.id, 'create',
      `Training quiz passed: ${attempt.topic} — ${attempt.staffName} (${attempt.correct}/${attempt.total})`);
  };

  const deleteTraining = (id: string) => {
    const topic = training.find((t) => t.id === id)?.topic ?? 'training';
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    deleteListItemWithUndo({
      label: `Training record (${topic})`,
      id,
      getItems: () => load<TrainingRecord[]>(TRAINING_KEY, []).map((t) => ({ ...t, competent: t.competent ?? true })),
      persist: (next) => { setTraining(next); save(TRAINING_KEY, next); },
      onDelete: (removed) => appendAudit(signOff, 'training', removed.id, 'delete',
        `Training record deleted: ${removed.topic} — ${removed.staffName} ${removed.date}`),
      onUndo: (removed) => appendAudit(signOff, 'training', removed.id, 'create',
        `Training record restored (undo delete): ${removed.topic} — ${removed.staffName} ${removed.date}`),
    });
  };

  const addSickness = () => {
    const error = validateSicknessRecord(sicknessForm);
    if (error) { setFormError(error); return; }
    setFormError('');
    if (editingId) {
      const original = sickness.find((r) => r.id === editingId);
      if (!original) { setShowSheet(false); return; }
      const edited = applyRecordEdit(original, { ...sicknessForm, name: sicknessForm.name.trim() }, recorder);
      const updated = replaceRecordById(sickness, edited);
      if (!save(SICKNESS_KEY, updated)) {
        setFormError('Not saved — device storage could not be written. Free up space and tap Save again.');
        return;
      }
      setSickness(updated);
      appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'sickness', edited.id, 'edit',
        `Sickness record edited: ${recordEditDiff(original, edited)}`);
      toast.success('Sickness record saved');
      setEditingId(null);
      setShowSheet(false);
      return;
    }
    const entry: SicknessRecord = { id: crypto.randomUUID(), ...sicknessForm, name: sicknessForm.name.trim() };
    const updated = [entry, ...sickness];
    setSickness(updated);
    save(SICKNESS_KEY, updated);
    setShowSheet(false);
  };

  const deleteSickness = (id: string) => {
    const name = sickness.find((s) => s.id === id)?.name ?? 'staff member';
    const signOff = pinSessionSignOff() ?? unsignedSignOff(recorder);
    deleteListItemWithUndo({
      label: `Sickness record (${name})`,
      id,
      getItems: () => load<SicknessRecord[]>(SICKNESS_KEY, []),
      persist: (next) => { setSickness(next); save(SICKNESS_KEY, next); },
      onDelete: (removed) => appendAudit(signOff, 'sickness', removed.id, 'delete',
        `Sickness record deleted: ${removed.name} ${removed.date} — ${removed.symptoms}`),
      onUndo: (removed) => appendAudit(signOff, 'sickness', removed.id, 'create',
        `Sickness record restored (undo delete): ${removed.name} ${removed.date} — ${removed.symptoms}`),
    });
  };

  const handleSubmit = () => {
    if (tab === 'staff') addStaff();
    else if (tab === 'training') addTraining();
    else if (tab === 'sickness') addSickness();
  };

  const exportPdf = async () => {
    const { jsPDF, autoTable } = await loadPdfTools();
    const doc = new jsPDF();
    addPdfTitle(doc, 'Staff Training Records', 20);
    doc.setFontSize(10);
    doc.text(`Generated: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`, 14, 28);

    let yPos = 36;

    staff.forEach((s) => {
      const records = training.filter((t) => t.staffId === s.id);
      if (records.length === 0) return;

      if (yPos > 250) {
        doc.addPage();
        yPos = 20;
      }

      doc.setFontSize(12);
      doc.text(`${s.name} — ${s.position}`, 14, yPos);
      yPos += 4;

      autoTable(doc, {
        startY: yPos,
        head: [['Topic', 'Date', 'Competent', 'Trainee Signature', 'Trainer Signature']],
        body: records.map((r) => [
          r.topic,
          r.date,
          r.competent ? 'Yes' : 'No',
          r.traineeSignature || r.employeeSigned || '—',
          r.trainerSignature || r.supervisorSigned || '—',
        ]),
        margin: { left: 14 },
        styles: { fontSize: 8 },
        headStyles: TABLE_HEAD_STYLE,
      });

      yPos = lastAutoTableY(doc, yPos + 10) + 10;
    });

    doc.save('training-records.pdf');
  };

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: 'staff', label: 'Staff', icon: <Users size={16} /> },
    { key: 'assignments', label: 'Assignments', icon: <ClipboardList size={16} /> },
    { key: 'training', label: 'Training', icon: <BookOpen size={16} /> },
    { key: 'quizzes', label: 'Quizzes', icon: <GraduationCap size={16} /> },
    { key: 'sickness', label: 'Sickness', icon: <Thermometer size={16} /> },
    { key: 'matrix', label: 'Matrix', icon: <Grid size={16} /> },
  ];

  const selectedStaff = detailId ? staff.find((s) => s.id === detailId) : null;

  const isTopicCompetent = (staffId: string, topic: string) =>
    training.some((t) => t.staffId === staffId && t.topic === topic && t.competent);

  const latestTraining = (staffId: string): TrainingRecord | null => {
    const rows = training.filter((t) => t.staffId === staffId);
    if (!rows.length) return null;
    return [...rows].sort((a, b) => b.date.localeCompare(a.date))[0];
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

  if (auditMode) {
    return (
      <div className="audit-shell min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom,0px))]" style={{ color: 'var(--text-secondary)' }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
          {venueTitle && <p className="text-xs font-semibold tracking-[0.18em] uppercase mb-4" style={{ color: 'var(--text-faint)' }}>{venueTitle}</p>}
          <div
            className="rounded-2xl border overflow-hidden p-4 md:p-6 shadow-lg"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <div className="flex flex-wrap items-center gap-3 mb-6 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={onLeaveAudit}
                className="max-w-full px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wide shrink-0 min-h-[44px] shadow-md"
                style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}
              >
                Return to main audit screen
              </button>
              <h1 className="flex-1 text-center text-lg font-bold min-w-0" style={{ color: 'var(--text)' }}>Staff Training</h1>
            </div>
            <div className="table-scroll -mx-1 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
              <table className="w-full text-sm border-collapse min-w-[640px]">
                <thead>
                  <tr style={{ background: 'var(--bg-alt)' }}>
                    <th className="text-left p-3 font-bold border-b" style={{ color: 'var(--text)', borderColor: 'var(--border)' }}>Name (* = Manager)</th>
                    <th className="text-center p-3 font-bold border-b w-28" style={{ color: 'var(--text)', borderColor: 'var(--border)' }}>Training Completed</th>
                    <th className="text-left p-3 font-bold border-b" style={{ color: 'var(--text)', borderColor: 'var(--border)' }}>Declaration</th>
                    <th className="text-right p-3 font-bold border-b" style={{ color: 'var(--text)', borderColor: 'var(--border)' }}>Verified by Manager On</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-6 text-center" style={{ color: 'var(--text-muted)' }}>No staff added yet. Add staff in the main Staff section.</td>
                    </tr>
                  )}
                  {staff.map((s, idx) => {
                    const lt = latestTraining(s.id);
                    const complete = !!lt?.competent;
                    const declDate = lt?.date ? format(new Date(lt.date), 'dd/MM/yyyy') : '—';
                    return (
                      <tr
                        key={s.id}
                        style={{
                          background: idx % 2 ? 'var(--bg-alt)' : 'var(--bg-card)',
                          borderBottom: '1px solid var(--border)',
                        }}
                      >
                        <td className="p-3 align-top">
                          <span className="font-semibold" style={{ color: 'var(--text)' }}>{s.name}</span>
                          {s.isManager && <Star className="inline w-4 h-4 ml-1 text-amber-500 fill-amber-400" aria-label="Manager" />}
                        </td>
                        <td className="p-3 text-center align-top">
                          {complete ? (
                            <span className="inline-flex w-8 h-8 rounded-full items-center justify-center text-white mx-auto shadow-sm" style={{ background: 'var(--navy)' }}>
                              <Check size={18} />
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-faint)' }}>—</span>
                          )}
                        </td>
                        <td className="p-3 align-top" style={{ color: 'var(--text-secondary)' }}>
                          I, {s.name}, declare that I have completed the above training on this day: {declDate}
                        </td>
                        <td className="p-3 text-right align-top" style={{ color: 'var(--text-muted)' }}>
                          {(lt?.trainerSignature || lt?.supervisorSigned)
                            ? `${lt.date ? format(new Date(lt.date), 'dd/MM/yyyy') : ''} by ${lt.trainerSignature || lt.supervisorSigned}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-8 text-[11px] font-medium tracking-wide" style={{ color: 'var(--text-faint)' }}>© {new Date().getFullYear()} Kaio</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 content-area px-4">
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
        <button
          onClick={exportPdf}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            minHeight: '44px',
            borderRadius: '12px',
            fontSize: '13px',
            fontWeight: 600,
            background: 'var(--navy)',
            color: 'var(--btn-primary-text)',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <FileDown size={16} /> Export PDF
        </button>
      </div>

      <WorkReadyCard staff={staff} training={training} />

      <div className="card rounded-2xl p-1.5 flex gap-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => { try { sessionStorage.removeItem('kaio-open-staff-tab'); } catch { /* ignore */ } setTab(t.key); }}
            className={`flex-1 min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 px-1 py-2.5 sm:py-3 rounded-xl text-[11px] sm:text-sm font-semibold transition-all ${
              tab === t.key ? 'shadow-md' : ''
            }`}
            style={tab === t.key ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' } : { color: 'var(--text-muted)' }}
          >
            {t.icon} <span className="truncate max-w-full">{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'staff' && (
        <div className="space-y-3">
          {staff.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No staff added yet</p>
            </div>
          )}
          {staff.map((s) => (
            <div
              key={s.id}
              onClick={() => setDetailId(s.id)}
              className="card rounded-2xl p-4 active:scale-[0.98] transition-transform cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                  <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>{s.position}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>Started {s.startDate}</p>
                </div>
                <ChevronRight size={20} className="shrink-0" style={{ color: 'var(--text-faint)' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'assignments' && (
        <TrainingAssignments
          staff={staff} training={training} recorder={recorder}
          onTrainingChange={(next) => { setTraining(next); save(TRAINING_KEY, next); }}
        />
      )}

      {tab === 'training' && (
        <div className="space-y-3">
          {training.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No training records yet</p>
            </div>
          )}
          {training.map((t) => (
            <div key={t.id} className="card rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{t.topic}</p>
                    {t.competent ? (
                      <Check size={18} style={{ color: '#22c55e', flexShrink: 0 }} />
                    ) : (
                      <X size={18} style={{ color: '#ef4444', flexShrink: 0 }} />
                    )}
                  </div>
                  <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>{t.staffName}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{t.date}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs" style={{ color: 'var(--navy)' }}>
                    <span>Trainee signature: {t.traineeSignature || t.employeeSigned || '—'}</span>
                    <span>Trainer signature: {t.trainerSignature || t.supervisorSigned || '—'}</span>
                  </div>
                  {editedLabel(t) && <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{editedLabel(t)}</p>}
                </div>
                <button
                  onClick={() => openEditTraining(t)}
                  aria-label={`Edit training record ${t.topic}`}
                  className="w-11 h-11 flex items-center justify-center rounded-xl active:scale-95 transition-all shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil size={17} />
                </button>
                <button
                  onClick={() => deleteTraining(t.id)}
                  aria-label="Delete record"
                  className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 hover-danger active:scale-95 transition-all shrink-0"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'quizzes' && (
        <TrainingQuizzes staff={staff} training={training} onPass={recordQuizPass} />
      )}

      {tab === 'sickness' && (
        <div className="space-y-3">
          {sickness.length === 0 && (
            <div className="card rounded-2xl p-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-faint)' }}>No sickness records yet</p>
            </div>
          )}
          {sickness.map((s) => (
            <div key={s.id} className="card rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text)' }}>{s.name}</p>
                  <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-secondary)' }}>{s.symptoms}</p>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{s.date}</p>
                  {s.actionTaken && (
                    <p className="text-xs mt-1" style={{ color: 'var(--navy)' }}>Action: {s.actionTaken}</p>
                  )}
                  <p className="text-xs mt-1" style={{ color: 'var(--navy)' }}>
                    {s.returnDate ? `Returned to work: ${s.returnDate}` : 'Not yet returned to work'}
                  </p>
                  {editedLabel(s) && <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>{editedLabel(s)}</p>}
                </div>
                <button
                  onClick={() => openEditSickness(s)}
                  aria-label={`Edit sickness record for ${s.name}`}
                  className="w-11 h-11 flex items-center justify-center rounded-xl active:scale-95 transition-all shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil size={17} />
                </button>
                <button
                  onClick={() => deleteSickness(s.id)}
                  aria-label="Delete record"
                  className="w-11 h-11 flex items-center justify-center rounded-xl text-red-400 hover-danger active:scale-95 transition-all shrink-0"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'matrix' && (
        <div className="card rounded-2xl table-scroll" style={{ overflowY: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: staff.length > 3 ? `${staff.length * 110 + 220}px` : undefined }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '12px 14px', borderBottom: '2px solid var(--border)', color: 'var(--text)', fontWeight: 600, position: 'sticky', left: 0, background: 'var(--bg-card)', zIndex: 1, minWidth: 'min(200px, 42vw)' }}>
                  Topic
                </th>
                {staff.map((s) => (
                  <th key={s.id} style={{ textAlign: 'center', padding: '12px 10px', borderBottom: '2px solid var(--border)', color: 'var(--text)', fontWeight: 600, minWidth: 'min(100px, 26vw)' }}>
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TFCP_TOPICS.map((topic, i) => (
                <tr key={topic} style={{ background: i % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-alt)' }}>
                  <td style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', color: 'var(--text)', position: 'sticky', left: 0, background: i % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-alt)', zIndex: 1 }}>
                    {topic}
                  </td>
                  {staff.map((s) => (
                    <td key={s.id} style={{ textAlign: 'center', padding: '10px', borderBottom: '1px solid var(--border)' }}>
                      {isTopicCompetent(s.id, topic) ? (
                        <Check size={18} style={{ color: '#22c55e', display: 'inline' }} />
                      ) : (
                        <span style={{ color: 'var(--text-faint)' }}>—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab !== 'matrix' && tab !== 'quizzes' && tab !== 'assignments' && (
        <button onClick={openSheet} className="fab" aria-label="Add new record">
          <Plus size={26} />
        </button>
      )}

      {selectedStaff && (
        <>
          <div className="sheet-overlay" onClick={() => setDetailId(null)} aria-hidden />
          <div className="sheet" {...detailSheetProps} aria-label={selectedStaff.name}>
            <div className="sheet-handle" />
            <div className="p-4 sm:p-5 space-y-4">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{selectedStaff.name}</h3>
              <div className="space-y-3">
                <DetailRow label="Position" value={selectedStaff.position} />
                <DetailRow label="Start Date" value={selectedStaff.startDate} />
                <DetailRow label="Email" value={selectedStaff.email || '—'} />
                <DetailRow label="Phone" value={selectedStaff.phone || '—'} />
                {editedLabel(selectedStaff) && <DetailRow label="Last edited" value={editedLabel(selectedStaff).replace('Edited ', '')} />}
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setDetailId(null)} className="btn-outline flex-1 py-3 min-h-[44px] rounded-xl text-sm">
                  Close
                </button>
                <button
                  onClick={() => openEditStaff(selectedStaff)}
                  className="btn-primary flex-1 py-3 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
                >
                  <Pencil size={15} /> Edit Staff
                </button>
                <button
                  onClick={() => deleteStaff(selectedStaff.id)}
                  className="flex-1 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-white bg-red-500 active:scale-[0.97] transition-all"
                >
                  Delete Staff
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {showSheet && (
        <>
          <div className="sheet-overlay" onClick={() => setShowSheet(false)} aria-hidden />
          <div className="sheet" {...sheetProps} aria-label={editingId ? 'Edit record' : tab === 'staff' ? 'Add staff member' : tab === 'training' ? 'Add training record' : 'Add sickness record'}>
            <div className="sheet-handle" />
            <div className="p-4 sm:p-5 space-y-4">
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                {tab === 'staff' && (editingId ? 'Edit Staff Member' : 'Add Staff Member')}
                {tab === 'training' && (editingId ? 'Edit Training Record' : 'Add Training Record')}
                {tab === 'sickness' && (editingId ? 'Edit Sickness Record' : 'Add Sickness Record')}
              </h3>

              {tab === 'staff' && (
                <>
                  <InputField label="Name" value={staffForm.name} onChange={(v) => setStaffForm({ ...staffForm, name: v })} />
                  <InputField label="Position" value={staffForm.position} onChange={(v) => setStaffForm({ ...staffForm, position: v })} />
                  <InputField label="Start Date" type="date" value={staffForm.startDate} onChange={(v) => setStaffForm({ ...staffForm, startDate: v })} />
                  <InputField label="Email" type="email" value={staffForm.email} onChange={(v) => setStaffForm({ ...staffForm, email: v })} />
                  <InputField label="Phone" type="tel" value={staffForm.phone} onChange={(v) => setStaffForm({ ...staffForm, phone: v })} />
                  <label className="flex items-center gap-2 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={staffForm.isManager}
                      onChange={(e) => setStaffForm({ ...staffForm, isManager: e.target.checked })}
                      className="w-4 h-4 rounded accent-[var(--navy)]"
                    />
                    <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Manager (show star on audit report)</span>
                  </label>
                </>
              )}

              {tab === 'assignments' && (
        <TrainingAssignments
          staff={staff} training={training} recorder={recorder}
          onTrainingChange={(next) => { setTraining(next); save(TRAINING_KEY, next); }}
        />
      )}

      {tab === 'training' && (
                <>
                  <div>
                    <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Staff Member</label>
                    <select
                      value={trainingForm.staffId}
                      onChange={(e) => setTrainingForm({ ...trainingForm, staffId: e.target.value })}
                      aria-label="Staff Member"
                      className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                    >
                      {staff.length === 0 && !trainingForm.staffId && <option value="">No staff available</option>}
                      {trainingForm.staffId && !staff.some((s) => s.id === trainingForm.staffId) && (
                        <option value={trainingForm.staffId}>
                          {training.find((t) => t.id === editingId)?.staffName || 'Former staff member'}
                        </option>
                      )}
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Topic</label>
                    <select
                      value={trainingForm.topic}
                      onChange={(e) => setTrainingForm({ ...trainingForm, topic: e.target.value })}
                      aria-label="Topic"
                      className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                    >
                      <option value="">Select a topic…</option>
                      {TFCP_TOPICS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                      <option value="__other__">Other</option>
                    </select>
                  </div>
                  {trainingForm.topic === '__other__' && (
                    <InputField label="Custom Topic" value={trainingForm.customTopic} onChange={(v) => setTrainingForm({ ...trainingForm, customTopic: v })} />
                  )}
                  <div>
                    <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Competent</label>
                    <div style={{ display: 'flex', gap: '0', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => setTrainingForm({ ...trainingForm, competent: true })}
                        style={{
                          flex: 1,
                          padding: '10px 0',
                          fontSize: '14px',
                          fontWeight: 600,
                          border: 'none',
                          cursor: 'pointer',
                          background: trainingForm.competent ? 'var(--navy)' : 'var(--bg-alt)',
                          color: trainingForm.competent ? 'var(--btn-primary-text)' : 'var(--text-muted)',
                          transition: 'all 0.15s',
                        }}
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrainingForm({ ...trainingForm, competent: false })}
                        style={{
                          flex: 1,
                          padding: '10px 0',
                          fontSize: '14px',
                          fontWeight: 600,
                          border: 'none',
                          borderLeft: '1px solid var(--border)',
                          cursor: 'pointer',
                          background: !trainingForm.competent ? 'var(--navy)' : 'var(--bg-alt)',
                          color: !trainingForm.competent ? 'var(--btn-primary-text)' : 'var(--text-muted)',
                          transition: 'all 0.15s',
                        }}
                      >
                        No
                      </button>
                    </div>
                  </div>
                  <InputField label="Trainee signature *" placeholder="Person trained signs their name" value={trainingForm.traineeSignature} onChange={(v) => setTrainingForm({ ...trainingForm, traineeSignature: v })} />
                  <InputField label="Trainer signature *" placeholder="Person who trained them signs their name" value={trainingForm.trainerSignature} onChange={(v) => setTrainingForm({ ...trainingForm, trainerSignature: v })} />
                  <InputField label="Date" type="date" value={trainingForm.date} onChange={(v) => setTrainingForm({ ...trainingForm, date: v })} />
                </>
              )}

              {tab === 'sickness' && (
                <>
                  <InputField label="Name" value={sicknessForm.name} onChange={(v) => setSicknessForm({ ...sicknessForm, name: v })} />
                  <InputField label="Symptoms" value={sicknessForm.symptoms} onChange={(v) => setSicknessForm({ ...sicknessForm, symptoms: v })} />
                  <InputField label="Date" type="date" value={sicknessForm.date} onChange={(v) => setSicknessForm({ ...sicknessForm, date: v })} />
                  <InputField label="Action Taken" value={sicknessForm.actionTaken} onChange={(v) => setSicknessForm({ ...sicknessForm, actionTaken: v })} />
                  <InputField label="Return-to-work date (leave blank if not back yet)" type="date" value={sicknessForm.returnDate} onChange={(v) => setSicknessForm({ ...sicknessForm, returnDate: v })} />
                </>
              )}

              {formError && (
                <p role="alert" className="text-sm rounded-lg px-3 py-2" style={{ background: 'var(--kaio-danger-bg, rgba(239,68,68,0.12))', color: 'var(--kaio-danger-text, #ef4444)' }}>
                  {formError}
                </p>
              )}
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

function InputField({ label, value, onChange, type = 'text', placeholder }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="glass-input w-full px-4 py-3 rounded-xl text-sm"
      />
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center gap-3 py-2 border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
      <span className="text-sm shrink-0" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span className="text-sm font-medium truncate min-w-0 text-right" style={{ color: 'var(--text)' }}>{value}</span>
    </div>
  );
}
