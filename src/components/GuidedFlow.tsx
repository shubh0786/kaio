import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, ChevronDown, ChevronLeft, ClipboardCheck,
  Info, Lock, PartyPopper, RotateCcw,
  SkipForward, SprayCan, Thermometer, CalendarCheck, CalendarOff,
  Flame, Snowflake, ShieldAlert, ArrowUp, ArrowDown, Minus, Plus, Camera, X,
} from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { saveGridEntries } from '../lib/chillerGrid';
import { correctiveSummary } from '../lib/correctiveActions';
import { clearPinSession, pinsEnabled, type SignOff } from '../lib/pinAuth';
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
import { smartTempChips } from '../lib/tempChips';
import { MAJESTIC_GROUPS, type ChompGroup } from '../lib/chompTemplate';
import { dueTimeLabel } from '../lib/dueTime';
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
  white: 'var(--fl-surface)', ink: 'var(--fl-ink)', muted: 'var(--fl-muted)', lime: 'var(--fl-lime)', onLime: 'var(--fl-on-lime)',
  deep: 'var(--fl-lime-deep)', pale: 'var(--fl-pale)', paleSoft: 'var(--fl-pale-soft)', border: 'var(--fl-border)',
  failBg: 'var(--fl-fail-bg)', failText: 'var(--fl-fail-text)',
} as const;
const flCard: React.CSSProperties = {
  background: FL.white, border: `1px solid ${FL.border}`, borderRadius: 20,
  boxShadow: '0 1px 2px rgba(16,20,16,0.04)', color: FL.ink,
};
const flLabel: React.CSSProperties = {
  fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: FL.muted,
};

const GUIDED_STEPS = ['Start', 'Temperature', 'Visual check', 'Confirm'] as const;

/**
 * Video step footer, mapped to the real queue phases: Start = PIN/boot,
 * Temperature = fridge temperature items, Visual check = diary / cleaning /
 * due / review items, Confirm = the summary. Display only — staff still
 * cannot navigate by tapping it (guided checks stay zero-nav).
 */
function StepFooter({ active }: { active: number }) {
  return (
    <ol className="flex items-center gap-1.5 sm:gap-3 mt-5 px-0.5" aria-label={`Guided checks progress: ${GUIDED_STEPS[active]}`}>
      {GUIDED_STEPS.map((label, i) => {
        const done = i < active;
        const current = i === active;
        return (
          <li key={label} className="flex items-center gap-1.5 sm:gap-3 min-w-0" style={i < GUIDED_STEPS.length - 1 ? { flex: '1 1 auto' } : undefined}>
            <span className="flex items-center gap-1.5 shrink-0">
              <span
                aria-hidden="true"
                className="grid place-items-center w-5 h-5 rounded-full shrink-0"
                style={{
                  border: `2px solid ${done || current ? FL.lime : '#d6d3d1'}`,
                  background: done ? FL.lime : FL.white,
                  color: done ? FL.onLime : FL.ink,
                }}
              >
                {done ? <Check size={12} strokeWidth={3.5} /> : current ? <span className="w-2 h-2 rounded-full" style={{ background: FL.lime }} /> : null}
              </span>
              <span
                aria-current={current ? 'step' : undefined}
                className="text-[11px] sm:text-[13px] whitespace-nowrap pb-0.5"
                style={{
                  color: current ? FL.ink : FL.muted,
                  fontWeight: current ? 800 : 600,
                  borderBottom: current ? `2px solid ${FL.lime}` : '2px solid transparent',
                }}
              >
                {label}
              </span>
            </span>
            {i < GUIDED_STEPS.length - 1 && (
              <span aria-hidden="true" className="h-px flex-1 min-w-[8px]" style={{ background: done ? FL.lime : FL.border }} />
            )}
          </li>
        );
      })}
    </ol>
  );
}


