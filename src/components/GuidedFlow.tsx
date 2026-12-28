import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronLeft, ClipboardCheck, PartyPopper, RotateCcw,
  SkipForward, SprayCan, Thermometer, CalendarCheck, CalendarOff,
  Flame, Snowflake, ShieldAlert, ArrowUp, ArrowDown,
} from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { saveGridEntries } from '../lib/chillerGrid';
import { correctiveSummary } from '../lib/correctiveActions';
import type { SignOff } from '../lib/pinAuth';
import { appendAuditChecked, revalidateSignOff } from '../lib/auditTrail';
import { toast } from '../lib/toast';
import { buildTodayTasks, computeCompliance } from '../lib/todayTasks';
import {
  guidedProgress, nextGuidedIndex, summariseGuided, moveWalkOrder,
  orderUnitsByWalk, GUIDED_PERIOD_LABELS, GUIDED_FLASH_MS,
  type DueKind, type GuidedItem, type GuidedResult,
} from '../lib/guidedFlow';
import { loadGuidedQueue, saveWalkOrder, snoozeGuidedItem, type LoadedGuidedQueue } from '../lib/guidedQueue';
import { filterStaffGroup, filterStaffShift, type StaffGroupId } from '../lib/staffGroups';
import type { Tab } from '../lib/nav';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import CorrectiveActionScreen from './CorrectiveActionScreen';
import PinSignOff from './PinSignOff';
import StaffLockBar from './StaffLockBar';
import VoiceTempButton from './VoiceTempButton';
import TempChips from './TempChips';
import FridgeArt from './FridgeArt';
import { formatTempChip, smartTempChips } from '../lib/tempChips';
import { isInRange } from '../lib/chillerGrid';
import EmptyState from './EmptyState';
import { BetaDrawCheck } from './BetaTransitions';
import { prefersReducedMotion } from '../lib/betaTransitions';
import { photoForUnitName } from '../lib/kaioPhotos';
import '../styles/guided.css';

/* ---- Flat-lime (new design) gate -------------------------------------
 * Track B: the video layout renders ONLY when the beta design toggle is
 * on (html[data-design="new"]); live/old renders the exact previous
 * guided flow. Re-reads on the 'kaio-design' event applyDesign()
 * dispatches, so flipping the toggle swaps layout without a reload. */
function useNewDesign(): boolean {
  const [isNew, setIsNew] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.design === 'new',
  );
  useEffect(() => {
    const sync = () => setIsNew(document.documentElement.dataset.design === 'new');
    sync();
    window.addEventListener('kaio-design', sync);
    return () => window.removeEventListener('kaio-design', sync);
  }, []);
  return isNew;
}

/* Video palette (spec 2026-12-28). Lime fills/bars only; lime-deep text. */
const FL = {
  white: '#ffffff', ink: '#101410', muted: '#5c6656', lime: '#a3e635',
  deep: '#3f6212', pale: '#ecfccb', paleSoft: '#f7fee7', border: '#e7e5e4',
  failBg: '#fee2e2', failText: '#b91c1c',
} as const;
const flCard: React.CSSProperties = {
  background: FL.white, border: `1px solid ${FL.border}`, borderRadius: 20,
  boxShadow: '0 1px 2px rgba(16,20,16,0.04)', color: FL.ink,
};
const flLabel: React.CSSProperties = {
  fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: FL.muted,
};

type Phase = 'boot' | 'pin' | 'flow' | 'corrective' | 'summary';

const DUE_ICONS: Record<DueKind, typeof Flame> = {
  cooking: Flame,
  cooling: Snowflake,
  calibration: Thermometer,
  expiry: ShieldAlert,
  'cleaning-deep': SprayCan,
  'chomp-group': ClipboardCheck,
};

// Summary confetti-lite: fixed burst vectors (no re-render randomness),
// teal/cyan/green with a touch of sun-yellow. CSS-only, reduced-motion off.
const CONFETTI = [
  [-92, -58, -140, '#22d3ee'], [-64, -86, 120, '#14b8a6'], [-30, -102, -90, '#fbbf24'],
  [8, -110, 160, '#22c55e'], [44, -96, -120, '#22d3ee'], [78, -72, 90, '#14b8a6'],
  [104, -34, -160, '#fbbf24'], [-108, -16, 140, '#22c55e'], [112, 8, 110, '#22d3ee'],
  [-96, 30, -110, '#14b8a6'], [88, 44, 150, '#22c55e'], [-58, 62, 80, '#22d3ee'],
  [34, 74, -140, '#fbbf24'], [-12, 84, 120, '#14b8a6'],
] as const;

interface CleaningEntry { id: string; date: string; task: string; cleanedBy: string }
interface DiaryEntryShape {
  openingChecks: boolean[]; closingChecks: boolean[]; notes: string;
  weeklyCleaningDone: boolean; weeklyMaintenanceDone: boolean;
  pestActivity: boolean; pestNotes: string; recorder: string;
}

/**
 * Guided checks: zero-nav auto-start — opening this screen goes straight
 * into the due queue (PIN first only if enabled and no live PIN session),
 * one due item per screen, tap and it saves and the next item comes up
 * automatically. No Start screen, no manual navigation. Out-of-range
 * pauses for corrective action, then the queue resumes by itself. The
 * summary stays until staff tap Done — it never auto-exits, so the
 * walk-order setting on that screen can't vanish mid-edit.
 * Complex due items (cooking/cooling/calibration/expiry/review) are
 * open-the-full-form or skip — never auto-completed here.
 */
