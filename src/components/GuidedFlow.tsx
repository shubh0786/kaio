import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  Check, ChevronLeft, ClipboardCheck, PartyPopper, Play, RotateCcw,
  SkipForward, SprayCan, Thermometer, CalendarCheck, CalendarOff,
} from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { carouselValues, isInRange, saveGridEntries } from '../lib/chillerGrid';
import { correctiveSummary } from '../lib/correctiveActions';
import { pinsEnabled, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import { appendAudit } from '../lib/auditTrail';
import { isClosedDay, loadClosedRanges } from '../lib/closedDays';
import { hasGeneratedTask, isOpeningDay, loadSetupConfig } from '../lib/setupConfig';
import { buildTodayTasks, computeCompliance } from '../lib/todayTasks';
import {
  buildGuidedQueue, guidedProgress, nextGuidedIndex, summariseGuided,
  type GuidedItem, type GuidedResult,
} from '../lib/guidedFlow';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import CorrectiveActionScreen from './CorrectiveActionScreen';
import PinSignOff from './PinSignOff';
import VoiceTempButton from './VoiceTempButton';
import EmptyState from './EmptyState';

type Phase = 'start' | 'pin' | 'flow' | 'corrective' | 'summary';

interface CleaningEntry { id: string; date: string; task: string; cleanedBy: string }
interface DiaryEntryShape {
  openingChecks: boolean[]; closingChecks: boolean[]; notes: string;
  weeklyCleaningDone: boolean; weeklyMaintenanceDone: boolean;
  pestActivity: boolean; pestNotes: string; recorder: string;
}

/**
 * Guided checks: one due item per screen, tap and it saves and the next
 * item comes up automatically. No manual navigation, no Save buttons on
 * temperature steps. Out-of-range pauses for corrective action, then the
 * queue resumes by itself.
 */
export default function GuidedFlow({
  recorder,
  onDone,
  onManageUnits,
  onOpenReview,
}: {
  recorder: string;
  onDone: () => void;
  onManageUnits: () => void;
  onOpenReview: () => void;
}) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [recheck, setRecheck] = useState(false);
  const [queueTick, setQueueTick] = useState(0);

  const setupConfig = loadSetupConfig();
  // Closed range, or a non-trading weekday from setup opening days.
  const closed = isClosedDay(today, loadClosedRanges()) || !isOpeningDay(today, setupConfig);
  const units = useMemo(() => load<Unit[]>(STORAGE_KEYS.tempUnits, []), [queueTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const queue = useMemo(() => {
    void queueTick;
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    const diaryAll = load<Record<string, DiaryEntryShape>>(STORAGE_KEYS.diaryChecks, {});
    const cleaning = load<CleaningEntry[]>(STORAGE_KEYS.cleaningLog, []);
    const reviews = load<{ periodEnd?: string; date?: string }[]>(STORAGE_KEYS.reviews, []);
    let reviewDaysOverdue: number | undefined;
    const reviewAnchor = reviews.length > 0
      ? reviews[reviews.length - 1].periodEnd || reviews[reviews.length - 1].date
      : hasGeneratedTask(setupConfig, 'review') ? setupConfig!.generatedAt.slice(0, 10) : undefined;
    if (reviewAnchor) {
      reviewDaysOverdue = Math.floor((new Date(today).getTime() - new Date(reviewAnchor.slice(0, 10)).getTime()) / 86400000);
    }
    return buildGuidedQueue({
      units,
      records,
      diary: diaryAll[today],
      cleaningToday: cleaning.filter((c) => c.date === today).length,
      reviewDaysOverdue,
      date: today,
      hour: new Date().getHours(),
      closed,
      recheck,
      includeDiary: !setupConfig || hasGeneratedTask(setupConfig, 'diary'),
      includeCleaning: !setupConfig || hasGeneratedTask(setupConfig, 'cleaning'),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, today, closed, recheck, queueTick]);

  const [phase, setPhase] = useState<Phase>('start');
  const [items, setItems] = useState<GuidedItem[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<GuidedResult[]>([]);
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [exact, setExact] = useState('');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  const current: GuidedItem | undefined = items[index];
  const progress = guidedProgress(index, items.length);

  const begin = (so: SignOff) => {
    setSignOff(so);
    setItems(queue.items);
    setIndex(0);
    setResults([]);
    setExact('');
    setStartedAt(Date.now());
    setPhase(queue.items.length ? 'flow' : 'summary');
  };

  const start = () => {
    if (!queue.items.length) { begin(unsignedSignOff(recorder)); return; }
    if (pinsEnabled()) setPhase('pin');
    else begin(unsignedSignOff(recorder));
  };

  const advance = (result: GuidedResult, flashText?: string) => {
    const nextResults = [...results.filter((r) => r.itemId !== result.itemId), result];
    setResults(nextResults);
    const goNext = () => {
      setFlash(null);
      setExact('');
      const next = nextGuidedIndex(index, items.length);
      if (next === -1) {
        setElapsed(startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0);
        setPhase('summary');
      } else {
        setIndex(next);
      }
    };
    if (flashText) {
      setFlash(flashText);
      flashTimer.current = setTimeout(goNext, 650);
    } else {
      goNext();
    }
  };

  /** Tap a temperature: save immediately, then auto-advance (or pause for corrective). */
  const tapTemp = (unit: Unit, temperature: number) => {
    if (!signOff || flash) return;
    const { failed } = saveGridEntries([{ unit, temperature }], today, signOff);
    const ok = failed.length === 0;
    const result: GuidedResult = {
      itemId: `temp-${unit.id}`,
      kind: 'temp',
      label: unit.name,
      outcome: ok ? 'pass' : 'fail',
      detail: `${temperature.toFixed(1)}°C`,
    };
    if (!ok) {
      // Pause the queue: corrective action first, then resume automatically.
      setResults((prev) => [...prev.filter((r) => r.itemId !== result.itemId), result]);
      setPhase('corrective');
      return;
    }
    advance(result, `${unit.name} ${temperature.toFixed(1)}°C saved`);
  };

  const handleCorrectiveDone = () => {
    if (current?.kind === 'temp') {
      const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
      save(
        STORAGE_KEYS.tempRecords,
        records.map((r) =>
          r.unitId === current.unit.id && r.date === today
            ? { ...r, correctiveAction: correctiveSummary(`${current.unit.id}-${today}`) }
            : r,
        ),
      );
    }
    setPhase('flow');
    const next = nextGuidedIndex(index, items.length);
    setExact('');
    if (next === -1) {
      setElapsed(startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0);
      setPhase('summary');
    } else {
      setIndex(next);
    }
  };

  const skip = () => {
    if (!current || flash) return;
    const label =
      current.kind === 'temp' ? current.unit.name
      : current.kind === 'diary' ? current.label
      : current.kind === 'cleaning' ? 'Cleaning'
      : '4-week review';
    advance({ itemId: current.id, kind: current.kind, label, outcome: 'skipped' });
  };

  const undoLast = () => {
    if (index === 0 || flash) return;
    const prev = items[index - 1];
    setResults((r) => r.filter((x) => x.itemId !== prev.id));
    setExact('');
    setIndex(index - 1);
  };

  const diaryYes = (item: Extract<GuidedItem, { kind: 'diary' }>) => {
    const all = load<Record<string, DiaryEntryShape>>(STORAGE_KEYS.diaryChecks, {});
    const existed = Boolean(all[today]);
    const entry: DiaryEntryShape = all[today] ?? {
      openingChecks: [false, false, false],
      closingChecks: [false, false, false, false, false],
      notes: '', weeklyCleaningDone: false, weeklyMaintenanceDone: false,
      pestActivity: false, pestNotes: '', recorder: signOff?.staffName || recorder,
    };
    const key = item.phase === 'opening' ? 'openingChecks' : 'closingChecks';
    const sectionLength = item.phase === 'opening' ? 3 : 5;
    const checks = Array.from({ length: sectionLength }, (_, i) => entry[key]?.[i] ?? false);
    const alreadyChecked = checks[item.index];
    checks[item.index] = true;
    all[today] = { ...entry, [key]: checks, recorder: signOff?.staffName || recorder };
    save(STORAGE_KEYS.diaryChecks, all);
    // Back/undo then re-tapping Yes re-saves the same check — don't log it twice.
    if (!alreadyChecked) {
      const sectionComplete = checks.every(Boolean);
      appendAudit(
        signOff ?? unsignedSignOff(recorder),
        'diary',
        today,
        sectionComplete ? 'complete' : existed ? 'edit' : 'create',
        `Daily diary ${today}: ${item.phase} check completed — "${item.label}" (guided checks)` +
          (sectionComplete ? ` (all ${item.phase} checks complete)` : ''),
      );
    }
    advance({ itemId: item.id, kind: 'diary', label: item.label, outcome: 'done' }, 'Diary check saved');
  };

  const cleaningYes = () => {
    const log = load<CleaningEntry[]>(STORAGE_KEYS.cleaningLog, []);
    const task = 'Daily cleaning (guided checks)';
    // Back/undo then re-tapping Yes must not add a second cleaning entry
    // (or a second audit entry) for the same guided completion.
    if (!log.some((c) => c.date === today && c.task === task)) {
      const entry: CleaningEntry = {
        id: crypto.randomUUID(),
        date: today,
        task,
        cleanedBy: signOff?.staffName || recorder,
      };
      save(STORAGE_KEYS.cleaningLog, [entry, ...log]);
      appendAudit(
        signOff ?? unsignedSignOff(recorder),
        'cleaning',
        entry.id,
        'complete',
        `Cleaning completed: ${task} (${today}, cleaned by ${entry.cleanedBy || 'not recorded'})`,
      );
    }
    advance({ itemId: 'cleaning', kind: 'cleaning', label: 'Cleaning', outcome: 'done' }, 'Cleaning saved');
  };

  const wrap = (children: React.ReactNode) => (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-28 md:pb-10">{children}</div>
  );

  // ---- Closed today: no queue ----
  if (closed) {
    return wrap(
      <AlertBanner variant="info" title="Closed today — checks paused" icon={CalendarOff}>
        No guided checks while the venue is marked closed. Reopen the day on Today if you're trading.
        <div className="mt-3"><Button size="md" onClick={onDone}>Back to Today</Button></div>
      </AlertBanner>,
    );
  }

  if (!units.length && phase === 'start') {
    return wrap(
      <EmptyState
        icon={Thermometer}
        title="No equipment set up"
        description="Add fridges and freezers first, then guided checks will walk you through them one by one."
        actionLabel="Set up temperatures"
        onAction={onManageUnits}
      />,
    );
  }

  // ---- PIN once at session start ----
  if (phase === 'pin') {
    return wrap(<PinSignOff title="Sign in for guided checks" onSigned={begin} onCancel={() => setPhase('start')} />);
  }

  // ---- Corrective pause ----
  if (phase === 'corrective' && current?.kind === 'temp') {
    const rec = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, [])
      .find((r) => r.unitId === current.unit.id && r.date === today);
    return (
      <CorrectiveActionScreen
        title={`${current.unit.name} is outside safe range`}
        detail={`${rec?.temperature ?? ''}°C is outside ${current.unit.minTemp}°C – ${current.unit.maxTemp}°C for ${current.unit.name}. Finish this, then guided checks continue automatically.`}
        module="temps"
        refId={`${current.unit.id}-${today}`}
        handledBy={signOff?.staffName || recorder}
        signOff={signOff ?? undefined}
        onDone={handleCorrectiveDone}
      />
    );
  }

  // ---- Summary ----
  if (phase === 'summary') {
    const s = summariseGuided(results);
    const compliance = computeCompliance(buildTodayTasks(today));
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;
    return wrap(
      <Card size="lg">
        <div className="flex flex-col items-center text-center gap-3 py-4">
          <span className="completed-check" style={{ width: 56, height: 56, background: '#22c55e' }}>
            <PartyPopper size={28} color="#fff" />
          </span>
          <h2 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>
            {s.skipped === 0 ? 'All done!' : 'Guided checks finished'}
          </h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {s.tempsLogged} fridge{s.tempsLogged === 1 ? '' : 's'} logged
            {s.tempsLogged > 0 ? ` · ${s.tempsPass} in range` : ''}
            {s.tempsFail > 0 ? ` · ${s.tempsFail} with corrective action` : ''}
            {s.otherDone > 0 ? ` · ${s.otherDone} other check${s.otherDone === 1 ? '' : 's'} done` : ''}
            {s.skipped > 0 ? ` · ${s.skipped} skipped` : ''}
            {elapsed > 0 ? ` · took ${mins > 0 ? `${mins}m ` : ''}${secs}s` : ''}
            {signOff?.signed ? ` · signed by ${signOff.staffName}` : ''}
          </p>
          <p className="text-sm font-semibold" style={{ color: 'var(--navy)' }}>
            Today's compliance: {compliance.pct}% — {compliance.statusLabel}
          </p>
          {results.length > 0 && (
            <div className="w-full text-left space-y-1 mt-1">
              {results.map((r) => (
                <p key={r.itemId} className="text-sm flex justify-between gap-3" style={{ color: 'var(--text-muted)' }}>
                  <span>{r.label}</span>
                  <span style={{ color: r.outcome === 'pass' || r.outcome === 'done' ? '#22c55e' : r.outcome === 'fail' ? '#ef4444' : 'var(--text-faint)', fontWeight: 600 }}>
                    {r.detail ?? (r.outcome === 'skipped' ? 'Skipped' : 'Done')}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Button block size="lg" onClick={onDone}>Back to Today</Button>
          <Button block size="lg" variant="secondary" icon={RotateCcw} onClick={() => { setQueueTick((t) => t + 1); setPhase('start'); }}>
            Run guided checks again
          </Button>
        </div>
      </Card>,
    );
  }

  // ---- Start screen ----
  if (phase === 'start') {
    const tempCount = queue.items.filter((i) => i.kind === 'temp').length;
    const otherCount = queue.items.length - tempCount;
    return wrap(
      <Card size="lg">
        <div className="flex flex-col items-center text-center gap-3 py-2">
          <span className="task-card-icon" style={{ width: 52, height: 52, background: 'rgba(10,94,94,0.12)', color: 'var(--navy)' }}>
            <Play size={26} />
          </span>
          <h2 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Guided checks</h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Just tap. Each fridge comes up one by one — tap its temperature and it
            saves automatically, then the next one appears. No menus, no Save button.
          </p>
          {queue.items.length > 0 ? (
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              {tempCount} fridge{tempCount === 1 ? '' : 's'} to check
              {otherCount > 0 ? ` + ${otherCount} other check${otherCount === 1 ? '' : 's'}` : ''}
              {pinsEnabled() ? ' · PIN sign-in first' : ''}
            </p>
          ) : (
            <p className="text-sm font-semibold" style={{ color: '#22c55e' }}>Everything due is already done today.</p>
          )}
          {queue.doneUnits.length > 0 && (
            <div className="w-full text-left">
              <p className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--text-faint)' }}>Already logged today</p>
              {queue.doneUnits.map(({ unit, temperature }) => (
                <p key={unit.id} className="text-sm flex justify-between" style={{ color: 'var(--text-muted)' }}>
                  <span>{unit.name}</span><span style={{ color: '#22c55e', fontWeight: 600 }}>{temperature}°C ✓</span>
                </p>
              ))}
              <label className="flex items-center gap-2 mt-2 text-sm" style={{ color: 'var(--text)' }}>
                <input type="checkbox" checked={recheck} onChange={(e) => setRecheck(e.target.checked)} />
                Re-check these fridges too
              </label>
            </div>
          )}
        </div>
        <div className="space-y-2 mt-2">
          <Button block size="lg" icon={Play} onClick={start} disabled={queue.items.length === 0}>
            {queue.items.length ? `Start — ${queue.items.length} check${queue.items.length === 1 ? '' : 's'}` : 'Nothing due'}
          </Button>
          <Button block variant="secondary" onClick={onDone}>Back to Today</Button>
        </div>
      </Card>,
    );
  }

  // ---- Flow: one item per screen ----
  if (!current) return wrap(<Button block size="lg" onClick={onDone}>Back to Today</Button>);

  return wrap(
    <div>
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={undoLast}
          disabled={index === 0}
          className="text-sm font-semibold flex items-center gap-1"
          style={{ color: index === 0 ? 'var(--text-faint)' : 'var(--navy)' }}
        >
          <ChevronLeft size={16} /> Back / undo
        </button>
        <p className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>{progress.label}</p>
        <button type="button" onClick={skip} className="text-sm font-semibold flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
          Skip <SkipForward size={16} />
        </button>
      </div>
      <div className="today-progress-track mb-4">
        <div className="today-progress-fill" style={{ width: `${progress.pct}%` }} />
      </div>

      {flash ? (
        <Card size="lg">
          <div className="flex flex-col items-center text-center gap-3 py-10">
            <span className="completed-check" style={{ width: 64, height: 64, background: '#22c55e' }}>
              <Check size={32} color="#fff" />
            </span>
            <p className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{flash}</p>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Next one coming up…</p>
          </div>
        </Card>
      ) : current.kind === 'temp' ? (
        <Card size="lg">
          <div className="text-center mb-4">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>
              Tap the temperature — it saves by itself
            </p>
            <h2 className="font-bold tracking-tight" style={{ fontSize: 34, color: 'var(--text)', lineHeight: 1.15 }}>
              {current.unit.name}
            </h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              Safe range {current.unit.minTemp}°C – {current.unit.maxTemp}°C
              {current.alreadyLogged ? ` · last logged ${current.alreadyLogged}°C` : ''}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2" role="group" aria-label={`${current.unit.name} temperature`}>
            {carouselValues(current.unit).map((n) => {
              const ok = isInRange(n, current.unit);
              return (
                <button
                  key={n}
                  type="button"
                  className="temp-quick-btn"
                  style={{
                    minHeight: 76,
                    fontSize: 26,
                    color: ok ? 'var(--navy)' : '#ef4444',
                    borderColor: n === current.unit.maxTemp ? '#fbbf24' : undefined,
                    borderWidth: n === current.unit.maxTemp ? 3 : undefined,
                    background: ok ? undefined : 'rgba(239,68,68,0.06)',
                  }}
                  onClick={() => tapTemp(current.unit, n)}
                >
                  {n}°
                </button>
              );
            })}
          </div>
          <p className="text-xs text-center mt-2" style={{ color: 'var(--text-faint)' }}>
            Yellow ring = safe limit · red = out of range (corrective action)
          </p>

          <div className="flex items-center gap-2 mt-4">
            <input
              type="number"
              inputMode="decimal"
              className="kinput"
              style={{ flex: 1, minHeight: 52, fontSize: 18 }}
              placeholder="Exact °C e.g. 3.2"
              aria-label={`${current.unit.name} exact temperature`}
              value={exact}
              onChange={(e) => setExact(e.target.value)}
            />
            <Button
              size="lg"
              disabled={exact === '' || isNaN(parseFloat(exact))}
              onClick={() => tapTemp(current.unit, parseFloat(exact))}
            >
              Save & next
            </Button>
          </div>

          <div className="mt-4">
            <VoiceTempButton
              units={[current.unit]}
              confirmLabel="Save & next"
              onConfirm={(unitId, temp) => { if (unitId === current.unit.id) tapTemp(current.unit, temp); }}
            />
          </div>
        </Card>
      ) : current.kind === 'diary' ? (
        <Card size="lg">
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon" style={{ width: 52, height: 52, background: 'rgba(10,94,94,0.12)', color: 'var(--navy)' }}>
              <ClipboardCheck size={26} />
            </span>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>
              Daily diary — {current.phase}
            </p>
            <h2 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>{current.label}</h2>
          </div>
          <div className="space-y-2">
            <Button block size="lg" icon={Check} onClick={() => diaryYes(current)}>Yes — done</Button>
            <Button block size="lg" variant="secondary" onClick={skip}>Not yet — skip</Button>
          </div>
        </Card>
      ) : current.kind === 'cleaning' ? (
        <Card size="lg">
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon" style={{ width: 52, height: 52, background: 'rgba(10,94,94,0.12)', color: 'var(--navy)' }}>
              <SprayCan size={26} />
            </span>
            <h2 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Cleaning done today?</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tap yes and it logs today's cleaning, then you're finished.</p>
          </div>
          <div className="space-y-2">
            <Button block size="lg" icon={Check} onClick={cleaningYes}>Yes — cleaning done</Button>
            <Button block size="lg" variant="secondary" onClick={skip}>Not yet — skip</Button>
          </div>
        </Card>
      ) : (
        <Card size="lg">
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon" style={{ width: 52, height: 52, background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
              <CalendarCheck size={26} />
            </span>
            <h2 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>4-week review overdue</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {current.daysOverdue} days since the last review. This one needs the full form — open it now or skip for today.
            </p>
          </div>
          <div className="space-y-2">
            <Button block size="lg" onClick={onOpenReview}>Open 4-week review</Button>
            <Button block size="lg" variant="secondary" onClick={skip}>Skip for today</Button>
          </div>
        </Card>
      )}
    </div>,
  );
}
