import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, ChevronLeft, ClipboardCheck,
  Info, Lock,
  SkipForward, SprayCan, Thermometer, CalendarCheck, CalendarOff,
  Flame, Snowflake, ShieldAlert, Camera, X,
} from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { saveGridEntries } from '../lib/chillerGrid';
import { correctiveSummary } from '../lib/correctiveActions';
import { attachCorrectiveToLatest, latestTempRecord } from '../temp-log/tempSecurity';
import { clearPinSession, pinsEnabled, type SignOff } from '../lib/pinAuth';
import { appendAuditChecked, revalidateSignOff } from '../lib/auditTrail';
import { toast } from '../lib/toast';
import {
  guidedProgress, nextGuidedIndex,
  GUIDED_PERIOD_LABELS,
  type DueKind, type GuidedItem, type GuidedResult,
} from '../lib/guidedFlow';
import { loadGuidedQueue, snoozeGuidedItem, type LoadedGuidedQueue } from '../lib/guidedQueue';
import { filterStaffGroup, filterStaffShift, type StaffGroupId } from '../lib/staffGroups';
import type { Tab } from '../lib/nav';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import CorrectiveActionScreen from './CorrectiveActionScreen';
import PinSignOff from './PinSignOff';
import StaffLockBar from './StaffLockBar';
import TempAlarmSheet, { TempWheelButton } from './TempAlarmSheet';
import { hapticSelect } from '../lib/haptics';
import { MAJESTIC_GROUPS, type ChompGroup } from '../lib/chompTemplate';
import { dueTimeLabel } from '../lib/dueTime';
import { canCompleteCheck, effectiveRole } from '../lib/roles';
import { isInRange } from '../lib/chillerGrid';
import EmptyState from './EmptyState';
import { BetaDrawCheck } from './BetaTransitions';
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
    <div className="guided-footer mt-4">
      <div className="flex gap-3">
        {onSkip && (
          <button type="button" onClick={onSkip}
            className="min-h-[60px] px-5 shrink-0 rounded-full text-[16px] font-bold focus-visible:outline-2 focus-visible:outline-[#171717]"
            style={{ background: FL.white, border: `1px solid ${FL.border}`, color: FL.ink }}>
            {skipLabel}
          </button>
        )}
        <button type="button" onClick={onDone} disabled={doneDisabled}
          className="flex-1 min-w-0 min-h-[60px] px-3 rounded-full flex items-center justify-center gap-2 text-[16px] sm:text-[18px] font-extrabold shadow-lg focus-visible:outline-2 focus-visible:outline-[#171717] disabled:opacity-40"
           >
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

