import { useMemo, useState } from 'react';
import {
  Sunrise, Thermometer, Building2, Users, SprayCan, Sparkles, Flame,
  Snowflake, Gauge, MoonStar, Truck, NotebookPen, Bug, Wrench,
  Undo2, Soup, MessageSquareWarning, HeartPulse, CalendarOff,
  Play, PartyPopper,
} from 'lucide-react';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { buildStaffCards, type StaffGroupId } from '../lib/staffGroups';
import {
  orderStaffCards, shiftGreeting, shiftProgressPct,
} from '../lib/staffShift';
import type { ChompKind } from '../lib/chompRecords';
import { loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import ItemIcon, { FL } from './ItemIcon';
import { MAJESTIC_GROUPS } from '../lib/chompTemplate';
import { dueTimeLabel } from '../lib/dueTime';

const GROUP_ICONS: Record<StaffGroupId, typeof Thermometer> = {
  opening: Sunrise,
  'temp-checks': Thermometer,
  facility: Building2,
  staffing: Users,
  'daily-cleaning': SprayCan,
  'weekly-cleaning': Sparkles,
  cooking: Flame,
  cooling: Snowflake,
  calibration: Gauge,
  closing: MoonStar,
};

export type StaffEvent =
  | { type: 'daily-records'; kind: ChompKind }
  | { type: 'module'; id: 'complaints' | 'staff' | 'ask' };

const EVENTS: { label: string; icon: typeof Truck; event: StaffEvent }[] = [
  { label: 'Delivery arrived', icon: Truck, event: { type: 'daily-records', kind: 'receivingSending' } },
  { label: 'Diary note', icon: NotebookPen, event: { type: 'daily-records', kind: 'diaryTopics' } },
  { label: 'Pest signs?', icon: Bug, event: { type: 'daily-records', kind: 'pestChecks' } },
  { label: 'Something broken', icon: Wrench, event: { type: 'daily-records', kind: 'maintenance' } },
  { label: 'Food recall', icon: Undo2, event: { type: 'daily-records', kind: 'foodRecalls' } },
  { label: 'Hot holding', icon: Soup, event: { type: 'daily-records', kind: 'hotHolding' } },
  { label: 'Complaint', icon: MessageSquareWarning, event: { type: 'module', id: 'complaints' } },
  { label: 'Ask Kaio — menu', icon: MessageSquareWarning, event: { type: 'module', id: 'ask' } },
  { label: 'Staff unwell', icon: HeartPulse, event: { type: 'module', id: 'staff' } },
];

/**
 * Staff home — Due Now, nothing else.
 * One screen answers "what do I do now?": big tappable group cards in
 * time-of-day order, each opening its guided checklist, plus a sticky
 * "Start all checks" button that walks the whole shift one tap at a
 * time. No tabs, no hero, no manager numbers. Kaio flat paper/lime
 * look — deliberately not a coloured task-list replica.
 */
export default function StaffHome({
  onGroup,
  onEvent,
  onStartShift: _onStartShift,
  onExitStaff,
}: {
  onGroup: (group: StaffGroupId) => void;
  onEvent: (event: StaffEvent) => void;
  onStartShift: () => void;
  onExitStaff?: () => void;
}) {
  const [showEvents, setShowEvents] = useState(false);
  const now = useMemo(() => new Date(), []);
  const loaded = useMemo(() => loadGuidedQueue(), []);
  const cards = orderStaffCards(buildStaffCards(loaded.queue.items), now.getHours());
  const venue = loadStr(STORAGE_KEYS.venueTitle) || 'Your venue';
  const recorder = loadStr(STORAGE_KEYS.recorder);
  const totalDue = cards.reduce((n, c) => n + c.due, 0);
  const doneCount = loaded.queue.doneUnits.length;
  const pct = shiftProgressPct(doneCount, totalDue);
  const dateLabel = now.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <div className="w-full min-w-0 max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-32">
      {/* Greeting + progress */}
      <div className="flex items-center gap-3 min-w-0">
        <span
          className="grid place-items-center w-12 h-12 rounded-full text-lg font-extrabold shrink-0"
          style={{ background: FL.lime, color: FL.onLime }}
          aria-hidden="true"
        >
          {(recorder.trim()[0] ?? 'K').toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-extrabold leading-tight [overflow-wrap:anywhere]" style={{ color: FL.ink }}>
            {shiftGreeting(now.getHours(), recorder)}
          </h1>
          <p className="text-sm leading-snug truncate" style={{ color: FL.muted }}>
            {dateLabel} · {venue}
          </p>
        </div>
        <div className="text-right shrink-0" aria-label={`Shift ${pct}% complete`}>
          <span className="block text-[24px] leading-none font-extrabold tabular-nums" style={{ color: FL.ink }}>{pct}%</span>
          <span className="block text-[11px] font-bold uppercase tracking-wide mt-1" style={{ color: FL.muted }}>done</span>
        </div>
      </div>
      <div
        className="h-2.5 rounded-full overflow-hidden mt-4"
        style={{ background: FL.border }}
        role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Shift progress"
      >
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: FL.lime, transition: 'width 600ms ease' }} />
      </div>

      {/* One thing only: the next check. Everything else waits. */}
      {loaded.closed ? (
        <div className="mt-10 rounded-[24px] p-8 text-center" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
          <CalendarOff size={40} className="mx-auto" style={{ color: FL.limeDeep }} />
          <p className="mt-4 font-extrabold text-2xl" style={{ color: FL.ink }}>Closed today</p>
          <p className="mt-2" style={{ color: FL.muted }}>No checks to do.</p>
        </div>
      ) : cards.length === 0 ? (
        <div className="mt-10 rounded-[24px] p-8 text-center" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
          <div className="flex justify-center"><ItemIcon icon={PartyPopper} size={30} /></div>
          <p className="mt-4 text-3xl font-extrabold" style={{ color: FL.ink }}>All done</p>
          <p className="mt-2" style={{ color: FL.muted }}>Nothing due right now.{loaded.queue.nextDueLabel ? ` Next: ${loaded.queue.nextDueLabel}.` : ''}</p>
        </div>
      ) : (() => { const card=cards[0]; const Icon=GROUP_ICONS[card.id]; const g=MAJESTIC_GROUPS.find((x)=>x.id===card.id); const d=g?dueTimeLabel(g.dueTime,now):null; return (
        <button type="button" onClick={() => onGroup(card.id)} aria-label={`Start ${card.label}`}
          className="motion-tap mt-8 w-full text-left rounded-[24px] p-6 sm:p-8 focus-visible:outline-2 focus-visible:outline-[#171717]"
          style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}>
          <span className="text-[12px] font-extrabold uppercase tracking-[0.16em]" style={{ color: FL.limeDeep }}>Do this next</span>
          <span className="mt-5 flex items-center gap-4">
            <ItemIcon icon={Icon} size={34} />
            <span className="min-w-0">
              <span className="block text-[28px] sm:text-[34px] font-extrabold leading-tight">{card.label}</span>
              <span className="block mt-1 text-[16px]" style={{ color: FL.muted }}>{card.due} {card.due===1?'check':'checks'}{d ? ` · ${d.overdue?'Overdue':d.text}`:''}</span>
            </span>
          </span>
          <span className="mt-7 flex min-h-[64px] items-center justify-center gap-2 rounded-full text-[18px] font-extrabold" style={{ background: FL.lime, color: FL.onLime }}>
            <Play size={22} fill="currentColor" aria-hidden="true" /> Start
          </span>
          {totalDue>card.due && <span className="block mt-4 text-center text-sm" style={{ color: FL.muted }}>{totalDue-card.due} more after this — one at a time.</span>}
        </button> ); })()}

      {/* Secondary, hidden until needed */}
      <button type="button" onClick={() => setShowEvents(v=>!v)} aria-expanded={showEvents}
        className="mt-6 w-full min-h-[56px] rounded-full font-extrabold text-[16px] focus-visible:outline-2 focus-visible:outline-[#171717]"
        style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}>
        Something happened?
      </button>
      {showEvents && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {EVENTS.map((e) => { const Icon=e.icon; return (
            <button key={e.label} type="button" onClick={() => onEvent(e.event)}
              className="motion-tap flex items-center gap-3 min-h-[60px] rounded-2xl px-4 font-bold text-left focus-visible:outline-2 focus-visible:outline-[#171717]"
              style={{ background: FL.surface, color: FL.ink, border: `1px solid ${FL.border}` }}>
              <Icon size={20} style={{ color: FL.limeDeep }} />{e.label}
            </button> ); })}
        </div>
      )}

      {onExitStaff && (
        <button type="button" onClick={onExitStaff} className="mt-8 mx-auto block min-h-11 px-4 text-sm font-bold underline" style={{ color: FL.muted }}>
          Manager? Exit staff mode
        </button>
      )}
    </div>
  );
}