export default function GuidedFlow({
  recorder,
  onDone,
  onManageUnits,
  onOpenModule,
  groupFilter = null,
}: {
  recorder: string;
  onDone: () => void;
  onManageUnits: () => void;
  onOpenModule: (tab: Tab) => void;
  /** Staff card run: only this group's items (null = full queue). */
  groupFilter?: StaffGroupId | 'all-staff' | null;
}) {
  const isNew = useNewDesign();
  const scoped = (lq: LoadedGuidedQueue): GuidedItem[] =>
    groupFilter === 'all-staff' ? filterStaffShift(lq.queue.items) : groupFilter ? filterStaffGroup(lq.queue.items, groupFilter) : lq.queue.items;
  const [recheck, setRecheck] = useState(false);
  const [queueTick, setQueueTick] = useState(0);

  const loaded = useMemo(() => {
    void queueTick;
    return loadGuidedQueue({ recheck });
  }, [recheck, queueTick]);
  const { queue, units, closed } = loaded;
  const today = loaded.date;
  const [walkUnits, setWalkUnits] = useState<Unit[]>(loaded.walkUnits);
  useEffect(() => { setWalkUnits(loaded.walkUnits); }, [loaded]);
  const lastTemps = useMemo(() => {
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, [])
      .filter((r) => r.date < today && r.temperature)
      .sort((a, b) => b.date.localeCompare(a.date));
    const map: Record<string, number | null> = {};
    for (const u of units) {
      const rec = records.find((r) => r.unitId === u.id);
      map[u.id] = rec ? parseFloat(rec.temperature) : null;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, today, queueTick]);

  const [phase, setPhase] = useState<Phase>('boot');
  const [items, setItems] = useState<GuidedItem[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<GuidedResult[]>([]);
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  // "Ask every time" mode: a just-entered PIN stamp signs one save only.
  const [signOffConsumed, setSignOffConsumed] = useState(false);
  const [pinTitle, setPinTitle] = useState('Sign in for guided checks');
  // What to do after a mid-flow PIN re-prompt: start the pending queue,
  // resume the current item, or finish the corrective-action save.
  const pinResume = useRef<'begin' | 'flow' | 'corrective-done'>('begin');
  const [flash, setFlash] = useState<string | null>(null);
  // Slide direction for the card animation only (advance = fwd, undo = back).
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [exact, setExact] = useState('');
  // New-design chip selection (tick badge); tap still saves immediately.
  const [picked, setPicked] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashAdvance = useRef<(() => void) | null>(null);
  const pendingItems = useRef<GuidedItem[]>([]);
  const booted = useRef(false);

  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  const current: GuidedItem | undefined = items[index];
  const progress = guidedProgress(index, items.length);

  const begin = (so: SignOff, queueItems: GuidedItem[]) => {
    setSignOff(so);
    setSignOffConsumed(false);
    setItems(queueItems);
    setIndex(0);
    setResults([]);
    setExact('');
    setStartedAt(Date.now());
    setPhase(queueItems.length ? 'flow' : 'summary');
  };

  /**
   * Zero-nav entry: straight into the queue. The captured sign-off is
   * revalidated on every start/restart (M4) — expiry, lock, PIN removal
   * or the absolute session cap force a fresh PIN instead of reusing a
   * stale identity from an earlier run or a long-lived summary screen.
   */
  const beginQueue = (lq: LoadedGuidedQueue, existing?: SignOff | null) => {
    const queueItems = scoped(lq);
    const check = revalidateSignOff(existing ?? signOff, recorder, {
      allowFreshStamp: !signOffConsumed,
    });
    if (!queueItems.length) {
      if (check.ok) setSignOff(check.signOff);
      setItems([]);
      setIndex(0);
      setPhase('summary');
      return;
    }
    if (check.ok) { begin(check.signOff, queueItems); return; }
    pendingItems.current = queueItems;
    pinResume.current = 'begin';
    setPinTitle('Sign in for guided checks');
    setPhase('pin');
  };

  /**
   * Revalidate identity before a save (M4). Returns a fresh stamp to sign
   * with, or null after routing to the PIN prompt — the save does not
   * happen and the current item stays put, so nothing is recorded under
   * an expired/removed/locked identity.
   */
  const ensureSignOff = (resume: 'flow' | 'corrective-done'): SignOff | null => {
    const check = revalidateSignOff(signOff, recorder, {
      allowFreshStamp: !signOffConsumed,
    });
    if (check.ok) {
      setSignOff(check.signOff);
      return check.signOff;
    }
    pinResume.current = resume;
    setPinTitle('Sign in again to continue');
    setPhase('pin');
    return null;
  };

  /** Lock/switch mid-flow: queue and progress stay, identity does not. */
  const lockMidFlow = () => {
    setSignOff(null);
    setSignOffConsumed(true);
    pinResume.current = 'flow';
    setPinTitle('Sign in for guided checks');
    setPhase('pin');
  };

  const restart = (nextRecheck: boolean) => {
    setRecheck(nextRecheck);
    setQueueTick((t) => t + 1);
    beginQueue(loadGuidedQueue({ recheck: nextRecheck }), signOff);
  };

  // Auto-start on open: no Start tap, no double Start.
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (closed) return;
    if (!units.length && !queue.items.length) return; // setup prompt below
    beginQueue(loaded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Summary never auto-exits (audit 2026-12-28): staff read the
  // results, set walk order if needed, and tap Done.

  // Last-value default, shown: pre-fill the exact field with the unit's
  // last recorded temperature. Staff still tap Save & next to confirm it,
  // and can type over it — nothing is saved by the pre-fill itself.
  const currentId = items[index]?.id;
  useEffect(() => {
    if (phase !== 'flow') return;
    const item = items[index];
    if (item?.kind === 'temp') { setExact(item.lastValue?.temperature ?? ''); setPicked(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, phase]);

  const advance = (result: GuidedResult, flashText?: string) => {
    setDir('fwd');
    const nextResults = [...results.filter((r) => r.itemId !== result.itemId), result];
    setResults(nextResults);
    const goNext = () => {
      flashAdvance.current = null;
      flashTimer.current = null;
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
    if (flashText && !prefersReducedMotion()) {
      setFlash(flashText);
      flashAdvance.current = goNext;
      flashTimer.current = setTimeout(goNext, GUIDED_FLASH_MS);
    } else {
      goNext();
    }
  };

  /** Tap the saved flash to move on now instead of waiting it out. */
  const dismissFlash = () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = null;
    const goNext = flashAdvance.current;
    flashAdvance.current = null;
    goNext?.();
  };

  /** Tap a temperature: save immediately, then auto-advance (or pause for corrective). */
  const tapTemp = (unit: Unit, temperature: number) => {
    if (flash) return;
    const so = ensureSignOff('flow');
    if (!so) return;
    const { failed, persisted } = saveGridEntries([{ unit, temperature }], today, so);
    if (!persisted) return; // surfaced by saveGridEntries; stay on this item
    setSignOffConsumed(true);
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

  const applyCorrectiveDone = () => {
    if (current?.kind === 'temp') {
      const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
      const saved = save(
        STORAGE_KEYS.tempRecords,
        records.map((r) =>
          r.unitId === current.unit.id && r.date === today
            ? { ...r, correctiveAction: correctiveSummary(`${current.unit.id}-${today}`) }
            : r,
        ),
      );
      if (!saved) {
        toast.error('The corrective action summary could not be saved on this device. Ask a manager to download a backup export and free up space.', { duration: 8000 });
      }
    }
    setSignOffConsumed(true);
    setDir('fwd');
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

  /** Corrective completion is a save too: revalidate before attaching it. */
  const handleCorrectiveDone = () => {
    if (!ensureSignOff('corrective-done')) return;
    applyCorrectiveDone();
  };

  const skip = () => {
    if (!current || flash) return;
    // "Skip for today" on complex due items really means today: snooze
    // them so auto-start doesn't re-queue them on the next app open.
    if (current.kind === 'due' || current.kind === 'review') snoozeGuidedItem(current.id, today);
    const label =
      current.kind === 'temp' ? current.unit.name
      : current.kind === 'diary' ? current.label
      : current.kind === 'cleaning' ? 'Cleaning'
      : current.kind === 'due' ? current.label
      : '4-week review';
    advance({ itemId: current.id, kind: current.kind, label, outcome: 'skipped' });
  };

  const undoLast = () => {
    if (index === 0 || flash) return;
    setDir('back');
    const prev = items[index - 1];
    setResults((r) => r.filter((x) => x.itemId !== prev.id));
    setExact('');
    setIndex(index - 1);
  };

  const diaryYes = (item: Extract<GuidedItem, { kind: 'diary' }>) => {
    const so = ensureSignOff('flow');
    if (!so) return;
    const all = load<Record<string, DiaryEntryShape>>(STORAGE_KEYS.diaryChecks, {});
    const existed = Boolean(all[today]);
    const entry: DiaryEntryShape = all[today] ?? {
      openingChecks: [false, false, false],
      closingChecks: [false, false, false, false, false],
      notes: '', weeklyCleaningDone: false, weeklyMaintenanceDone: false,
      pestActivity: false, pestNotes: '', recorder: so.staffName || recorder,
    };
    const key = item.phase === 'opening' ? 'openingChecks' : 'closingChecks';
    const sectionLength = item.phase === 'opening' ? 3 : 5;
    const checks = Array.from({ length: sectionLength }, (_, i) => entry[key]?.[i] ?? false);
    const alreadyChecked = checks[item.index];
    checks[item.index] = true;
    all[today] = { ...entry, [key]: checks, recorder: so.staffName || recorder };
    // Record first, audit second, both checked (M14): never audit a
    // diary check that was not persisted, and don't advance on failure.
    if (!save(STORAGE_KEYS.diaryChecks, all)) {
      toast.error('Diary check could not be saved on this device — nothing was recorded. Ask a manager to download a backup export and free up space, then try again.', { duration: 8000 });
      return;
    }
    setSignOffConsumed(true);
    // Back/undo then re-tapping Yes re-saves the same check — don't log it twice.
    if (!alreadyChecked) {
      const sectionComplete = checks.every(Boolean);
      appendAuditChecked(
        so,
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
    const so = ensureSignOff('flow');
    if (!so) return;
    const log = load<CleaningEntry[]>(STORAGE_KEYS.cleaningLog, []);
    const task = 'Daily cleaning (guided checks)';
    // Back/undo then re-tapping Yes must not add a second cleaning entry
    // (or a second audit entry) for the same guided completion.
    if (!log.some((c) => c.date === today && c.task === task)) {
      const entry: CleaningEntry = {
        id: crypto.randomUUID(),
        date: today,
        task,
        cleanedBy: so.staffName || recorder,
      };
      // Record first, audit second, both checked (M14).
      if (!save(STORAGE_KEYS.cleaningLog, [entry, ...log])) {
        toast.error('Cleaning could not be saved on this device — nothing was recorded. Ask a manager to download a backup export and free up space, then try again.', { duration: 8000 });
        return;
      }
      appendAuditChecked(
        so,
        'cleaning',
        entry.id,
        'complete',
        `Cleaning completed: ${task} (${today}, cleaned by ${entry.cleanedBy || 'not recorded'})`,
      );
    }
    setSignOffConsumed(true);
    advance({ itemId: 'cleaning', kind: 'cleaning', label: 'Cleaning', outcome: 'done' }, 'Cleaning saved');
  };

  const wrap = (children: React.ReactNode) => (
    <div className={isNew
      ? 'w-full min-w-0 max-w-[1100px] mx-auto px-4 md:px-6 pt-5 md:pt-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] md:pb-10'
      : 'w-full min-w-0 max-w-2xl mx-auto px-3 min-[400px]:px-4 sm:px-6 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] md:pb-10'}>{children}</div>
  );

  // ---- Closed today: no queue ----
  if (closed) {
    return wrap(
      <AlertBanner variant="info" title="Closed today — checks paused" icon={CalendarOff}>
        No guided checks while the venue is marked closed. Reopen the day on Today if you're trading.
        <div className="mt-3"><Button size="md" onClick={onDone} className="max-w-full whitespace-normal text-center leading-snug">Back to Today</Button></div>
      </AlertBanner>,
    );
  }

  if (!units.length && !queue.items.length && phase !== 'summary') {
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

  // ---- PIN at session start, and again whenever revalidation fails ----
  // forcePrompt: routing here means a PIN must actually be entered; a
  // session that is expired/locked/over-cap must not auto-sign through.
  if (phase === 'pin') {
    return wrap(
      <PinSignOff
        title={pinTitle}
        forcePrompt
        onSigned={(so) => {
          setSignOff(so);
          setSignOffConsumed(false);
          if (pinResume.current === 'begin') {
            begin(so, pendingItems.current);
          } else if (pinResume.current === 'corrective-done') {
            applyCorrectiveDone();
          } else {
            setPhase('flow');
          }
        }}
        onCancel={onDone}
      />,
    );
  }

  if (phase === 'boot') {
    return wrap(
      <p className="text-sm text-center py-10" style={{ color: 'var(--text-muted)' }}>
        Loading {GUIDED_PERIOD_LABELS[queue.period].toLowerCase()}…
      </p>,
    );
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
        temperature={rec ? parseFloat(rec.temperature) : undefined}
        minTemp={current.unit.minTemp}
        maxTemp={current.unit.maxTemp}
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
      <>
      {/* Identity stays visible on the summary too: lock/switch here, and
          Check again revalidates before signing anything else (M4). */}
      <StaffLockBar className="mb-3" onLock={() => setSignOffConsumed(true)} />
      <Card size="lg" className={`g-summary-enter overflow-hidden min-w-0 max-w-full${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
        <div className="flex flex-col items-center text-center gap-3 py-4">
          <span className="g-celebrate">
            <span className="g-celebrate-ring" aria-hidden="true" />
            {s.skipped === 0 && CONFETTI.map(([x, y, r, colour], i) => (
              <span
                key={i}
                className="g-confetti"
                aria-hidden="true"
                style={{
                  background: isNew ? ['#a3e635', '#65a30d', '#bef264', '#3f6212'][i % 4] : colour,
                  animationDelay: `${i * 28}ms`,
                  ['--gx' as string]: `${x}px`,
                  ['--gy' as string]: `${y}px`,
                  ['--gr' as string]: `${r}deg`,
                }}
              />
            ))}
            {/* Beta: checkmark draws in the badge's 56px box; live: PartyPopper badge unchanged. */}
            <BetaDrawCheck
              size={56}
              colour={isNew ? FL.deep : '#22c55e'}
              fallback={(
                <span className="completed-check g-celebrate-badge" style={{ width: 56, height: 56, background: '#22c55e' }}>
                  <PartyPopper size={28} color="#fff" />
                </span>
              )}
            />
          </span>
          <h2 className="text-xl font-semibold leading-tight break-words max-w-full" style={{ color: 'var(--text)' }}>
            {results.length === 0 ? 'All done today' : s.skipped === 0 ? 'All done!' : 'Guided checks finished'}
          </h2>
          {queue.nextDueLabel && (
            <p className="text-sm leading-snug break-words max-w-full" style={{ color: 'var(--text-muted)' }}>Next due: {queue.nextDueLabel}</p>
          )}
          <p className="text-sm leading-snug break-words max-w-full" style={{ color: 'var(--text-muted)' }}>
            {s.tempsLogged} fridge{s.tempsLogged === 1 ? '' : 's'} logged
            {s.tempsLogged > 0 ? ` · ${s.tempsPass} in range` : ''}
            {s.tempsFail > 0 ? ` · ${s.tempsFail} with corrective action` : ''}
            {s.otherDone > 0 ? ` · ${s.otherDone} other check${s.otherDone === 1 ? '' : 's'} done` : ''}
            {s.skipped > 0 ? ` · ${s.skipped} skipped` : ''}
            {elapsed > 0 ? ` · took ${mins > 0 ? `${mins}m ` : ''}${secs}s` : ''}
            {signOff?.signed ? ` · signed by ${signOff.staffName}` : ''}
          </p>
          <p className="text-sm font-semibold leading-snug break-words max-w-full" style={{ color: 'var(--navy)' }}>
            Today's compliance: {compliance.pct}% — {compliance.statusLabel}
          </p>
          {queue.doneUnits.length > 0 && (
            <div className="w-full text-left">
              <p className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--text-faint)' }}>Already logged today</p>
              {queue.doneUnits.map(({ unit, temperature }) => (
                <p key={unit.id} className="text-sm flex justify-between gap-3 min-w-0" style={{ color: 'var(--text-muted)' }}>
                  <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{unit.name}</span><span className="shrink-0 whitespace-nowrap" style={{ color: isNew ? FL.deep : '#22c55e', fontWeight: 600 }}>{temperature}°C ✓</span>
                </p>
              ))}
            </div>
          )}
          {results.length > 0 && (
            <div className="w-full text-left space-y-1 mt-1">
              {results.map((r, i) => (
                <p key={r.itemId} className="text-sm flex justify-between gap-3 g-row-enter" style={{ color: 'var(--text-muted)', animationDelay: `${Math.min(i, 8) * 45}ms` }}>
                  <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{r.label}</span>
                  <span className="shrink-0 whitespace-nowrap text-right" style={{ color: r.outcome === 'pass' || r.outcome === 'done' ? (isNew ? FL.deep : '#22c55e') : r.outcome === 'fail' ? '#ef4444' : 'var(--text-faint)', fontWeight: 600 }}>
                    {r.detail ?? (r.outcome === 'skipped' ? 'Skipped' : 'Done')}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Button block size="lg" icon={Check} onClick={onDone} className="whitespace-normal text-center leading-snug">Done</Button>
          <Button block size="lg" variant="secondary" icon={RotateCcw} onClick={() => restart(false)} className="whitespace-normal text-center leading-snug">
            Check again
          </Button>
          {queue.doneUnits.length > 0 && (
            <Button block size="lg" variant="secondary" icon={Thermometer} onClick={() => restart(true)} className="whitespace-normal text-center leading-snug">
              Re-check fridges already logged
            </Button>
          )}
        </div>
        {walkUnits.length > 1 && (
          <details className="mt-4">
            <summary className="text-sm font-semibold cursor-pointer flex min-h-11 items-center leading-snug" style={{ color: 'var(--navy)' }}>
              Fridge walk order
            </summary>
            <p className="text-xs mt-1 mb-2" style={{ color: 'var(--text-muted)' }}>
              The order fridges come up in guided checks — set it to the order
              staff walk past them. Default is setup order.
            </p>
            <div className="space-y-1">
              {walkUnits.map((unit, i) => (
                <div key={unit.id} className="flex items-center justify-between gap-2 text-sm min-w-0" style={{ color: 'var(--text)' }}>
                  <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{i + 1}. {unit.name}</span>
                  <span className="flex gap-1 shrink-0">
                    <button
                      type="button" aria-label={`Move ${unit.name} earlier`} disabled={i === 0}
                      className="grid place-items-center min-w-11 min-h-11 shrink-0 rounded-lg"
                      style={{ color: i === 0 ? 'var(--text-faint)' : 'var(--navy)' }}
                      onClick={() => {
                        const ids = moveWalkOrder(walkUnits.map((u) => u.id), unit.id, -1);
                        saveWalkOrder(ids);
                        setWalkUnits(orderUnitsByWalk(units, ids));
                      }}
                    ><ArrowUp size={16} /></button>
                    <button
                      type="button" aria-label={`Move ${unit.name} later`} disabled={i === walkUnits.length - 1}
                      className="grid place-items-center min-w-11 min-h-11 shrink-0 rounded-lg"
                      style={{ color: i === walkUnits.length - 1 ? 'var(--text-faint)' : 'var(--navy)' }}
                      onClick={() => {
                        const ids = moveWalkOrder(walkUnits.map((u) => u.id), unit.id, 1);
                        saveWalkOrder(ids);
                        setWalkUnits(orderUnitsByWalk(units, ids));
                      }}
                    ><ArrowDown size={16} /></button>
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </Card>
      </>,
    );
  }

  // ---- Flow: one item per screen ----
  if (!current) return wrap(<Button block size="lg" onClick={onDone} className="whitespace-normal text-center leading-snug">Back to Today</Button>);

  return wrap(
    <div>
      {/* Signed-in identity + lock/switch always visible in the header (M4). */}
      <StaffLockBar
        className="mb-2"
        signOff={signOffConsumed ? null : signOff}
        onLock={lockMidFlow}
      />
      {isNew ? (
        <>
          <div className="flex items-center justify-between gap-1 min-w-0 mb-1" style={{ color: FL.ink }}>
            <button
              type="button"
              onClick={undoLast}
              disabled={index === 0}
              className="text-sm font-bold flex items-center gap-1 min-h-11 px-2 -ml-2 shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#4d7c0f]"
              style={{ color: index === 0 ? '#a8b39e' : FL.deep }}
            >
              <ChevronLeft size={16} /> Back / undo
            </button>
            <p className="fl-label flex-1 min-w-0 text-center truncate px-1" style={flLabel}>
              {GUIDED_PERIOD_LABELS[queue.period]}
            </p>
            <button type="button" onClick={skip}
              className="text-sm font-bold flex items-center gap-1 min-h-11 px-2 -mr-2 shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#4d7c0f]"
              style={{ color: FL.muted }}>
              Skip <SkipForward size={16} />
            </button>
          </div>
          {/* Thin lime progress + step x of y + % (video) */}
          <div className="flex items-center gap-3 mb-4 min-w-0">
            <div className="fl-progress flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: FL.pale }}
              role="progressbar" aria-valuemin={0} aria-valuemax={items.length}
              aria-valuenow={index + (flash ? 1 : 0)} aria-label={progress.label}>
              <div className="h-full rounded-full" style={{
                width: `${items.length ? Math.round(((index + (flash ? 1 : 0)) / items.length) * 100) : 100}%`,
                background: FL.lime, transition: 'width 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
              }} />
            </div>
            <p className="text-[13px] font-bold shrink-0 whitespace-nowrap" style={{ color: FL.muted }}>
              Step {progress.label} · {items.length ? Math.round(((index + 1) / items.length) * 100) : 100}%
            </p>
          </div>
        </>
      ) : (
        <>
      <div className="flex items-center justify-between gap-1 min-w-0 mb-1">
        <button
          type="button"
          onClick={undoLast}
          disabled={index === 0}
          className="text-sm font-semibold flex items-center gap-1 min-h-11 px-2 -ml-2 shrink-0 whitespace-nowrap"
          style={{ color: index === 0 ? 'var(--text-faint)' : 'var(--navy)' }}
        >
          <ChevronLeft size={16} /> Back / undo
        </button>
        <p className="text-[13px] min-[430px]:text-sm font-semibold flex-1 min-w-0 text-center truncate px-1" style={{ color: 'var(--text-muted)' }}>
          {GUIDED_PERIOD_LABELS[queue.period]} · {progress.label}
        </p>
        <button type="button" onClick={skip} className="text-sm font-semibold flex items-center gap-1 min-h-11 px-2 -mr-2 shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
          Skip <SkipForward size={16} />
        </button>
      </div>
      <div className={`g-progress ${items.length > 1 && items.length <= 16 ? 'mb-2' : 'mb-4'}`} role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={index + (flash ? 1 : 0)} aria-label={progress.label}>
        <div
          className="g-progress-fill"
          style={{ transform: `scaleX(${items.length ? (index + (flash ? 1 : 0)) / items.length : 1})` }}
        />
      </div>
      {items.length > 1 && items.length <= 16 && (
        <div className="g-dots mb-4" aria-hidden="true">
          {items.map((item, i) => {
            const done = results.find((r) => r.itemId === item.id);
            const state = i === index && !flash ? 'is-current'
              : done?.outcome === 'skipped' ? 'is-skipped'
              : done || i < index ? 'is-done' : '';
            return <span key={item.id} className={`g-dot ${state}`} />;
          })}
        </div>
      )}
        </>
      )}

      <div className="g-stage">
      {current.kind === 'temp' && isNew ? (
        /* ---- Flat-lime temperature step (video) ----
         * Eyebrow/H1/sub, fridge illustration left (keyed by unit so it
         * slides/pops on every fridge change), question + 2x2 giant chips
         * right. The 2x2 are the four readings closest to the last/normal
         * value; the full smart-chip set (incl. out-of-range + safe limit)
         * stays underneath as "More readings", and exact entry, voice,
         * corrective, PIN and audit paths are the existing ones. Tap a
         * chip = save + advance, exactly as before. */
        (() => {
          const unit = current.unit;
          const span = unit.maxTemp - unit.minTemp;
          const step = span <= 8 ? 0.3 : span <= 16 ? 0.5 : 1;
          const round1 = (n: number) => Math.round(n * 10) / 10;
          const last = current.alreadyLogged
            ? parseFloat(current.alreadyLogged)
            : lastTemps[unit.id];
          const centre = unit.minTemp + span * 0.65;
          const anchor = last !== null && last !== undefined && !isNaN(last) && isInRange(last, unit)
            ? last : centre;
          const start = Math.max(unit.minTemp, Math.min(round1(anchor - step), unit.maxTemp - 3 * step));
          const primary = [0, 1, 2, 3].map((i) => round1(start + i * step));
          const exactNum = exact !== '' && !isNaN(parseFloat(exact)) ? parseFloat(exact) : null;
          const selected = picked ?? exactNum;
          const chip = (n: number, giant: boolean) => {
            const ok = isInRange(n, unit);
            const isSelected = selected !== null && Math.abs(selected - n) < 0.05;
            const isLast = last !== null && last !== undefined && !isNaN(last) && Math.abs(last - n) < 0.05;
            const isLimit = n === unit.maxTemp;
            return (
              <button
                key={`${giant ? 'g' : 'm'}-${n}`}
                type="button"
                className="fl-temp-chip relative flex flex-col items-center justify-center focus-visible:outline-2 focus-visible:outline-[#4d7c0f]"
                aria-pressed={isSelected}
                aria-label={`${formatTempChip(n).replace('°', ' degrees')}, ${ok ? 'in' : 'out of'} safe range${isLast ? ', last recorded' : ''}${isLimit ? ', safe limit' : ''}`}
                style={{
                  minHeight: giant ? 88 : 52,
                  padding: giant ? '12px 8px' : '8px 14px',
                  borderRadius: 16,
                  border: `2px solid ${isSelected ? FL.lime : !ok ? '#fca5a5' : isLast ? FL.deep : FL.border}`,
                  background: isSelected ? FL.pale : !ok ? 'rgba(220,38,38,0.05)' : FL.white,
                  color: ok ? FL.ink : FL.failText,
                  fontWeight: 800,
                  lineHeight: 1.1,
                  transition: 'background 0.15s ease, border-color 0.15s ease, transform 0.15s ease',
                }}
                onClick={() => { setPicked(n); tapTemp(unit, n); }}
              >
                {isSelected && (
                  <span aria-hidden="true"
                    className="absolute -top-2.5 -right-2.5 w-7 h-7 rounded-full flex items-center justify-center"
                    style={{ background: FL.lime, color: FL.ink, border: `2px solid ${FL.white}` }}>
                    <Check size={15} strokeWidth={3.5} />
                  </span>
                )}
                <span className="fl-num" style={{ fontSize: giant ? 32 : 17, letterSpacing: '-0.02em' }}>
                  {formatTempChip(n)}<span style={{ fontSize: giant ? 18 : 12 }}>C</span>
                </span>
                {(isLast || isLimit) && (
                  <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: ok ? FL.deep : FL.failText }}>
                    {isLast ? 'Last' : 'Limit'}
                  </span>
                )}
              </button>
            );
          };
          return (
            <section
              key={current.id}
              aria-label={`${unit.name} temperature check`}
              className={`fl-card ${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'} p-4 min-[400px]:p-5 md:p-7 min-w-0`}
              style={flCard}
            >
              <p className="fl-label" style={flLabel}>Guided Checks</p>
              <h1 className="text-[30px] md:text-[40px] font-extrabold tracking-tight leading-tight mt-1 [overflow-wrap:anywhere]">
                {unit.name}
              </h1>
              <p className="text-[15px] leading-snug mt-1" style={{ color: FL.muted }}>
                Daily temperature check · Safe range {unit.minTemp}°C – {unit.maxTemp}°C
                {current.alreadyLogged
                  ? ` · logged today ${current.alreadyLogged}°C`
                  : current.lastValue
                    ? ` · last logged ${current.lastValue.temperature}°C (${current.lastValue.date})`
                    : ''}
              </p>

              <div className="grid grid-cols-1 min-[768px]:grid-cols-[minmax(230px,40%)_1fr] gap-5 md:gap-8 mt-5 items-start">
                {/* Fridge illustration — remounts per unit for the transition */}
                <div className="rounded-3xl px-4 py-3 min-[768px]:py-6" style={{ background: FL.paleSoft }}>
                  <FridgeArt
                    key={unit.id}
                    name={unit.name}
                    freezer={unit.maxTemp < 0}
                    tempLabel={selected !== null ? `${selected.toFixed(1)}°C` : `${unit.minTemp}–${unit.maxTemp}°C`}
                    tone={selected === null ? 'neutral' : isInRange(selected, unit) ? 'pass' : 'fail'}
                    className="w-full max-w-[190px] min-[768px]:max-w-[290px] mx-auto"
                  />
                </div>

                <div className="min-w-0">
                  <h2 className="text-xl md:text-2xl font-extrabold tracking-tight leading-tight">
                    What is the temperature?
                  </h2>
                  <p className="text-sm leading-snug mt-1 mb-4" style={{ color: FL.muted }}>
                    Tap the reading closest to the fridge display — it saves by itself and the next check comes up.
                  </p>

                  {/* 2x2 giant chips */}
                  <div className="grid grid-cols-2 gap-3" role="group" aria-label={`${unit.name} temperature`}>
                    {primary.map((n) => chip(n, true))}
                  </div>

                  {/* Full smart-chip set: out-of-range, safe limit, last value */}
                  <p className="fl-label mt-5 mb-2" style={flLabel}>More readings</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={`${unit.name} more temperature readings`}>
                    {smartTempChips(unit).map((n) => chip(n, false))}
                  </div>
                  <p className="text-xs leading-snug mt-2" style={{ color: FL.muted }}>
                    Ringed = last recorded · “Limit” = safe limit · red = out of range (corrective action opens).
                  </p>

                  {/* Exact entry — existing path, unchanged */}
                  <div className="flex flex-col min-[400px]:flex-row min-[400px]:items-center gap-2 mt-4 min-w-0">
                    <input
                      type="number"
                      inputMode="decimal"
                      className="kinput min-w-0 w-full"
                      style={{ flex: 1, minHeight: 56, fontSize: 18, borderRadius: 16 }}
                      placeholder="Exact °C e.g. 3.2"
                      aria-label={`${unit.name} exact temperature`}
                      value={exact}
                      onChange={(e) => { setExact(e.target.value); setPicked(null); }}
                    />
                    <Button
                      size="lg"
                      className="w-full min-[400px]:w-auto shrink-0 whitespace-nowrap"
                      disabled={exact === '' || isNaN(parseFloat(exact))}
                      onClick={() => tapTemp(unit, parseFloat(exact))}
                    >
                      Save &amp; next
                    </Button>
                  </div>
                  {current.lastValue && exact === current.lastValue.temperature && picked === null && (
                    <p className="text-xs leading-snug mt-2" style={{ color: FL.muted }}>
                      Last value pre-filled — change it if today&rsquo;s reading is different, then Save &amp; next.
                    </p>
                  )}

                  <div className="mt-4">
                    <VoiceTempButton
                      units={[unit]}
                      confirmLabel="Save & next"
                      onConfirm={(unitId, temp) => { if (unitId === unit.id) tapTemp(unit, temp); }}
                    />
                  </div>
                </div>
              </div>

              {/* Safety strip */}
              <p className="flex items-start gap-2 text-sm font-semibold leading-snug rounded-2xl px-4 py-3 mt-6"
                style={{ background: FL.paleSoft, color: FL.deep }}>
                <ShieldAlert size={18} className="shrink-0 mt-0.5" />
                Safe range {unit.minTemp}–{unit.maxTemp}°C · If outside, stop and tell your manager — corrective action opens automatically.
              </p>
            </section>
          );
        })()
      ) : current.kind === 'temp' ? (
        <Card key={current.id} size="lg" className={`${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
          {(() => { const photo = photoForUnitName(current.unit.name); return (
            <div className="relative overflow-hidden rounded-2xl mb-4" style={{ aspectRatio: '21 / 9' }}>
              <img src={photo.src} alt={`${current.unit.name}: ${photo.alt}`} loading="lazy" decoding="async"
                className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 55%, rgba(6, 42, 52, 0.45))' }} />
            </div>
          ); })()}
          <div className="text-center mb-4">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>
              Tap the temperature — it saves by itself
            </p>
            <h2 className="font-bold tracking-tight text-[clamp(26px,8vw,34px)] [overflow-wrap:anywhere] px-1" style={{ color: 'var(--text)', lineHeight: 1.15 }}>
              {current.unit.name}
            </h2>
            <p className="text-sm leading-snug break-words px-1" style={{ color: 'var(--text-muted)' }}>
              Safe range {current.unit.minTemp}°C – {current.unit.maxTemp}°C
              {current.alreadyLogged
                ? ` · logged today ${current.alreadyLogged}°C`
                : current.lastValue
                  ? ` · last logged ${current.lastValue.temperature}°C (${current.lastValue.date})`
                  : ''}
            </p>
          </div>

          <TempChips
            unit={current.unit}
            variant="guided"
            lastValue={current.alreadyLogged ? parseFloat(current.alreadyLogged) : lastTemps[current.unit.id]}
            onPick={(n) => tapTemp(current.unit, n)}
          />
          <p className="text-xs text-center leading-snug break-words mt-2 px-1" style={{ color: 'var(--text-faint)' }}>
            Ringed = last recorded · yellow ring = safe limit · red = out of range (corrective action)
          </p>

          <div className="flex flex-col min-[400px]:flex-row min-[400px]:items-center gap-2 mt-4 min-w-0">
            <input
              type="number"
              inputMode="decimal"
              className="kinput min-w-0 w-full"
              style={{ flex: 1, minHeight: 52, fontSize: 18 }}
              placeholder="Exact °C e.g. 3.2"
              aria-label={`${current.unit.name} exact temperature`}
              value={exact}
              onChange={(e) => setExact(e.target.value)}
            />
            <Button
              size="lg"
              className="w-full min-[400px]:w-auto shrink-0 whitespace-nowrap"
              disabled={exact === '' || isNaN(parseFloat(exact))}
              onClick={() => tapTemp(current.unit, parseFloat(exact))}
            >
              Save & next
            </Button>
          </div>

          {current.lastValue && exact === current.lastValue.temperature && (
            <p className="text-xs text-center leading-snug break-words mt-2 px-1" style={{ color: 'var(--text-faint)' }}>
              Last value pre-filled — change it if today's reading is different, then Save &amp; next.
            </p>
          )}

          <div className="mt-4">
            <VoiceTempButton
              units={[current.unit]}
              confirmLabel="Save & next"
              onConfirm={(unitId, temp) => { if (unitId === current.unit.id) tapTemp(current.unit, temp); }}
            />
          </div>
        </Card>
      ) : current.kind === 'diary' ? (
        <Card key={current.id} size="lg" className={`${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon" style={{ width: 52, height: 52, background: isNew ? FL.paleSoft : 'rgba(10,94,94,0.12)', color: isNew ? FL.deep : 'var(--navy)' }}>
              <ClipboardCheck size={26} />
            </span>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>
              Daily diary — {current.phase}
            </p>
            <h2 className="text-xl font-semibold leading-tight break-words [overflow-wrap:anywhere] max-w-full" style={{ color: 'var(--text)' }}>{current.label}</h2>
          </div>
          <div className="space-y-2">
            <Button block size="lg" icon={Check} onClick={() => diaryYes(current)} className="whitespace-normal text-center leading-snug">Yes — done</Button>
            <Button block size="lg" variant="secondary" onClick={skip} className="whitespace-normal text-center leading-snug">Not yet — skip</Button>
          </div>
        </Card>
      ) : current.kind === 'cleaning' ? (
        <Card key={current.id} size="lg" className={`${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon" style={{ width: 52, height: 52, background: isNew ? FL.paleSoft : 'rgba(10,94,94,0.12)', color: isNew ? FL.deep : 'var(--navy)' }}>
              <SprayCan size={26} />
            </span>
            <h2 className="text-xl font-semibold leading-tight break-words max-w-full" style={{ color: 'var(--text)' }}>Cleaning done today?</h2>
            <p className="text-sm leading-snug break-words max-w-full" style={{ color: 'var(--text-muted)' }}>Tap yes and it logs today's cleaning, then you're finished.</p>
          </div>
          <div className="space-y-2">
            <Button block size="lg" icon={Check} onClick={cleaningYes} className="whitespace-normal text-center leading-snug">Yes — cleaning done</Button>
            <Button block size="lg" variant="secondary" onClick={skip} className="whitespace-normal text-center leading-snug">Not yet — skip</Button>
          </div>
        </Card>
      ) : current.kind === 'due' ? (
        <Card key={current.id} size="lg" className={`${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon g-icon-pulse" style={{ width: 52, height: 52, background: 'rgba(245,158,11,0.12)', color: '#f59e0b' }}>
              {(() => { const Icon = DUE_ICONS[current.dueKind]; return <Icon size={26} />; })()}
            </span>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>
              Also due
            </p>
            <h2 className="text-xl font-semibold leading-tight break-words [overflow-wrap:anywhere] max-w-full" style={{ color: 'var(--text)' }}>{current.label}</h2>
            <p className="text-sm leading-snug break-words [overflow-wrap:anywhere] max-w-full" style={{ color: 'var(--text-muted)' }}>{current.detail}</p>
          </div>
          <div className="space-y-2">
            <Button block size="lg" onClick={() => onOpenModule(current.tab as Tab)} className="whitespace-normal text-center leading-snug">Open</Button>
            <Button block size="lg" variant="secondary" onClick={skip} className="whitespace-normal text-center leading-snug">Skip for today</Button>
          </div>
        </Card>
      ) : (
        <Card key={current.id} size="lg" className={`${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}${isNew ? ' fl-card' : ''}`} style={isNew ? flCard : undefined}>
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="task-card-icon g-icon-pulse" style={{ width: 52, height: 52, background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
              <CalendarCheck size={26} />
            </span>
            <h2 className="text-xl font-semibold leading-tight break-words max-w-full" style={{ color: 'var(--text)' }}>4-week review overdue</h2>
            <p className="text-sm leading-snug break-words max-w-full" style={{ color: 'var(--text-muted)' }}>
              {current.daysOverdue} days since the last review. This one needs the full form — open it now or skip for today.
            </p>
          </div>
          <div className="space-y-2">
            <Button block size="lg" onClick={() => onOpenModule('review')} className="whitespace-normal text-center leading-snug">Open 4-week review</Button>
            <Button block size="lg" variant="secondary" onClick={skip} className="whitespace-normal text-center leading-snug">Skip for today</Button>
          </div>
        </Card>
      )}
      {flash && (
        <>
        <span className="sr-only" role="status">{flash}</span>
        <button
          type="button"
          className="g-saved-overlay"
          onClick={dismissFlash}
          aria-label={`${flash}. Tap to continue.`}
        >
          <span className="g-tick-wrap" aria-hidden="true">
            <span className="g-tick-ring" />
            {/* Beta: checkmark draw (<=400ms, inside the flash); live: existing tick SVG unchanged. */}
            <BetaDrawCheck
              size={80}
              colour={isNew ? FL.deep : '#22c55e'}
              fallback={(
                <svg width="80" height="80" viewBox="0 0 80 80">
              <circle className="g-tick-circle" cx="40" cy="40" r="34" />
              <path className="g-tick-check" d="M26 41.5 L36 51 L55 30" />
            </svg>
              )}
            />
          </span>
          <span className="g-saved-text">{flash}</span>
          <span className="g-saved-sub">Tap to continue</span>
        </button>
        </>
      )}
      </div>
    </div>,
  );
}
