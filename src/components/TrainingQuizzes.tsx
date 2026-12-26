import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Award, Check, ChevronLeft, GraduationCap, RotateCcw, X } from 'lucide-react';
import {
  QUIZ_PASS_CORRECT,
  TOPIC_QUIZZES,
  computeWorkReady,
  hasPassedQuiz,
  latestAttemptsByTopic,
  loadQuizAttempts,
  quizForTopic,
  saveQuizAttempt,
  scoreQuiz,
  type QuizAttempt,
  type QuizResult,
} from '../lib/trainingQuizzes';

/**
 * Training micro-quizzes tab + Work Ready score card for StaffTraining.
 * Staff pick their name, take a 3-question quiz per topic, get instant
 * pass/fail with explanations. Every attempt is recorded; a pass is handed
 * to the parent, which writes the competent training record (matrix/PDF).
 */

export interface QuizStaff {
  id: string;
  name: string;
}

interface TrainingLike {
  staffId: string;
  topic: string;
  competent: boolean;
}

/** Manager-facing Work Ready % across all staff and topics. */
export function WorkReadyCard({
  staff,
  training,
}: {
  staff: QuizStaff[];
  training: TrainingLike[];
}) {
  // Reload attempts whenever staff/training change (a quiz pass updates
  // training in the parent, which is our cue that attempts changed too).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const attempts = useMemo(() => loadQuizAttempts(), [staff, training]);
  const ready = computeWorkReady(staff, training, attempts);
  if (staff.length === 0) return null;
  return (
    <div className="card rounded-2xl p-4">
      <div className="flex items-center gap-3 min-w-0">
        <Award size={22} className="shrink-0" style={{ color: 'var(--navy)' }} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold break-words" style={{ color: 'var(--text)' }}>
            Work Ready {ready.percent}%
          </p>
          <p className="text-xs break-words" style={{ color: 'var(--text-muted)' }}>
            Average training topics completed per staff member (quiz pass or recorded
            training). Open the Quizzes tab to lift it.
          </p>
        </div>
        <span
          className="text-2xl font-bold shrink-0"
          style={{ color: ready.percent >= 80 ? '#22c55e' : ready.percent >= 50 ? 'var(--kaio-orange)' : 'var(--kaio-red)' }}
        >
          {ready.percent}%
        </span>
      </div>
      <div
        className="mt-3 h-2.5 rounded-full overflow-hidden"
        style={{ background: 'var(--bg-alt)' }}
        role="progressbar"
        aria-valuenow={ready.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Work Ready percent"
      >
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${ready.percent}%`, background: 'var(--navy)' }}
        />
      </div>
      <div className="mt-3 space-y-1.5">
        {ready.perStaff.map((s) => (
          <div key={s.staffId} className="flex items-center justify-between gap-3 text-sm min-w-0">
            <span className="truncate min-w-0" style={{ color: 'var(--text-secondary)' }}>
              {s.staffName}
            </span>
            <span className="shrink-0 font-semibold" style={{ color: 'var(--text)' }}>
              {s.competentTopics}/{s.totalTopics} · {s.percent}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TrainingQuizzes({
  staff,
  training,
  onPass,
}: {
  staff: QuizStaff[];
  training: TrainingLike[];
  /** Called after a passing attempt is recorded, to write the training record. */
  onPass: (attempt: QuizAttempt) => void;
}) {
  const [attempts, setAttempts] = useState<QuizAttempt[]>(() => loadQuizAttempts());
  const [staffId, setStaffId] = useState(staff[0]?.id ?? '');
  const [topic, setTopic] = useState<string | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<QuizResult | null>(null);

  const member = staff.find((s) => s.id === staffId) ?? staff[0];
  const quiz = topic ? quizForTopic(topic) : null;
  const latest = useMemo(
    () => (member ? latestAttemptsByTopic(attempts, member.id) : new Map()),
    [attempts, member],
  );
  const ready = computeWorkReady(staff, training, attempts);
  const myReady = member ? ready.perStaff.find((s) => s.staffId === member.id) : null;

  const start = (t: string) => {
    const q = quizForTopic(t);
    if (!q || !member) return;
    setTopic(t);
    setAnswers(q.questions.map(() => null));
    setResult(null);
  };

  const submit = () => {
    if (!quiz || !member || answers.some((a) => a === null)) return;
    const scored = scoreQuiz(quiz.topic, answers);
    if (!scored) return;
    const attempt: QuizAttempt = {
      id: crypto.randomUUID(),
      staffId: member.id,
      staffName: member.name,
      topic: quiz.topic,
      date: format(new Date(), 'yyyy-MM-dd'),
      correct: scored.correct,
      total: scored.total,
      passed: scored.passed,
    };
    setAttempts(saveQuizAttempt(attempt));
    setResult(scored);
    if (scored.passed) onPass(attempt);
  };

  if (staff.length === 0) {
    return (
      <div className="card rounded-2xl p-8 text-center">
        <GraduationCap size={32} className="mx-auto mb-2" style={{ color: 'var(--text-faint)' }} />
        <p className="text-sm break-words" style={{ color: 'var(--text-faint)' }}>
          Add staff in the Staff tab first, then they can take training quizzes here.
        </p>
      </div>
    );
  }

  if (quiz && member) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => { setTopic(null); setResult(null); }}
          className="inline-flex items-center gap-1 text-sm font-semibold min-h-[44px]"
          style={{ color: 'var(--navy)' }}
        >
          <ChevronLeft size={18} /> All topics
        </button>
        <div className="card rounded-2xl p-4">
          <p className="font-semibold break-words" style={{ color: 'var(--text)' }}>{quiz.topic}</p>
          <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
            {member.name} · {quiz.questions.length} questions · pass with {QUIZ_PASS_CORRECT} or
            more correct
          </p>
        </div>

        {quiz.questions.map((question, qi) => (
          <div key={qi} className="card rounded-2xl p-4">
            <p className="font-medium break-words" style={{ color: 'var(--text)' }}>
              {qi + 1}. {question.question}
            </p>
            <div className="mt-3 space-y-2">
              {question.options.map((option, oi) => {
                const selected = answers[qi] === oi;
                const showState = result !== null;
                const isAnswer = question.answerIndex === oi;
                return (
                  <button
                    key={oi}
                    type="button"
                    disabled={showState}
                    onClick={() =>
                      setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)))
                    }
                    className="w-full text-left px-4 py-3 min-h-[44px] rounded-xl text-sm break-words transition-all active:scale-[0.99]"
                    style={{
                      border: `1.5px solid ${
                        showState && isAnswer
                          ? '#22c55e'
                          : showState && selected
                            ? '#ef4444'
                            : selected
                              ? 'var(--navy)'
                              : 'var(--border)'
                      }`,
                      background: selected ? 'var(--bg-alt)' : 'transparent',
                      color: 'var(--text)',
                      fontWeight: selected ? 600 : 400,
                    }}
                  >
                    <span className="inline-flex items-start gap-2">
                      {showState && isAnswer && <Check size={16} className="shrink-0 mt-0.5" style={{ color: '#22c55e' }} />}
                      {showState && selected && !isAnswer && <X size={16} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />}
                      <span>{option}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {result && (
              <p className="text-xs mt-3 break-words" style={{ color: 'var(--text-muted)' }}>
                {result.perQuestion[qi] ? 'Correct. ' : 'Not quite. '}
                {question.explanation}
              </p>
            )}
          </div>
        ))}

        {result ? (
          <div className="card rounded-2xl p-4 text-center">
            <p
              className="text-lg font-bold break-words"
              style={{ color: result.passed ? '#22c55e' : '#ef4444' }}
            >
              {result.passed ? 'Passed' : 'Not yet'} — {result.correct}/{result.total} correct
            </p>
            <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
              {result.passed
                ? `Recorded as competent in ${quiz.topic} for ${member.name}.`
                : 'Have another go — the explanations above show the safe answers.'}
            </p>
            <div className="flex flex-wrap justify-center gap-3 mt-4">
              {!result.passed && (
                <button
                  type="button"
                  onClick={() => start(quiz.topic)}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-xl text-sm"
                >
                  <RotateCcw size={16} /> Try again
                </button>
              )}
              <button
                type="button"
                onClick={() => { setTopic(null); setResult(null); }}
                className="btn-outline px-5 py-3 min-h-[44px] rounded-xl text-sm"
              >
                Back to topics
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={answers.some((a) => a === null)}
            className="btn-primary w-full py-3.5 min-h-[44px] rounded-xl text-sm disabled:opacity-50"
          >
            {answers.some((a) => a === null) ? 'Answer every question' : 'Check my answers'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="card rounded-2xl p-4">
        <label className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
          Who is taking the quiz?
        </label>
        <select
          value={member?.id ?? ''}
          onChange={(e) => setStaffId(e.target.value)}
          aria-label="Staff member taking the quiz"
          className="glass-input w-full px-4 py-3 min-h-[44px] rounded-xl text-sm"
        >
          {staff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        {myReady && (
          <p className="text-xs mt-2 break-words" style={{ color: 'var(--text-muted)' }}>
            {member?.name} is {myReady.percent}% Work Ready ({myReady.competentTopics}/
            {myReady.totalTopics} topics). Team Work Ready: {ready.percent}%.
          </p>
        )}
      </div>

      {TOPIC_QUIZZES.map(({ topic: t, questions }) => {
        const passed =
          !!member &&
          (hasPassedQuiz(attempts, member.id, t) ||
            training.some((r) => r.staffId === member.id && r.topic === t && r.competent));
        const last = member ? latest.get(t) : undefined;
        return (
          <button
            key={t}
            type="button"
            onClick={() => start(t)}
            className="card rounded-2xl p-4 w-full text-left active:scale-[0.99] transition-transform"
          >
            <span className="flex items-center justify-between gap-3 min-w-0">
              <span className="min-w-0">
                <span className="block font-semibold break-words" style={{ color: 'var(--text)' }}>
                  {t}
                </span>
                <span className="block text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
                  {questions.length} questions
                  {last
                    ? ` · last attempt ${last.date}: ${last.correct}/${last.total} ${last.passed ? '(passed)' : '(not passed)'}`
                    : ' · not attempted yet'}
                </span>
              </span>
              {passed ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold shrink-0"
                  style={{ background: 'var(--bg-alt)', color: '#22c55e' }}
                >
                  <Check size={14} /> Done
                </span>
              ) : (
                <span
                  className="rounded-full px-2.5 py-1 text-xs font-bold shrink-0"
                  style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}
                >
                  Start
                </span>
              )}
            </span>
          </button>
        );
      })}

      {attempts.length > 0 && (
        <div className="card rounded-2xl p-4">
          <p className="font-semibold text-sm mb-2" style={{ color: 'var(--text)' }}>
            Recent quiz attempts
          </p>
          <div className="space-y-1.5">
            {attempts.slice(0, 8).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 text-xs min-w-0">
                <span className="truncate min-w-0" style={{ color: 'var(--text-secondary)' }}>
                  {a.staffName} · {a.topic}
                </span>
                <span
                  className="shrink-0 font-semibold"
                  style={{ color: a.passed ? '#22c55e' : '#ef4444' }}
                >
                  {a.correct}/{a.total} {a.passed ? 'pass' : 'fail'} · {a.date}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