/** Sticky thumb-reachable footer: Skip left, big lime Done right. */
function StickyDone({ doneLabel, onDone, doneDisabled, onSkip, skipLabel = 'Skip' }: {
  doneLabel: string; onDone: () => void; doneDisabled?: boolean;
  onSkip?: () => void; skipLabel?: string;
}) {
  return (
    <div className="fixed left-0 right-0 bottom-0 z-[60] px-4 pt-3"
      style={{ paddingBottom: 'calc(0.85rem + env(safe-area-inset-bottom, 0px))',
        background: 'linear-gradient(180deg, transparent, var(--fl-paper, #f7f7f5) 35%)' }}>
      <div className="max-w-[1100px] mx-auto flex gap-3">
        {onSkip && (
          <button type="button" onClick={onSkip}
            className="min-h-[60px] px-5 shrink-0 rounded-full text-[16px] font-bold focus-visible:outline-2 focus-visible:outline-[#171717]"
            style={{ background: FL.white, border: `1px solid ${FL.border}`, color: FL.ink }}>
            {skipLabel}
          </button>
        )}
        <button type="button" onClick={onDone} disabled={doneDisabled}
          className="flex-1 min-w-0 min-h-[60px] px-3 rounded-full flex items-center justify-center gap-2 text-[16px] sm:text-[18px] font-extrabold shadow-lg focus-visible:outline-2 focus-visible:outline-[#171717] disabled:opacity-40"
          style={{ background: FL.lime, color: FL.onLime }}>
          <Check size={21} strokeWidth={3} aria-hidden="true" className="shrink-0" /> <span className="truncate">{doneLabel}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Task checklist — the easy pattern staff know: every job is a row with
 * a square checkbox. Select all saves every job straight away (no Done
 * tap); Clear all unticks straight away. Done is only for a partial
 * tick. Unticked jobs are NOT marked done — they stay due and come back.
 */
export interface ChecklistItem { id: string; label: string; sub?: string; dueTime?: string; description?: string }

function TaskChecklist({ title, items, onComplete, onSkip }: {
  title: string;
  items: ChecklistItem[];
  onComplete: (tickedIds: string[]) => void;
  onSkip: () => void;
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [sheetItem, setSheetItem] = useState<ChecklistItem | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('kaio-checklist-photos') ?? '{}') as Record<string, string>; }
    catch { return {}; }
  });
  const all = items.length > 0 && ticked.size === items.length;
  const toggle = (id: string) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <section aria-label={`${title} checklist`} className="fl-card p-4 sm:p-6" style={flCard}>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex-1 min-w-[200px]">
          <h2 className="text-[20px] font-extrabold leading-tight" style={{ color: FL.ink }}>{title}</h2>
          <p className="text-sm mt-0.5 leading-snug" style={{ color: FL.muted }}>
            Tick jobs you have done, then Done. Or tap Select all — it saves
            everything straight away, no Done needed. {ticked.size} of {items.length} ticked.
          </p>
        </div>
        <button type="button"
          onClick={() => {
            if (all) { setTicked(new Set()); return; } // Clear all: unticks instantly, no Done
            const ids = items.map((i) => i.id);
            setTicked(new Set(ids));
            onComplete(ids); // Select all: saves + auto-next, no Done tap
          }}
          aria-pressed={all}
          className="min-h-[56px] px-5 rounded-full flex items-center gap-2.5 text-[16px] font-extrabold focus-visible:outline-2 focus-visible:outline-[#171717]"
          style={all
            ? { background: FL.white, border: `1.5px solid ${FL.border}`, color: FL.ink }
            : { background: FL.lime, color: FL.onLime, border: `1.5px solid ${FL.lime}` }}>
          <span aria-hidden="true" className="grid place-items-center w-6 h-6 rounded-[6px] shrink-0"
            style={all
              ? { background: FL.lime, color: FL.onLime }
              : { background: 'transparent', border: `2px solid ${FL.onLime}`, color: 'transparent' }}>
            <Check size={16} strokeWidth={3.5} />
          </span>
          {all ? 'Clear all' : 'Select all — done'}
        </button>
      </div>
      <div className="h-2 rounded-full overflow-hidden mb-4" style={{ background: FL.border }}
        role="progressbar" aria-valuenow={ticked.size} aria-valuemin={0} aria-valuemax={items.length}
        aria-label={`${title} progress`}>
        <div className="h-full rounded-full" style={{ width: `${items.length ? (ticked.size / items.length) * 100 : 0}%`, background: FL.lime, transition: 'width 300ms ease' }} />
      </div>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5 list-none p-0 m-0">
        {items.map((item) => {
          const on = ticked.has(item.id);
          return (
            <li key={item.id}>
              <div onClick={() => toggle(item.id)} role="checkbox" aria-checked={on} tabIndex={0}
                onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(item.id); } }}
                aria-label={`${item.label}${on ? ', ticked done' : ', not ticked'}`}
                className="w-full min-h-[60px] text-left rounded-2xl px-4 py-3 flex items-center gap-3.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#171717]"
                style={{
                  background: on ? FL.pale : FL.white,
                  border: `1.5px solid ${on ? FL.lime : FL.border}`,
                  color: FL.ink, transition: 'background 150ms ease, border-color 150ms ease',
                }}>
                <span aria-hidden="true" className="grid place-items-center w-9 h-9 rounded-[9px] shrink-0"
                  style={on
                    ? { background: FL.lime, color: FL.onLime, border: `2px solid ${FL.lime}` }
                    : { background: FL.white, border: `2px solid ${FL.border}`, color: 'transparent' }}>
                  <Check size={22} strokeWidth={3.5} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[16px] font-bold leading-snug" style={on ? { textDecoration: 'line-through', opacity: 0.65 } : undefined}>
                    {item.label}
                  </span>
                  {item.sub && (
                    <span className="block text-xs mt-0.5" style={{ color: FL.muted }}>{item.sub}</span>
                  )}
                  {item.dueTime && (() => { const d = dueTimeLabel(item.dueTime); return (
                    <span className="inline-block text-[11px] font-extrabold rounded-full px-2 py-0.5 mt-1.5"
                      style={d.overdue
                        ? { background: FL.failBg, color: FL.failText }
                        : { background: FL.pale, color: FL.deep }}>
                      {d.text}
                    </span> ); })()}
                </span>
                <span className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-xs font-extrabold uppercase tracking-wide" style={{ color: on ? FL.deep : FL.muted }}>
                    {on ? 'Done' : 'To do'}
                  </span>
                  <button type="button" aria-label={`Details for ${item.label}`}
                    onClick={(e) => { e.stopPropagation(); setSheetItem(item); }}
                    className="text-xs font-bold underline underline-offset-2 min-h-[32px] px-1"
                    style={{ color: FL.muted }}>
                    Details
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {sheetItem && (() => {
        const on = ticked.has(sheetItem.id);
        const d = sheetItem.dueTime ? dueTimeLabel(sheetItem.dueTime) : null;
        const photoKey = `${new Date().toISOString().slice(0, 10)}:${sheetItem.id}`;
        const photo = photos[photoKey];
        const attachPhoto = (file: File) => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.min(1, 800 / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
            const next = { ...photos, [photoKey]: dataUrl };
            try { localStorage.setItem('kaio-checklist-photos', JSON.stringify(next)); } catch { /* quota: keep preview only */ }
            setPhotos(next);
            URL.revokeObjectURL(img.src);
          };
          img.src = URL.createObjectURL(file);
        };
        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={sheetItem.label}
            style={{ background: 'rgba(0,0,0,0.45)' }} onClick={() => setSheetItem(null)}>
            <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 pb-6 max-h-[88vh] overflow-y-auto"
              style={{ background: FL.white, color: FL.ink }} onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start gap-3">
                <h3 className="flex-1 text-[20px] font-extrabold leading-tight">{sheetItem.label}</h3>
                <button type="button" aria-label="Close details" onClick={() => setSheetItem(null)}
                  className="grid place-items-center w-11 h-11 rounded-full shrink-0" style={{ border: `1px solid ${FL.border}` }}>
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
              {d && <p className="mt-2"><span className="inline-block text-xs font-extrabold rounded-full px-2.5 py-1"
                style={d.overdue ? { background: FL.failBg, color: FL.failText } : { background: FL.pale, color: FL.deep }}>{d.text}</span></p>}
              <p className="text-[15px] leading-relaxed mt-3" style={{ color: FL.muted }}>
                {sheetItem.description ?? sheetItem.sub ?? 'Check this job is done properly, then tap Yes.'}
              </p>
              {photo ? (
                <img src={photo} alt={`Photo evidence for ${sheetItem.label}`} className="w-full rounded-2xl mt-4 max-h-56 object-cover" />
              ) : null}
              <label className="mt-4 flex items-center justify-center gap-2 min-h-[52px] rounded-full font-bold cursor-pointer"
                style={{ border: `1.5px dashed ${FL.border}`, color: FL.ink }}>
                <Camera size={19} aria-hidden="true" /> {photo ? 'Replace photo' : 'Add photo (optional)'}
                <input type="file" accept="image/*" capture="environment" className="sr-only"
                  aria-label={`Add photo for ${sheetItem.label}`}
                  onChange={(e) => { const file = e.target.files?.[0]; if (file) attachPhoto(file); }} />
              </label>
              <p className="text-[17px] font-extrabold mt-5">Is this job done?</p>
              <div className="flex gap-3 mt-2.5">
                <button type="button"
                  onClick={() => { if (on) toggle(sheetItem.id); setSheetItem(null); }}
                  className="flex-1 min-h-[60px] rounded-full text-[17px] font-extrabold"
                  style={{ background: FL.white, border: `1.5px solid ${FL.border}`, color: FL.ink }}>
                  No — not yet
                </button>
                <button type="button"
                  onClick={() => { if (!on) toggle(sheetItem.id); setSheetItem(null); }}
                  className="flex-1 min-h-[60px] rounded-full flex items-center justify-center gap-2 text-[17px] font-extrabold"
                  style={{ background: FL.lime, color: FL.onLime }}>
                  <Check size={20} strokeWidth={3} aria-hidden="true" /> Yes — done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      <StickyDone
        doneLabel={all ? 'Done — all complete' : ticked.size ? `Done · ${ticked.size}/${items.length}` : 'Tick jobs, then Done'}
        doneDisabled={ticked.size === 0}
        onDone={() => onComplete(items.filter((i) => ticked.has(i.id)).map((i) => i.id))}
        onSkip={onSkip}
        skipLabel="Back"
      />
    </section>
  );
}

function GroupChecklist({ group, onComplete, onSkip }: {
  group: ChompGroup;
  onComplete: (tickedLabels: string[]) => void;
  onSkip: () => void;
}) {
  return (
    <TaskChecklist
      title={group.label}
      items={group.items.map((i) => ({
        id: i.id, label: i.label, dueTime: i.dueTime,
        sub: i.frequency === 'weekly' ? 'Weekly job' : 'Daily job',
        description: `${i.label} — ${i.frequency} job for ${group.label}. Do it properly, add a photo if it helps, then tap Yes.`,
      }))}
      onComplete={(ids) => onComplete(group.items.filter((i) => ids.includes(i.id)).map((i) => i.label))}
      onSkip={onSkip}
    />
  );
}

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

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
  // New-design chip selection: tap selects (tick badge), Continue saves.
  const [picked, setPicked] = useState<number | null>(null);
  // Exact entry / other readings / voice live behind this toggle (video
  // layout has no clutter grid under the 2x2 chips).
  const [showExact, setShowExact] = useState(false);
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
    if (item?.kind === 'temp') {
      // Old design pre-fills the last value for Save & next; the video
      // layout starts with nothing selected so Continue stays disabled
      // until staff actually pick a reading.
      setExact(isNew ? '' : item.lastValue?.temperature ?? '');
      setPicked(null);
      setShowExact(false);
    }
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

  /**
   * Advance past several completed items at once (checkbox list Done):
   * jumps to the next item that was not ticked, so unticked jobs come
   * straight back in this run and stay due afterwards. No unticked
   * items left = summary, whose Done returns to the staff home.
   */
  const advanceMany = (doneResults: GuidedResult[], flashText: string) => {
    setDir('fwd');
    const doneIds = new Set(doneResults.map((r) => r.itemId));
    setResults((prev) => [...prev.filter((r) => !doneIds.has(r.itemId)), ...doneResults]);
    const goNext = () => {
      flashAdvance.current = null;
      flashTimer.current = null;
      setFlash(null);
      setExact('');
      const next = items.findIndex((it, i) => i > index && !doneIds.has(it.id));
      if (next === -1) {
        setElapsed(startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0);
        setPhase('summary');
      } else {
        setIndex(next);
      }
    };
    if (!prefersReducedMotion()) {
      setFlash(flashText);
      flashAdvance.current = goNext;
      flashTimer.current = setTimeout(goNext, GUIDED_FLASH_MS);
    } else {
      goNext();
    }
  };

  /** Tap a temperature: save immediately, then auto-advance (or pause for corrective). */
  const tapTemp = (unit: Unit, temperature: number) => {
    if (flash || !Number.isFinite(temperature)) return;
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

  // Exact temperature: no Next/Continue tap — auto-save after a short
  // typing pause (Enter also saves immediately). New design starts exact
  // empty, so a pre-filled last value never auto-saves.
  const exactTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (phase !== 'flow' || current?.kind !== 'temp' || exact === '') return;
    const n = parseFloat(exact);
    if (!isNew && current.lastValue && exact === current.lastValue.temperature) return;
    if (isNaN(n) || n < -40 || n > 60) return;
    if (exactTimer.current) clearTimeout(exactTimer.current);
    const unit = current.unit;
    exactTimer.current = setTimeout(() => tapTemp(unit, n), 1200);
    return () => { if (exactTimer.current) clearTimeout(exactTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exact, currentId, phase, isNew]);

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

  /**
   * Checkbox-list Done for opening/closing diary checks: records only
   * the ticked checks (one save, audit per newly ticked check), then
   * returns to the next check. Unticked checks stay false in the diary,
   * so they remain due on the staff home.
   */
  const diaryChecklistComplete = (
    phaseItems: Extract<GuidedItem, { kind: 'diary' }>[],
    tickedIds: string[],
  ) => {
    const so = ensureSignOff('flow');
    if (!so || !phaseItems.length) return;
    const ticked = phaseItems.filter((i) => tickedIds.includes(i.id));
    if (!ticked.length) return;
    const phase = phaseItems[0].phase;
    const all = load<Record<string, DiaryEntryShape>>(STORAGE_KEYS.diaryChecks, {});
    const existed = Boolean(all[today]);
    const entry: DiaryEntryShape = all[today] ?? {
      openingChecks: [false, false, false],
      closingChecks: [false, false, false, false, false],
      notes: '', weeklyCleaningDone: false, weeklyMaintenanceDone: false,
      pestActivity: false, pestNotes: '', recorder: so.staffName || recorder,
    };
    const key = phase === 'opening' ? 'openingChecks' : 'closingChecks';
    const sectionLength = phase === 'opening' ? 3 : 5;
    const checks = Array.from({ length: sectionLength }, (_, i) => entry[key]?.[i] ?? false);
    const newly = ticked.filter((i) => !checks[i.index]);
    for (const i of ticked) checks[i.index] = true;
    all[today] = { ...entry, [key]: checks, recorder: so.staffName || recorder };
    if (!save(STORAGE_KEYS.diaryChecks, all)) {
      toast.error('Diary checks could not be saved on this device — nothing was recorded. Ask a manager to download a backup export and free up space, then try again.', { duration: 8000 });
      return;
    }
    setSignOffConsumed(true);
    const sectionComplete = checks.every(Boolean);
    for (const i of newly) {
      appendAuditChecked(
        so, 'diary', today,
        sectionComplete ? 'complete' : existed ? 'edit' : 'create',
        `Daily diary ${today}: ${phase} check completed — "${i.label}" (guided checklist)` +
          (sectionComplete ? ` (all ${phase} checks complete)` : ''),
      );
    }
    advanceMany(
      ticked.map((i) => ({ itemId: i.id, kind: 'diary' as const, label: i.label, outcome: 'done' as const })),
      ticked.length === phaseItems.length
        ? `${phase === 'opening' ? 'Opening' : 'Closing'} checks saved`
        : `${ticked.length}/${phaseItems.length} saved — rest stay due`,
    );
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


  /** Grouped checklist Done: record ticked jobs, audit, auto-next. */
  const groupComplete = (group: ChompGroup, tickedLabels: string[]) => {
    const so = ensureSignOff('flow');
    if (!so || !current) return;
    const log = load<CleaningEntry[]>(STORAGE_KEYS.cleaningLog, []);
    const task = `${group.label} checklist (guided): ${tickedLabels.length}/${group.items.length} — ${tickedLabels.join('; ')}`;
    if (!log.some((c) => c.date === today && c.task === task)) {
      const entry: CleaningEntry = {
        id: crypto.randomUUID(), date: today, task,
        cleanedBy: so.staffName || recorder,
      };
      if (!save(STORAGE_KEYS.cleaningLog, [entry, ...log])) {
        toast.error('Checklist could not be saved on this device — nothing was recorded. Ask a manager to download a backup export and free up space, then try again.', { duration: 8000 });
        return;
      }
      appendAuditChecked(so, 'cleaning', entry.id, 'complete',
        `${group.label} checklist completed: ${tickedLabels.length}/${group.items.length} jobs (${today}, by ${entry.cleanedBy || 'not recorded'})`);
    }
    setSignOffConsumed(true);
    advance(
      { itemId: current.id, kind: current.kind, label: `${group.label} checklist`, outcome: 'done', detail: `${tickedLabels.length}/${group.items.length} jobs` },
      tickedLabels.length === group.items.length ? `${group.label} saved` : `${tickedLabels.length}/${group.items.length} saved — rest stay due`,
    );
  };

  /* Single-header video layout: while guided checks are mounted in the
   * new design, the shell's own "Back · Guided checks" detail/top bar is
   * hidden (it duplicated the guided header); the guided header's chevron
   * is the exit. Scoped to this screen's lifetime and to data-design=new,
   * so the old design and every other screen keep their shell bars. */
  const shellStyle = isNew ? (
    <style>{`
      html[data-design="new"] .kaio-detailbar,
      html[data-design="new"] .kaio-topbar { display: none !important; }
      .gf-temp-grid {
        display: grid; align-items: start; column-gap: 1rem;
        grid-template-columns: 104px minmax(0, 1fr);
        grid-template-areas: "fridge question" "chips chips";
      }
      .gf-area-fridge { grid-area: fridge; }
      .gf-area-question { grid-area: question; }
      .gf-area-chips { grid-area: chips; }
      @media (min-width: 768px) {
        .gf-temp-grid {
          column-gap: 2rem;
          grid-template-columns: minmax(230px, 38%) minmax(0, 1fr);
          grid-template-areas: "fridge question" "fridge chips";
        }
      }
    `}</style>
  ) : null;

  const wrap = (children: React.ReactNode) => (
    <div className={isNew
      ? 'w-full min-w-0 max-w-[980px] mx-auto px-4 md:px-6 pt-4 md:pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] md:pb-32'
      : 'w-full min-w-0 max-w-2xl mx-auto px-3 min-[400px]:px-4 sm:px-6 pt-5 pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] md:pb-32'}>{shellStyle}{children}</div>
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
      <>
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
      />
      {isNew && <StepFooter active={0} />}
      </>,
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
      <>
      {shellStyle}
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
      </>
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
                  background: isNew ? ['#171717', '#78716c', '#d6d3d1', '#404040'][i % 4] : colour,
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
      {isNew && <StepFooter active={3} />}
      </>,
    );
  }

  // ---- Flow: one item per screen ----
  if (!current) return wrap(<Button block size="lg" onClick={onDone} className="whitespace-normal text-center leading-snug">Back to Today</Button>);

  /* Single guided header (video): eyebrow / H1 / sub for the current item,
   * Step pill + avatar on the right. The shell bar is hidden above, so
   * this is the only header on screen. */
  const dueGroup = current.kind === 'due'
    ? MAJESTIC_GROUPS.find((g) => current.id === `due-chomp-${g.id}`) : undefined;
  const headerTitle =
    current.kind === 'temp' ? current.unit.name
    : current.kind === 'diary' ? `${current.phase === 'opening' ? 'Opening' : 'Closing'} checks`
    : current.kind === 'cleaning' ? 'Cleaning'
    : dueGroup ? dueGroup.label
    : current.kind === 'due' ? current.label
    : '4-week review';
  const headerSub =
    current.kind === 'temp'
      ? `Temperature check · ${current.unit.name}` +
        (current.alreadyLogged ? ` · logged today ${current.alreadyLogged}°C` : '')
      : current.kind === 'diary' ? `Daily diary · visual check · ${current.phase}`
      : current.kind === 'cleaning' ? 'Daily cleaning check'
      : current.kind === 'due' ? GUIDED_PERIOD_LABELS[queue.period]
      : `${current.daysOverdue} days since the last review`;
  const bannerKicker =
    current.kind === 'temp' ? 'Now checking temperature'
    : current.kind === 'diary' ? 'Now doing'
    : current.kind === 'cleaning' ? 'Now doing'
    : 'Now doing';
  const recordLabel =
    current.kind === 'temp' ? 'Record temperature'
    : current.kind === 'diary' || current.kind === 'cleaning' ? 'Visual check'
    : 'Also due';
  const pct = items.length ? Math.round(((index + 1) / items.length) * 100) : 100;
  /* Avatar (video "JM"): the signed-in staff member when PIN sign-off is
   * live, else the recorder. Tapping it is the lock/switch control the
   * StaffLockBar provided (M4) — clear the PIN session, re-prompt, queue
   * and progress stay put. */
  const avatarName = (!signOffConsumed && signOff?.signed ? signOff.staffName : '') || recorder.trim();
  const pinsOn = pinsEnabled();

  return wrap(
    <div>
      {isNew ? (
        <header style={{ color: FL.ink }}>
          {/* Big banner: staff instantly see WHICH check they are doing. */}
          <div className="kaio-banner rounded-[24px] px-5 py-5 md:px-7 md:py-6 mb-4"
            style={{
              background: 'linear-gradient(135deg, #0f2e2b 0%, #0f766e 58%, #14b8a6 100%)',
              color: '#fff', boxShadow: '0 12px 28px rgba(15,118,110,0.28)',
            }}>
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onDone}
              aria-label="Exit guided checks"
              className="grid place-items-center w-11 h-11 rounded-full shrink-0 mt-1 focus-visible:outline-2 focus-visible:outline-white"
              style={{ background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.35)', color: '#fff' }}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-extrabold uppercase tracking-[0.14em] leading-snug" style={{ color: '#99f6e4' }}>{bannerKicker}</p>
              <h1 className="text-[34px] md:text-[44px] font-extrabold tracking-tight leading-[1.05] mt-1 [overflow-wrap:anywhere]">
                {headerTitle}
              </h1>
              <p className="text-[15px] md:text-[16px] font-semibold leading-snug mt-1.5 [overflow-wrap:anywhere]" style={{ color: 'rgba(255,255,255,0.88)' }}>
                {headerSub}
              </p>
            </div>
            <div className="flex items-start gap-2 shrink-0 mt-1">
              <div
                className="rounded-full px-3.5 py-1.5"
                style={{ background: '#fff', border: '1px solid rgba(255,255,255,0.4)', color: '#171717' }}
                aria-label={`Step ${index + 1} of ${items.length}`}
              >
                <span className="block text-[12px] md:text-[13px] font-bold whitespace-nowrap leading-tight">
                  Step {index + 1} of {items.length}
                </span>
                <span aria-hidden="true" className="block h-1 rounded-full mt-1 overflow-hidden" style={{ background: FL.border }}>
                  <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: FL.lime }} />
                </span>
              </div>
              {pinsOn ? (
                <button
                  type="button"
                  onClick={() => { clearPinSession(); lockMidFlow(); }}
                  aria-label={avatarName ? `Signed in as ${avatarName} — lock / switch user` : 'Not signed in — sign in with PIN'}
                  title={avatarName ? `Signed in as ${avatarName} — lock / switch` : 'Sign in with PIN'}
                  className="grid place-items-center w-11 h-11 rounded-full shrink-0 text-[14px] font-extrabold focus-visible:outline-2 focus-visible:outline-[#171717]"
                  style={{ background: FL.lime, color: FL.onLime }}
                >
                  {avatarName ? initialsOf(avatarName) : <Lock size={18} />}
                </button>
              ) : avatarName ? (
                <span
                  aria-hidden="true"
                  className="grid place-items-center w-11 h-11 rounded-full shrink-0 text-[14px] font-extrabold"
                  style={{ background: FL.lime, color: FL.onLime }}
                >
                  {initialsOf(avatarName)}
                </span>
              ) : null}
            </div>
          </div>
          </div>
          {/* Progress: fill = current step, % right. */}
          <div
            className="h-2 rounded-full overflow-hidden mt-4"
            style={{ background: FL.border }}
            role="progressbar" aria-valuemin={0} aria-valuemax={items.length}
            aria-valuenow={index + 1} aria-label={progress.label}
          >
            <div className="h-full rounded-full" style={{
              width: `${pct}%`, background: FL.lime,
              transition: 'width 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
            }} />
          </div>
          <div className="flex items-baseline justify-between gap-3 mt-2 mb-4 min-w-0">
            <p className="text-[13px] font-semibold min-w-0" style={{ color: FL.muted }}>
              {index + 1} of {items.length} — {recordLabel}
            </p>
            <p className="text-[13px] font-extrabold shrink-0" style={{ color: FL.deep }}>{pct}%</p>
          </div>
        </header>
      ) : (
        <>
      {/* Signed-in identity + lock/switch always visible in the header (M4). */}
      <StaffLockBar
        className="mb-2"
        signOff={signOffConsumed ? null : signOff}
        onLock={lockMidFlow}
      />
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
        /* ---- Flat-lime temperature step (video f06) ----
         * Header/progress live above the card (single header). Inside the
         * white card: pale fridge illustration left (keyed by unit so it
         * slides/pops on every fridge change), question + 2x2 giant chips
         * right, safety strip underneath. Tap a chip = select it only;
         * Continue saves through the existing tapTemp path (corrective,
         * PIN revalidation and audit unchanged) and advances. The full
         * smart-chip set (incl. out-of-range + safe limit), exact entry
         * and voice sit behind "Enter exact temperature" — no clutter
         * grid under the 2x2. On phone the fridge shrinks to a small
         * top-left tile beside the question, chips full-width below. */
        (() => {
          const unit = current.unit;
          const span = unit.maxTemp - unit.minTemp;
          const step = span <= 8 ? 0.3 : span <= 16 ? 0.5 : 1;
          const round1 = (n: number) => Math.round(n * 10) / 10;
          const last = current.alreadyLogged
            ? parseFloat(current.alreadyLogged)
            : lastTemps[unit.id];
          const centre = round1(unit.minTemp + span * 0.65);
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
                className={`relative flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[#171717] ${
                  giant ? 'min-h-[64px] md:min-h-[80px] px-2 py-2.5' : 'min-h-[48px] px-3.5 py-2'
                }`}
                aria-pressed={isSelected}
                aria-label={`${n.toFixed(1)} degrees Celsius, ${ok ? 'in' : 'out of'} safe range${isLast ? ', last recorded' : ''}${isLimit ? ', safe limit' : ''}`}
                style={{
                  borderRadius: 16,
                  border: `${isSelected ? 2 : 1.5}px solid ${isSelected ? FL.lime : !ok ? '#fca5a5' : FL.border}`,
                  background: isSelected ? FL.pale : !ok ? 'rgba(220,38,38,0.05)' : FL.white,
                  color: ok ? FL.ink : FL.failText,
                  fontWeight: 800,
                  lineHeight: 1.1,
                  fontVariantNumeric: 'tabular-nums',
                  transition: 'background 0.15s ease, border-color 0.15s ease, transform 0.15s ease',
                }}
                onClick={() => { setPicked(n); setExact(''); tapTemp(unit, n); }}
              >
                {isSelected && (
                  <span aria-hidden="true"
                    className="absolute -top-2.5 -right-2.5 w-7 h-7 rounded-full flex items-center justify-center z-10"
                    style={{ background: FL.lime, color: FL.onLime, border: `2px solid ${FL.white}` }}>
                    <Check size={15} strokeWidth={3.5} />
                  </span>
                )}
                <span style={{ fontSize: giant ? 'clamp(22px, 3.4vw, 28px)' : 16, letterSpacing: '-0.02em' }}>
                  {n.toFixed(1)} °C
                </span>
              </button>
            );
          };
          return (
            <>
            <section
              key={current.id}
              aria-label={`${unit.name} temperature check`}
              className={`fl-card ${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'} p-4 min-[400px]:p-5 md:p-7 min-w-0`}
              style={flCard}
            >
              <div className="gf-temp-grid">
                {/* Fridge illustration — remounts per unit for the transition */}
                <div className="gf-area-fridge rounded-3xl px-2 py-2 md:px-4 md:py-5 self-stretch flex items-center" style={{ background: FL.paleSoft }}>
                  <FridgeArt
                    key={unit.id}
                    name={unit.name}
                    freezer={unit.maxTemp < 0}
                    tempLabel={selected !== null ? `${selected.toFixed(1)} °C` : `${unit.minTemp}–${unit.maxTemp} °C`}
                    tone={selected === null ? 'neutral' : isInRange(selected, unit) ? 'pass' : 'fail'}
                    className="w-full max-w-[104px] md:max-w-[250px] mx-auto"
                  />
                </div>

                <div className="gf-area-question min-w-0 pt-1 md:pt-2">
                  <h2 className="text-xl md:text-2xl font-extrabold tracking-tight leading-tight">
                    What is the temperature?
                  </h2>
                  <p className="text-sm leading-snug mt-1" style={{ color: FL.muted }}>
                    Tap the reading closest to the fridge display — it saves and moves to the next check automatically.
                  </p>
                </div>

                <div className="gf-area-chips min-w-0 mt-4 md:mt-1">
                  {/* 2x2 giant chips: tap to select, Continue to save */}
                  <div className="grid grid-cols-2 gap-3 max-w-[600px]" role="group" aria-label={`${unit.name} temperature`}>
                    {primary.map((n) => chip(n, true))}
                  </div>


                  {/* Manual temperature: prominent − / + stepper + decimal
                      wheel. This is how staff set the exact reading when
                      no chip matches the fridge display. */}
                  <div className="mt-5 max-w-[600px] rounded-3xl p-4 sm:p-5" role="group"
                    aria-label={`${unit.name} manual temperature`}
                    style={{ background: FL.paleSoft, border: `1.5px solid ${FL.border}` }}>
                    <p className="flex items-center gap-2 text-[15px] font-extrabold" style={{ color: FL.ink }}>
                      <Thermometer size={19} aria-hidden="true" /> Manual temperature
                    </p>
                    <p className="text-sm leading-snug mt-1" style={{ color: FL.muted }}>
                      No chip matches? Use <strong>−</strong> and <strong>+</strong> to set the exact
                      reading from the fridge display, tap the decimal, then Done.
                    </p>
                    <div className="flex items-center justify-between gap-2 sm:gap-3 mt-4">
                      <span className="flex flex-col items-center gap-1 shrink-0">
                        <button type="button" aria-label="Decrease temperature by 0.1 degrees"
                          onClick={() => { const v = Math.max(-40, round1((selected ?? anchor) - 0.1)); setPicked(v === 0 ? 0 : v); setExact(''); }}
                          className="grid place-items-center w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full focus-visible:outline-2 focus-visible:outline-[#171717]"
                          style={{ background: FL.white, border: `2px solid ${FL.ink}`, color: FL.ink }}>
                          <Minus size={34} strokeWidth={3} aria-hidden="true" />
                        </button>
                        <span className="text-xs font-extrabold" style={{ color: FL.muted }}>−0.1°</span>
                      </span>
                      <div className="flex-1 text-center min-w-0" aria-live="polite">
                        <span className="block text-[36px] min-[400px]:text-[44px] sm:text-[52px] leading-none font-extrabold tabular-nums whitespace-nowrap"
                          style={{ color: selected !== null && !isInRange(selected, unit) ? FL.failText : FL.ink }}>
                          {(selected ?? anchor).toFixed(1)} °C
                        </span>
                        <span className="block text-[13px] font-bold mt-1.5" style={{ color: FL.muted }}>
                          {selected === null ? 'Tap − or + to set your reading' : isInRange(selected, unit) ? 'In safe range — tap Done to save' : 'Out of range — corrective action opens'}
                        </span>
                      </div>
                      <span className="flex flex-col items-center gap-1 shrink-0">
                        <button type="button" aria-label="Increase temperature by 0.1 degrees"
                          onClick={() => { const v = Math.min(60, round1((selected ?? anchor) + 0.1)); setPicked(v === 0 ? 0 : v); setExact(''); }}
                          className="grid place-items-center w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full focus-visible:outline-2 focus-visible:outline-[#171717]"
                          style={{ background: FL.lime, border: `2px solid ${FL.lime}`, color: FL.onLime }}>
                          <Plus size={34} strokeWidth={3} aria-hidden="true" />
                        </button>
                        <span className="text-xs font-extrabold" style={{ color: FL.muted }}>+0.1°</span>
                      </span>
                    </div>
                    {/* Decimal wheel: tap the tenths digit */}
                    <p className="text-xs font-extrabold uppercase tracking-wide mt-4 mb-2" style={{ color: FL.muted }}>
                      Decimal — tap .0 to .9
                    </p>
                    <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Decimal part of temperature">
                      {[0,1,2,3,4,5,6,7,8,9].map((dgt) => {
                        const cur = selected ?? anchor;
                        const whole = Math.trunc(cur);
                        const sign = cur < 0 || Object.is(cur, -0) ? -1 : 1;
                        const val = round1(sign * (Math.abs(whole) + dgt / 10));
                        const active = selected !== null && Math.abs(cur - val) < 0.01;
                        return (
                          <button key={dgt} type="button" aria-pressed={active}
                            aria-label={`Set decimal to .${dgt}, ${val.toFixed(1)} degrees`}
                            onClick={() => { setPicked(val); setExact(''); }}
                            className="min-w-0 min-h-[52px] rounded-2xl text-[17px] font-extrabold tabular-nums focus-visible:outline-2 focus-visible:outline-[#171717]"
                            style={active
                              ? { background: FL.lime, color: FL.onLime, border: `2px solid ${FL.lime}` }
                              : { background: FL.white, color: FL.ink, border: `1.5px solid ${FL.border}` }}>
                            .{dgt}
                          </button>
                        );
                      })}
                    </div>
                    <button type="button" disabled={selected === null}
                      onClick={() => { if (selected !== null) tapTemp(unit, selected); }}
                      className="w-full min-h-[60px] mt-4 rounded-full flex items-center justify-center gap-2 text-[18px] font-extrabold focus-visible:outline-2 focus-visible:outline-[#171717] disabled:opacity-40"
                      style={{ background: FL.lime, color: FL.onLime }}>
                      <Check size={21} strokeWidth={3} aria-hidden="true" />
                      {selected === null ? 'Set temperature, then Done' : `Done — save ${selected.toFixed(1)} °C`}
                    </button>
                  </div>

                  {/* Exact entry / other readings / voice / skip, tucked away */}
                  <div className="flex items-center justify-between gap-2 mt-3 max-w-[600px]">
                    <button
                      type="button"
                      aria-expanded={showExact}
                      onClick={() => setShowExact((v) => !v)}
                      className="flex items-center gap-1 min-h-11 px-1 -ml-1 text-sm font-bold focus-visible:outline-2 focus-visible:outline-[#171717]"
                      style={{ color: FL.deep }}
                    >
                      Enter exact temperature
                      <ChevronDown size={16} aria-hidden="true" style={{ transform: showExact ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s ease' }} />
                    </button>
                    <button
                      type="button"
                      onClick={skip}
                      className="flex items-center gap-1 min-h-11 px-1 -mr-1 text-sm font-bold shrink-0 focus-visible:outline-2 focus-visible:outline-[#171717]"
                      style={{ color: FL.muted }}
                    >
                      Skip <SkipForward size={15} aria-hidden="true" />
                    </button>
                  </div>

                  {showExact && (
                    <div className="rounded-2xl p-4 mt-1 max-w-[600px]" style={{ background: FL.paleSoft }}>
                      {/* Full smart-chip set: out-of-range, safe limit, last value */}
                      <p className="fl-label mb-2" style={flLabel}>Other readings</p>
                      <div className="flex flex-wrap gap-2" role="group" aria-label={`${unit.name} other temperature readings`}>
                        {smartTempChips(unit).map((n) => chip(n, false))}
                      </div>
                      <p className="text-xs leading-snug mt-2" style={{ color: FL.muted }}>
                        Red = out of range (corrective action opens automatically).
                        {current.alreadyLogged
                          ? ` Logged today ${current.alreadyLogged} °C.`
                          : current.lastValue
                            ? ` Last logged ${current.lastValue.temperature} °C (${current.lastValue.date}).`
                            : ''}
                      </p>

                      {/* Exact entry — Continue below saves it */}
                      <input
                        type="number"
                        inputMode="decimal"
                        className="kinput min-w-0 w-full mt-4"
                        style={{ minHeight: 56, fontSize: 18, borderRadius: 16 }}
                        placeholder="Exact °C e.g. 3.2"
                        aria-label={`${unit.name} exact temperature`}
                        value={exact}
                        onChange={(e) => { setExact(e.target.value); setPicked(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' && exactNum !== null) tapTemp(unit, exactNum); }}
                      />
                      <p className="text-xs leading-snug mt-2" style={{ color: FL.muted }}>
                        Type the exact reading — it saves and moves on automatically.
                      </p>

                      <div className="mt-4">
                        <VoiceTempButton
                          units={[unit]}
                          confirmLabel="Save temperature"
                          onConfirm={(unitId, temp) => { if (unitId === unit.id) tapTemp(unit, temp); }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Safety strip */}
              <p className="flex items-start gap-2 text-sm font-semibold leading-snug rounded-2xl px-4 py-3 mt-5"
                style={{ background: FL.pale, color: FL.ink }}>
                <Info size={18} className="shrink-0 mt-0.5" style={{ color: FL.deep }} aria-hidden="true" />
                <span>
                  Safe range {unit.minTemp}–{unit.maxTemp}°C · If {unit.maxTemp < 0 ? `warmer than ${unit.maxTemp}` : `above ${unit.maxTemp}`}°C, stop and tell your manager.
                </span>
              </p>
            </section>

            {/* Back / Continue footer (video): Back undoes to the previous
                check (or exits on the first), Continue saves the selected
                reading and advances. Disabled until a reading is picked. */}
            <div className="flex gap-3 mt-4">
              <button
                type="button"
                onClick={index === 0 ? onDone : undoLast}
                className="flex-1 min-h-[56px] rounded-2xl flex items-center justify-center gap-2 text-[15px] font-bold focus-visible:outline-2 focus-visible:outline-[#171717]"
                style={{ background: FL.white, border: `1px solid ${FL.border}`, color: FL.ink }}
              >
                <ArrowLeft size={18} aria-hidden="true" /> Back
              </button>

            </div>
            <StepFooter active={1} />
            </>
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
              onKeyDown={(e) => { if (e.key === 'Enter' && exact !== '' && !isNaN(parseFloat(exact))) tapTemp(current.unit, parseFloat(exact)); }}
            />
          </div>

          {current.lastValue && exact === current.lastValue.temperature && (
            <p className="text-xs text-center leading-snug break-words mt-2 px-1" style={{ color: 'var(--text-faint)' }}>
              Last value shown — type today's reading and it saves automatically, or tap a temperature above.
            </p>
          )}

          <div className="mt-4">
            <VoiceTempButton
              units={[current.unit]}
              confirmLabel="Save temperature"
              onConfirm={(unitId, temp) => { if (unitId === current.unit.id) tapTemp(current.unit, temp); }}
            />
          </div>
        </Card>
      ) : current.kind === 'diary' && isNew ? (
        (() => {
          const phaseItems = items.filter(
            (it): it is Extract<GuidedItem, { kind: 'diary' }> =>
              it.kind === 'diary' && it.phase === current.phase &&
              !results.some((r) => r.itemId === it.id && r.outcome === 'done'),
          );
          return (
            <div key={`${current.phase}-${phaseItems.map((i) => i.id).join(',')}`} className={dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}>
              <TaskChecklist
                title={current.phase === 'opening' ? 'Opening checks' : 'Closing checks'}
                items={phaseItems.map((i) => ({ id: i.id, label: i.label, sub: `Daily diary · ${current.phase}`, dueTime: current.phase === 'opening' ? '07:30' : '16:30', description: `${i.label} — ${current.phase} diary check. Confirm it is true right now, then tap Yes.` }))}
                onComplete={(ids) => diaryChecklistComplete(phaseItems, ids)}
                onSkip={onDone}
              />
            </div>
          );
        })()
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
          <StickyDone doneLabel="Yes — done" onDone={() => diaryYes(current)} onSkip={skip} skipLabel="Not yet" />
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
          <StickyDone doneLabel="Yes — cleaning done" onDone={cleaningYes} onSkip={skip} skipLabel="Not yet" />
        </Card>
      ) : current.kind === 'due' && current.dueKind === 'chomp-group' && MAJESTIC_GROUPS.some((g) => current.id === `due-chomp-${g.id}`) ? (
        <div key={current.id} className={dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'}>
          <GroupChecklist
            group={MAJESTIC_GROUPS.find((g) => current.id === `due-chomp-${g.id}`)!}
            onComplete={(labels) => groupComplete(MAJESTIC_GROUPS.find((g) => current.id === `due-chomp-${g.id}`)!, labels)}
            onSkip={onDone}
          />
        </div>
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
      {isNew && current.kind !== 'temp' && <StepFooter active={2} />}
    </div>,
  );
}
