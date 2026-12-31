import { useState } from 'react';
import { format } from 'date-fns';
import { Check, ClipboardList, ShieldCheck } from 'lucide-react';
import {
  assignmentCounts, assignmentState, completeAssignment, createAssignment,
  loadTrainingAssignments, loadTrainingReviews, reviewFor, saveTrainingAssignments,
  saveTrainingReviews, sortedPendingAssignments, verifyTraining,
  type TrainingAssignment, type TrainingReview,
} from '../lib/chompAdmin';
import { QUIZ_TOPICS } from '../lib/trainingQuizzes';
import { formatNzDate, nzToIso } from '../lib/nzDate';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import { toast } from '../lib/toast';

export interface AssignmentStaff { id: string; name: string }
export interface AssignmentTrainingRecord {
  id: string; staffId: string; staffName: string; topic: string;
  employeeSigned: string; supervisorSigned: string; date: string; competent: boolean;
  traineeSignature?: string; trainerSignature?: string;
}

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

/**
 * Training assignments: assign a topic to a staff member with a due date,
 * track pending/overdue/due-soon, mark complete (creates/updates a
 * competent training record) and manager-verify the completion.
 */
export default function TrainingAssignments({ staff, training, onTrainingChange, recorder }: {
  staff: AssignmentStaff[];
  training: AssignmentTrainingRecord[];
  onTrainingChange: (next: AssignmentTrainingRecord[]) => void;
  recorder: string;
}) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [assignments, setAssignments] = useState<TrainingAssignment[]>(loadTrainingAssignments);
  const [reviews, setReviews] = useState<TrainingReview[]>(loadTrainingReviews);
  const [staffId, setStaffId] = useState(staff[0]?.id ?? '');
  const [topic, setTopic] = useState('');
  const [customTopic, setCustomTopic] = useState('');
  const [dueNz, setDueNz] = useState('');
  const [error, setError] = useState('');

  const counts = assignmentCounts(assignments, today);
  const pending = sortedPendingAssignments(assignments, today);
  const awaitingVerify = assignments.filter(
    (a) => a.status === 'done' && a.trainingId && reviewFor(reviews, a.trainingId).status !== 'verified',
  );
  const staffName = (id: string) => staff.find((s) => s.id === id)?.name ?? 'Former staff member';
  const signOff = () => pinSessionSignOff() ?? unsignedSignOff(recorder);

  const persistAssignments = (next: TrainingAssignment[]) => {
    setAssignments(next);
    if (!saveTrainingAssignments(next)) toast.error('Could not save on this device (storage may be full).');
  };
  const persistReviews = (next: TrainingReview[]) => {
    setReviews(next);
    if (!saveTrainingReviews(next)) toast.error('Could not save on this device (storage may be full).');
  };

  const assign = () => {
    const resolvedTopic = topic === '__other__' ? customTopic.trim() : topic;
    const dueDate = dueNz.trim() ? nzToIso(dueNz) : '';
    if (dueNz.trim() && !dueDate) {
      setError('Due date must be a real date in dd/mm/yyyy format, e.g. 05/01/2027.');
      return;
    }
    try {
      const assignment = createAssignment({
        id: crypto.randomUUID(), staffId: staffId || staff[0]?.id || '',
        topic: resolvedTopic, assignedBy: recorder,
        nowIso: new Date().toISOString(), dueDate: dueDate ?? '',
      });
      persistAssignments([assignment, ...assignments]);
      appendAudit(signOff(), 'training', assignment.id, 'create',
        `Training assigned: ${assignment.topic} — ${staffName(assignment.staffId)}${assignment.dueDate ? `, due ${formatNzDate(assignment.dueDate)}` : ''}`);
      setError('');
      setTopic(''); setCustomTopic(''); setDueNz('');
      toast.success(`Assigned to ${staffName(assignment.staffId)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not assign that training.');
    }
  };

  const markComplete = (assignment: TrainingAssignment) => {
    const name = staffName(assignment.staffId);
    // Create a competent record, or update the existing one for this
    // person/topic. Either way it starts pending manager verification.
    const existing = training.find((t) => t.staffId === assignment.staffId && t.topic === assignment.topic);
    const record: AssignmentTrainingRecord = existing
      ? { ...existing, date: today, competent: true, employeeSigned: existing.employeeSigned || name, traineeSignature: existing.traineeSignature || existing.employeeSigned || name, supervisorSigned: '', trainerSignature: '' }
      : {
          id: crypto.randomUUID(), staffId: assignment.staffId, staffName: name,
          topic: assignment.topic, employeeSigned: name, traineeSignature: name, supervisorSigned: '', trainerSignature: '',
          date: today, competent: true,
        };
    onTrainingChange(existing
      ? training.map((t) => (t.id === record.id ? record : t))
      : [record, ...training]);
    persistReviews([
      ...reviews.filter((r) => r.trainingId !== record.id),
      { trainingId: record.id, status: 'pending', verifiedBy: '', verifiedAt: '', reassignedToStaffId: '', note: '' },
    ]);
    persistAssignments(completeAssignment(assignments, assignment.id, {
      completedBy: recorder, nowIso: new Date().toISOString(), trainingId: record.id,
    }));
    appendAudit(signOff(), 'training', assignment.id, 'complete',
      `Training assignment completed: ${assignment.topic} — ${name}. Competent record ${existing ? 'updated' : 'created'}, pending manager verification.`);
    toast.success('Marked complete — ready for manager verification');
  };

  const verify = (assignment: TrainingAssignment) => {
    persistReviews(verifyTraining(reviews, assignment.trainingId, recorder, new Date().toISOString()));
    onTrainingChange(training.map((t) => (t.id === assignment.trainingId
      ? { ...t, supervisorSigned: recorder, trainerSignature: recorder } : t)));
    appendAudit(signOff(), 'training', assignment.trainingId, 'complete',
      `Training verified by manager: ${assignment.topic} — ${staffName(assignment.staffId)}`);
    toast.success('Training verified');
  };

  return (
    <div className="space-y-4">
      <section aria-label="Assign training" className="fl-card p-4 md:p-5 space-y-3" style={card}>
        <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
          <ClipboardList size={20} style={{ color: 'var(--fl-lime-deep)' }} /> Assign training
        </h2>
        <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>
          {counts.pending === 0
            ? 'Nothing pending. Assign a topic and it will show here until it is done and verified.'
            : `${counts.pending} pending · ${counts.overdue} overdue · ${counts.dueSoon} due within 7 days`}
        </p>
        {staff.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>Add a staff member first, then assign training here.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className={labelCls} htmlFor="assign-staff">Staff member</label>
                <select id="assign-staff" className={inputCls} value={staffId || staff[0]?.id || ''}
                  onChange={(e) => setStaffId(e.target.value)}>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label className={labelCls} htmlFor="assign-topic">Topic</label>
                <select id="assign-topic" className={inputCls} value={topic} onChange={(e) => setTopic(e.target.value)}>
                  <option value="">Select a topic…</option>
                  {QUIZ_TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
                  <option value="__other__">Other (custom topic)</option>
                </select>
              </div>
              {topic === '__other__' && (
                <div className="min-w-0">
                  <label className={labelCls} htmlFor="assign-custom">Custom topic</label>
                  <input id="assign-custom" className={inputCls} value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)} placeholder="e.g. Knife safety" />
                </div>
              )}
              <div className="min-w-0">
                <label className={labelCls} htmlFor="assign-due">Due date (dd/mm/yyyy, optional)</label>
                <input id="assign-due" className={inputCls} value={dueNz} inputMode="numeric"
                  onChange={(e) => setDueNz(e.target.value)} placeholder="05/01/2027" />
              </div>
            </div>
            {error && <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--fl-fail-text)' }}>{error}</p>}
            <button type="button" onClick={assign}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-full text-sm font-bold"
              style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
              Assign training
            </button>
          </>
        )}
      </section>

      <section aria-label="Pending training assignments" className="space-y-3">
        <h2 className="text-lg font-extrabold tracking-tight" style={{ color: 'var(--fl-ink)' }}>
          Pending{pending.length ? ` (${pending.length})` : ''}
        </h2>
        {pending.length === 0 && (
          <div className="fl-card p-5 text-sm" style={{ ...card, color: 'var(--fl-muted)' }}>
            No training assignments pending.
          </div>
        )}
        {pending.map((a) => {
          const state = assignmentState(a, today);
          return (
            <article key={a.id} className="fl-card p-4 flex flex-wrap items-center gap-3" style={card}>
              <div className="flex-1 min-w-[12rem]">
                <p className="font-bold leading-snug break-words">{a.topic}</p>
                <p className="text-sm mt-0.5 break-words" style={{ color: 'var(--fl-muted)' }}>
                  {staffName(a.staffId)}
                  {a.dueDate ? ` · due ${formatNzDate(a.dueDate)}` : ' · no due date'}
                  {a.assignedBy ? ` · assigned by ${a.assignedBy}` : ''}
                </p>
              </div>
              <span style={pill(state)}>
                {state === 'overdue' ? 'Overdue' : state === 'due-soon' ? 'Due soon' : 'Pending'}
              </span>
              <button type="button" onClick={() => markComplete(a)}
                className="min-h-[48px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-1.5"
                style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
                <Check size={16} strokeWidth={3} /> Mark complete
              </button>
            </article>
          );
        })}
      </section>

      {awaitingVerify.length > 0 && (
        <section aria-label="Training awaiting manager verification" className="space-y-3">
          <h2 className="text-lg font-extrabold tracking-tight" style={{ color: 'var(--fl-ink)' }}>
            Awaiting manager verification ({awaitingVerify.length})
          </h2>
          {awaitingVerify.map((a) => (
            <article key={a.id} className="fl-card p-4 flex flex-wrap items-center gap-3" style={card}>
              <div className="flex-1 min-w-[12rem]">
                <p className="font-bold leading-snug break-words">{a.topic}</p>
                <p className="text-sm mt-0.5 break-words" style={{ color: 'var(--fl-muted)' }}>
                  {staffName(a.staffId)} · completed {a.completedAt ? formatNzDate(a.completedAt.slice(0, 10)) : 'recently'}
                  {a.completedBy ? ` · marked by ${a.completedBy}` : ''}
                </p>
              </div>
              <span style={pill('due-soon')}>Pending verification</span>
              <button type="button" onClick={() => verify(a)}
                className="min-h-[48px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-1.5"
                style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
                <ShieldCheck size={16} /> Verify
              </button>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