function TaskChecklist({ title, items, onComplete }: {
  title: string;
  items: ChecklistItem[];
  onComplete: (tickedIds: string[]) => void;
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [flying, setFlying] = useState<Set<string>>(new Set());
  const [sheetItem, setSheetItem] = useState<ChecklistItem | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('kaio-checklist-photos') ?? '{}') as Record<string, string>; }
    catch { return {}; }
  });
  // Fail closed: no/expired session with PIN login on is staff, never manager.
  const role = effectiveRole();
  const isLocked = (item: ChecklistItem) =>
    !!item.dueTime && dueTimeLabel(item.dueTime).overdue && !canCompleteCheck(role, true);
  const selectable = items.filter((i) => !isLocked(i));
  const all = selectable.length > 0 && ticked.size === selectable.length;
  const toggle = (id: string) => {
    const item = items.find((i) => i.id === id);
    if (item && isLocked(item)) return; // missed checks: manager only
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  return (
    <section aria-label={`${title} checklist`}>
      <div className="mock-head"><b>{title}</b>
        <button type="button"
          onClick={() => {
            if (all) { setTicked(new Set()); return; } // Clear all: unticks instantly, no Done
            const ids = selectable.map((i) => i.id);
            setTicked(new Set(ids));
            setFlying(new Set(ids.filter((id) => !ticked.has(id))));
            window.setTimeout(() => onComplete(ids), 780 + ids.length * 180);
          }}
          aria-pressed={all}
          className="mock-select-all min-h-[52px] px-5 rounded-full flex items-center justify-center gap-2.5 text-[16px] font-bold focus-visible:outline-2"
          style={{ color: '#104a70' }}>
          {all ? 'Clear All' : 'Select All'}
        </button>
      </div>
      <div className="mock-glass" style={{padding:6}}>
      <ul className="mock-check-rows list-none p-0 m-0">
        {items.map((item, itemIdx) => {
          const on = ticked.has(item.id);
          const locked = isLocked(item);
          return (
            <li key={item.id}>
              <div onClick={() => toggle(item.id)} role="checkbox" aria-checked={on} tabIndex={0}
                onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(item.id); } }}
                aria-label={`${item.label}${locked ? ', missed check, locked' : on ? ', ticked done' : ', not ticked'}`} aria-disabled={locked || undefined}
                className={`mock-check-row ${on ? 'is-done' : ''} ${flying.has(item.id) ? 'is-flying' : ''} w-full min-h-[64px] text-left px-4 py-3 flex items-center gap-3.5 cursor-pointer focus-visible:outline-2`}
                style={{
                  opacity: locked ? 0.55 : 1, animationDelay: flying.has(item.id) ? `${itemIdx * 180}ms` : undefined,
                  background: 'transparent', border: 'none',
                  color: FL.ink, transition: 'background 150ms ease, border-color 150ms ease',
                }}>
                <span aria-hidden="true" className="mock-stamp grid place-items-center shrink-0"
                  style={on
                    ? { background: '#ffffff', color: '#3fae2a', border: '2px solid #78c83c' }
                    : { background: 'transparent', border: `2px solid ${FL.border}`, color: 'transparent' }}>
                  <Check size={16} strokeWidth={3.5} />
                </span>
                <span style={{flex:1,minWidth:0,display:"block"}}>
                  <span className="block text-[16px] font-bold leading-snug" style={{color:"#0d2f47"}}>
                    {item.label}
                  </span>
                  {item.dueTime && (() => { const d = dueTimeLabel(item.dueTime); return (
                    <span className="inline-block text-[11px] font-extrabold rounded-full px-2 py-0.5 mt-1.5"
                      style={d.overdue
                        ? { background: FL.failBg, color: FL.failText }
                        : { background: FL.pale, color: FL.deep }}>
                      {d.text}
                    </span> ); })()}
                </span>
              </div>
            </li>
          );
        })}
      </ul></div>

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
                <button type="button" disabled={isLocked(sheetItem)}
                  onClick={() => { if (!on) toggle(sheetItem.id); setSheetItem(null); }}
                  className="flex-1 min-h-[60px] rounded-full flex items-center justify-center gap-2 text-[17px] font-extrabold"
                   >
                  <Check size={20} strokeWidth={3} aria-hidden="true" /> Yes — done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {ticked.size > 0 && !all && (
        <button type="button" onClick={() => onComplete(items.filter((i) => ticked.has(i.id)).map((i) => i.id))}
          className="mock-select-all w-full min-h-[56px] mt-4 rounded-full flex items-center justify-center gap-2 text-[16px] font-bold">
          <Check size={20} strokeWidth={3} aria-hidden="true" /> Done · {ticked.size}/{items.length}
        </button>
      )}
    </section>
  );
}

