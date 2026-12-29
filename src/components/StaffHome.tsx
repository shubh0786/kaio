import { useMemo } from 'react';
import {
  Sunrise, Thermometer, Building2, Users, SprayCan, Sparkles, Flame,
  Snowflake, Gauge, MoonStar, Truck, NotebookPen, Bug, Wrench,
  Undo2, Soup, MessageSquareWarning, HeartPulse, CalendarOff,
  Play, ChevronRight, PartyPopper, Check,
} from 'lucide-react';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { buildStaffCards, type StaffGroupId } from '../lib/staffGroups';
import {
  orderStaffCards, shiftGreeting, shiftPhase, shiftProgressPct, shiftSubline,
} from '../lib/staffShift';
import type { ChompKind } from '../lib/chompRecords';
import { loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import ItemIcon, { FL, FlPill } from './ItemIcon';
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
  onStartShift,
  onExitStaff,
}: {
  onGroup: (group: StaffGroupId) => void;
  onEvent: (event: StaffEvent) => void;
  onStartShift: () => void;
  onExitStaff?: () => void;
}) {
  const now = useMemo(() => new Date(), []);
  const loaded = useMemo(() => loadGuidedQueue(), []);
  const cards = orderStaffCards(buildStaffCards(loaded.queue.items), now.getHours());
  const venue = loadStr(STORAGE_KEYS.venueTitle) || 'Your venue';
  const recorder = loadStr(STORAGE_KEYS.recorder);
  const totalDue = cards.reduce((n, c) => n + c.due, 0);
  const doneCount = loaded.queue.doneUnits.length;
  const pct = shiftProgressPct(doneCount, totalDue);
  const phase = shiftPhase(now.getHours());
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
      <div className="flex items-center justify-between gap-3 mt-2.5 min-w-0">
        <p className="text-sm font-medium min-w-0 truncate" style={{ color: FL.muted }}>
          {loaded.closed ? 'Closed today — enjoy the break.' : shiftSubline(phase, totalDue)}
        </p>
        {onExitStaff && (
          <button type="button" onClick={onExitStaff}
            className="shrink-0 min-h-11 px-4 rounded-full text-sm font-extrabold focus-visible:outline-2 focus-visible:outline-[#171717]"
            style={{ background: FL.surface, border: `1.5px solid ${FL.border}`, color: FL.ink }}>
            Exit staff mode
          </button>
        )}
      </div>

      {/* Due Now — big cards, one tap each */}
      <h2 className="mt-7 mb-3 flex items-baseline gap-2">
        <span className="text-[13px] font-extrabold uppercase tracking-[0.14em]" style={{ color: FL.limeDeep }}>Due now</span>
        {totalDue > 0 && <FlPill tone="warn">{totalDue} to do</FlPill>}
      </h2>

      {loaded.closed ? (
        <div className="fl-card rounded-[20px] p-6 text-center" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
          <CalendarOff size={36} className="mx-auto" style={{ color: FL.limeDeep }} />
          <p className="mt-3 font-bold text-lg" style={{ color: FL.ink }}>Closed today</p>
          <p className="text-sm mt-1" style={{ color: FL.muted }}>No checks due while the venue is closed.</p>
        </div>
      ) : cards.length === 0 ? (
        <div className="fl-card rounded-[20px] p-6 text-center" style={{ background: FL.surface, border: `1px solid ${FL.border}` }}>
          <div className="flex justify-center"><ItemIcon icon={PartyPopper} size={26} /></div>
          <p className="mt-3 text-2xl font-extrabold" style={{ color: FL.ink }}>Shift sorted</p>
          <div className="mt-2 flex justify-center"><FlPill tone="pass">All checks done</FlPill></div>
          <p className="text-sm mt-2" style={{ color: FL.muted }}>
            Every check due right now is done. Ka pai, team.
            {loaded.queue.nextDueLabel ? ` Next due: ${loaded.queue.nextDueLabel}.` : ''}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cards.map((card) => {
            const Icon = GROUP_ICONS[card.id];
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onGroup(card.id)}
                aria-label={`${card.label}, ${card.due} due — start`}
                className="fl-card motion-tap w-full min-w-0 text-left rounded-[20px] p-4 sm:p-5 flex items-center gap-4 min-h-[80px] focus-visible:outline-2 focus-visible:outline-[#171717]"
                style={{ background: FL.surface, border: `1px solid ${FL.border}`, color: FL.ink }}
              >
                <ItemIcon icon={Icon} size={26} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[17px] font-extrabold leading-tight [overflow-wrap:anywhere]">{card.label}</span>
                  <span className="block text-sm mt-0.5 leading-snug" style={{ color: FL.muted }}>{card.sub}</span>
                  {(() => { const g = MAJESTIC_GROUPS.find((x) => x.id === card.id); if (!g) return null; const d = dueTimeLabel(g.dueTime, now); return (
                    <span className="inline-block text-[11px] font-extrabold rounded-full px-2 py-0.5 mt-1.5"
                      style={d.overdue ? { background: 'var(--fl-fail-bg)', color: 'var(--fl-fail-text)' } : { background: FL.pale, color: FL.limeDeep }}>
                      {d.overdue ? `Overdue · ${card.due} to do` : d.text}
                    </span> ); })()}
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-[23px] leading-none font-extrabold tabular-nums">{card.due}</span>
                  <span className="block text-[11px] font-bold uppercase tracking-wide mt-1" style={{ color: FL.muted }}>
                    {card.due === 1 ? 'check' : 'checks'}
                  </span>
                </span>
                <ChevronRight size={22} className="shrink-0" style={{ color: FL.muted }} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {/* Events */}
      <h2 className="mt-8 mb-3 text-[13px] font-extrabold uppercase tracking-[0.14em]" style={{ color: FL.limeDeep }}>
        Something happened?
      </h2>
      <div className="flex flex-wrap gap-2.5">
        {EVENTS.map((e) => {
          const Icon = e.icon;
          return (
            <button
              key={e.label}
              type="button"
              onClick={() => onEvent(e.event)}
              className="motion-tap flex items-center gap-2 min-h-[52px] rounded-full pl-3 pr-4 py-2 font-bold text-[15px] focus-visible:outline-2 focus-visible:outline-[#171717]"
              style={{ background: FL.surface, color: FL.ink, border: `1px solid ${FL.border}` }}
            >
              <span className="grid place-items-center w-9 h-9 shrink-0 rounded-full" style={{ background: FL.pale, color: FL.limeDeep }}>
                <Icon size={18} />
              </span>
              {e.label}
            </button>
          );
        })}
      </div>

      {/* Sticky start — always thumb-reachable */}
      {!loaded.closed && totalDue > 0 && (
        <div
          className="fixed left-0 right-0 bottom-0 z-[60] px-4 pt-3"
          style={{
            paddingBottom: 'calc(0.85rem + env(safe-area-inset-bottom, 0px))',
            background: 'linear-gradient(180deg, transparent, var(--fl-paper, #f6f7f0) 35%)',
          }}
        >
          <div className="max-w-3xl mx-auto">
            <button
              type="button"
              onClick={onStartShift}
              className="motion-tap w-full min-h-[56px] rounded-full flex items-center justify-center gap-2.5 text-[16px] font-extrabold shadow-lg focus-visible:outline-2 focus-visible:outline-[#171717]"
              style={{ background: FL.lime, color: FL.onLime }}
            >
              <Play size={21} fill="currentColor" aria-hidden="true" />
              Start all checks · {totalDue} to do
            </button>
            <p className="text-center text-xs mt-2 flex items-center justify-center gap-1" style={{ color: FL.muted }}>
              <Check size={13} aria-hidden="true" /> One check at a time — tap, saved, next.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