function GroupChecklist({ group, onComplete }: {
  group: ChompGroup;
  onComplete: (tickedLabels: string[]) => void;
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


interface CleaningEntry { id: string; date: string; task: string; cleanedBy: string }
interface DiaryEntryShape {
  openingChecks: boolean[]; closingChecks: boolean[]; notes: string;
  weeklyCleaningDone: boolean; weeklyMaintenanceDone: boolean;
  pestActivity: boolean; pestNotes: string; recorder: string;
}


/** Mock collapsed bar: completed checklist = one white bar, green outline,
 * green check on white circle, name/count/person/time. Tap to reopen items. */
export interface DoneBar { id: string; label: string; detail: string; person: string; time: string; items: string[] }
function CollapsedBars({ bars }: { bars: DoneBar[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!bars.length) return null;
  return (
    <div className="space-y-3 mb-4" aria-label="Completed checklists">
      {bars.map((b) => (
        <div key={b.id}>
          <button type="button" onClick={() => setOpen(open === b.id ? null : b.id)}
            aria-expanded={open === b.id}
            className="mock-done-bar w-full flex items-center gap-3.5 text-left px-4 py-3.5 min-h-[68px]">
            <span aria-hidden="true" className="grid place-items-center shrink-0"
              style={{ width: 40, height: 40, borderRadius: '50%', background: '#fff', border: '2px solid #78c83c', color: '#3fae2a' }}>
              <Check size={20} strokeWidth={3.5} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[16px] font-bold leading-snug" style={{ color: '#104a70' }}>{b.label}</span>
              <span className="block text-[13px] mt-0.5" style={{ color: '#4a6b7f' }}>{b.detail} · {b.person} · {b.time}</span>
            </span>
            <ChevronLeft size={18} aria-hidden="true" style={{ color: '#4a6b7f', transform: open === b.id ? 'rotate(-90deg)' : 'rotate(180deg)' }} />
          </button>
          {open === b.id && b.items.length > 0 && (
            <ul className="mock-glass list-none p-2 m-0 mt-2">
              {b.items.map((t) => (
                <li key={t} className="flex items-center gap-3 px-3 py-2.5 text-[15px] font-semibold" style={{ color: '#0d2f47' }}>
                  <span aria-hidden="true" className="grid place-items-center shrink-0"
                    style={{ width: 28, height: 28, borderRadius: '50%', background: '#fff', border: '2px solid #78c83c', color: '#3fae2a' }}>
                    <Check size={14} strokeWidth={3.5} />
                  </span>{t}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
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
  const [queueTick, setQueueTick] = useState(0);

  const loaded = useMemo(() => {
    void queueTick;
    // Already-logged units are never re-queued (no duplicate re-record).
    return loadGuidedQueue();
  }, [queueTick]);
  const { queue, units, closed } = loaded;
  const today = loaded.date;
  const [phase, setPhase] = useState<Phase>('boot');
  const [items, setItems] = useState<GuidedItem[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<GuidedResult[]>([]);
  const [doneBars, setDoneBars] = useState<DoneBar[]>([]);
  const addBar = (b: Omit<DoneBar,'time'>) => setDoneBars((prev) => [...prev.filter((x) => x.id !== b.id), { ...b, time: new Date().toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }) }]);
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
  const [tempSheet, setTempSheet] = useState(false);
  // Exact entry / other readings / voice live behind this toggle (video
  // layout has no clutter grid under the 2x2 chips).
  const [, setStartedAt] = useState<number | null>(null);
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
    setDoneBars([]);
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

  const restart = () => {
    setQueueTick((t) => t + 1);
    beginQueue(loadGuidedQueue(), signOff);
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

  // Temperatures start UNSET in every design: no last/today/safe value is
  // prefilled into the exact field, chips or wheel, so there is no
  // one-tap save of a reading staff did not just take.
  const currentId = items[index]?.id;
  useEffect(() => {
    if (phase !== 'flow') return;
    const item = items[index];
    if (item?.kind === 'temp') {
      setExact('');
      setPicked(null);
      if (isNew) setTempSheet(true); // alarm wheel opens straight away, unset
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
        setPhase('summary');
      } else {
        setIndex(next);
      }
    };
    void flashText; goNext();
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
        setPhase('summary');
      } else {
        setIndex(next);
      }
    };
    void flashText; goNext();
  };

  /** Tap a temperature: save immediately, then auto-advance (or pause for corrective). */
  const tapTemp = (unit: Unit, temperature: number) => {
    if (flash || !Number.isFinite(temperature)) return;
    const so = ensureSignOff('flow');
    if (!so) return;
    const { failed, duplicates, persisted } = saveGridEntries([{ unit, temperature }], today, so);
    if (!persisted) return; // surfaced by saveGridEntries; stay on this item
    setSignOffConsumed(true);
    if (duplicates.length) {
      // Already logged today (e.g. Back/undo to a saved fridge): the first
      // reading stands, this attempt records nothing.
      const existing = duplicates[0].existingTemperature;
      advance(
        {
          itemId: `temp-${unit.id}`, kind: 'temp', label: unit.name,
          outcome: isInRange(parseFloat(existing), unit) ? 'pass' : 'fail',
          detail: `${existing}°C already logged`,
        },
        `${unit.name} already logged today (${existing}°C) — not recorded again`,
      );
      return;
    }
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
  // typing pause (Enter also saves immediately). Exact starts empty, so
  // only a reading staff actually typed can auto-save.
  const exactTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (phase !== 'flow' || current?.kind !== 'temp' || exact === '') return;
    const n = parseFloat(exact);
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
        attachCorrectiveToLatest(records, current.unit.id, today,
          correctiveSummary(`${current.unit.id}-${today}`)),
      );
      if (!saved) {
        toast.error('The corrective action summary could not be saved on this device. Free up space on this device.', { duration: 8000 });
      }
    }
    setSignOffConsumed(true);
    setDir('fwd');
    setPhase('flow');
    const next = nextGuidedIndex(index, items.length);
    setExact('');
    if (next === -1) {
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
      : current.kind === 'cleaning' ? 'Checks'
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
      toast.error('Diary check could not be saved on this device — nothing was recorded. Free up space on this device, then try again.', { duration: 8000 });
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
      toast.error('Diary checks could not be saved on this device — nothing was recorded. Free up space on this device, then try again.', { duration: 8000 });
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
    if (ticked.length === phaseItems.length) addBar({
      id: `diary-${phase}`, label: phase === 'opening' ? 'Opening checks' : 'Closing checks',
      detail: `${ticked.length} of ${phaseItems.length} done`, person: so.staffName || recorder || 'Staff',
      items: ticked.map((i) => i.label),
    });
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
        toast.error('Cleaning could not be saved on this device — nothing was recorded. Free up space on this device, then try again.', { duration: 8000 });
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
    addBar({ id: 'cleaning', label: 'Daily cleaning', detail: 'Done', person: so.staffName || recorder || 'Staff', items: ['Daily cleaning'] });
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
        toast.error('Checklist could not be saved on this device — nothing was recorded. Free up space on this device, then try again.', { duration: 8000 });
        return;
      }
      appendAuditChecked(so, 'cleaning', entry.id, 'complete',
        `${group.label} checklist completed: ${tickedLabels.length}/${group.items.length} jobs (${today}, by ${entry.cleanedBy || 'not recorded'})`);
    }
    setSignOffConsumed(true);
    if (tickedLabels.length === group.items.length) addBar({
      id: `group-${group.id}`, label: group.label,
      detail: `${tickedLabels.length} of ${group.items.length} done`, person: so.staffName || recorder || 'Staff',
      items: tickedLabels,
    });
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
    const rec = latestTempRecord(
      load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []), current.unit.id, today);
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

  // ---- Completed: collapsed bars only (mock) — NO summary/done screen ----
  if (phase === 'summary') {
    const skipped = results.filter((r) => r.outcome === 'skipped');
    const tempBars: DoneBar[] = results
      .filter((r) => r.kind === 'temp' && r.outcome !== 'skipped')
      .map((r) => ({ id: r.itemId, label: r.label, detail: r.detail ?? 'Done', person: signOff?.staffName || recorder || 'Staff', time: 'just now', items: [] }));
    const bars = [...doneBars, ...tempBars.filter((t) => !doneBars.some((b) => b.id === t.id))];
    return wrap(
      <div>
        <header style={{ color: FL.ink }}>
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={onDone} aria-label="Back" className="mock-x"><ChevronLeft size={20} /></button>
          </div>
          <h1 className="mock-h1">Checks</h1>
          <div className="mock-sub">Tap a bar to reopen</div>
        </header>
        <div className="mt-5">
          <CollapsedBars bars={bars} />
          {bars.length === 0 && (
            <p className="text-[15px] font-semibold py-6 text-center" style={{ color: FL.muted }}>Nothing due right now.</p>
          )}
          {skipped.length > 0 && (
            <>
              <div className="mock-head"><b>Still due</b></div>
              <div className="mock-glass" style={{ padding: 6 }}>
                {skipped.map((r) => (
                  <div key={r.itemId} className="mock-check-row flex items-center gap-3.5 px-4 py-3 min-h-[56px]">
                    <span aria-hidden="true" className="mock-stamp grid place-items-center shrink-0" style={{ border: `2px solid ${FL.border}` }} />
                    <span className="flex-1 text-[15px] font-bold" style={{ color: FL.ink }}>{r.label}</span>
                  </div>
                ))}
              </div>
              <button type="button" onClick={restart} className="mock-select-all w-full min-h-[56px] mt-4 rounded-full font-bold">
                Continue checks
              </button>
            </>
          )}
        </div>
      </div>,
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
    : current.kind === 'diary' ? 'Checks'
    : current.kind === 'cleaning' ? 'Checks'
    : dueGroup ? 'Checks'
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
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={onDone} aria-label="Exit guided checks" className="mock-x"><ChevronLeft size={20}/></button>
            {pinsOn && <button type="button" onClick={()=>{clearPinSession();lockMidFlow();}} aria-label={avatarName?`Signed in as ${avatarName} — lock`:'Sign in with PIN'} className="mock-avatar">{avatarName?initialsOf(avatarName):<Lock size={18}/>}</button>}
          </div>
          <h1 className="mock-h1">{headerTitle}</h1>
          <div className="mock-sub">{current.kind==='temp'?'Flick · click · vibration':`Tap anywhere · ${index+1}/${items.length} · ${headerSub}`}</div>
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

      <CollapsedBars bars={doneBars} />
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
          const exactNum = exact !== '' && !isNaN(parseFloat(exact)) ? parseFloat(exact) : null;
          const selected = picked ?? exactNum;
          return (
            <>
            <section
              key={current.id}
              aria-label={`${unit.name} temperature check`}
              className={`fl-card ${dir === 'back' ? 'g-slide-back' : 'g-slide-fwd'} p-4 min-[400px]:p-5 md:p-7 min-w-0`}
              style={flCard}
            >
              <div className="gf-temp-grid">
                <div className="gf-area-chips min-w-0 mt-4 md:mt-1">
                  <button type="button" onClick={() => { hapticSelect(); setTempSheet(true); }}
                    aria-haspopup="dialog"
                    className="ocean-cta w-full max-w-[600px] min-h-[76px] flex items-center justify-between gap-3 px-5 text-left focus-visible:outline-2 active:scale-[.99] transition-transform"
                    style={{ background: '#007aff', color: '#fff' }}>
                    <span>
                      <span className="block text-[11px] font-extrabold uppercase tracking-[.14em] ">Tap to set temperature</span>
                      <span className="block text-[30px] leading-tight font-extrabold tabular-nums">
                        {selected !== null ? `${selected.toFixed(1)} °C` : '— °C'}
                      </span>
                    </span>
                    <Thermometer size={34} aria-hidden="true" className="shrink-0 " />
                  </button>
                  <div className="flex items-center justify-end mt-2 max-w-[600px]">
                    <button type="button" onClick={skip}
                      className="flex items-center gap-1 min-h-11 px-1 -mr-1 text-sm font-bold shrink-0 focus-visible:outline-2"
                      style={{ color: FL.muted }}>
                      Skip <SkipForward size={15} aria-hidden="true" />
                    </button>
                  </div>
                  {tempSheet && (
                    <TempAlarmSheet unit={unit} initial={selected}
                      onClose={() => setTempSheet(false)}
                      onSave={(v) => { setTempSheet(false); setPicked(v); setExact(''); tapTemp(unit, v); }} />
                  )}
                </div>
              </div>

              {/* Safety strip */}
              <p className="flex items-start gap-2 text-sm font-semibold leading-snug rounded-2xl px-4 py-3 mt-5"
                style={{ background: FL.pale, color: FL.ink }}>
                <Info size={18} className="shrink-0 mt-0.5" style={{ color: FL.deep }} aria-hidden="true" />
                <span>
                  Safe range {unit.minTemp}–{unit.maxTemp}°C · If {unit.maxTemp < 0 ? `warmer than ${unit.maxTemp}` : `above ${unit.maxTemp}`}°C, stop and get help straight away.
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
              Safe range {current.unit.minTemp}°C – {current.unit.maxTemp}°C · enter the reading you just took
            </p>
          </div>

          <TempWheelButton label={current.unit.name} value={null} min={current.unit.minTemp} max={current.unit.maxTemp} onChange={(n) => tapTemp(current.unit, n)} />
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
      
    </div>,
  );
}
