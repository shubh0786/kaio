import { useMemo, useState } from 'react';
import {
  Sunrise, Thermometer, Building2, Users, SprayCan, Sparkles, Flame,
  Snowflake, Gauge, MoonStar, Truck, NotebookPen, Bug, Wrench,
  Undo2, Soup, MessageSquareWarning, HeartPulse, CalendarOff,
  PartyPopper, ChevronRight, Home, ListChecks, AlertTriangle,
} from 'lucide-react';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { buildStaffCards, type StaffGroupId } from '../lib/staffGroups';
import {
  orderStaffCards, shiftProgressPct,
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
  onExitStaff: _onExitStaff,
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
  void shiftProgressPct(doneCount, totalDue);

  const first = cards[0];
  const dueRows = cards; // ALL due groups (v24 P0: no hidden groups)
  const tile = ['#007aff','#32ade6','#34c759','#ff9500','#af52de'];
  return (
    <div className="mock-staff w-full min-w-0 max-w-3xl mx-auto px-4 sm:px-6 pt-2 pb-36">
      <p className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: FL.muted }}>
        {now.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' })}
      </p>
      <h1 className="text-[32px] font-bold tracking-tight leading-none mt-1" style={{ color: FL.ink }}>Today</h1>
      <p className="text-[14px] mt-1.5" style={{ color: FL.muted }}>
        Kia ora{recorder ? `, ${recorder.split(' ')[0]}` : ''} · {venue}
      </p>

      {loaded.closed ? (
        <div className="mock-card mt-5 p-6 text-center">
          <CalendarOff size={36} className="mx-auto" style={{ color: FL.muted }} />
          <p className="mt-3 font-bold text-[20px]" style={{ color: FL.ink }}>Closed today</p>
          <p className="mt-1 text-sm" style={{ color: FL.muted }}>No checks to do.</p>
        </div>
      ) : !first ? (
        <div className="mock-card mt-5 p-6 text-center">
          <div className="flex justify-center"><ItemIcon icon={PartyPopper} size={28} /></div>
          <p className="mt-3 text-[24px] font-bold" style={{ color: FL.ink }}>All done</p>
          <p className="mt-1 text-sm" style={{ color: FL.muted }}>Nothing due right now.{loaded.queue.nextDueLabel ? ` Next: ${loaded.queue.nextDueLabel}.` : ''}</p>
        </div>
      ) : (() => { const g = MAJESTIC_GROUPS.find((x) => x.id === first.id); const d = g ? dueTimeLabel(g.dueTime, now) : null; return (
        <section aria-label="Do this next" className="mock-card mt-4 p-4">
          <p className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: FL.muted }}>Do this next</p>
          <h2 className="text-[19px] font-bold mt-1" style={{ color: FL.ink }}>{first.label}</h2>
          {d && <span className="mock-pill-due mt-2">{d.overdue ? d.text : `Due ${g?.dueTime ?? ''} · ${d.text}`}</span>}
          <button type="button" onClick={() => onGroup(first.id)} aria-label={`Start ${first.label}`}
            className="mt-3.5 w-full min-h-[50px] rounded-full text-[17px] font-semibold text-white focus-visible:outline-2"
            style={{ background: '#007aff' }}>
            Start · {first.due} {first.due === 1 ? 'check' : 'checks'}
          </button>
        </section> ); })()}

      {dueRows.length > 0 && (
        <section aria-label="Due now" className="mt-5">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1 mb-2" style={{ color: FL.muted }}>Due now</h2>
          <div className="mock-card overflow-hidden">
            {dueRows.map((card, i) => { const Icon = GROUP_ICONS[card.id]; const g = MAJESTIC_GROUPS.find((x) => x.id === card.id); const d = g ? dueTimeLabel(g.dueTime, now) : null; return (
              <button key={card.id} type="button" onClick={() => onGroup(card.id)}
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left"
                style={i > 0 ? { borderTop: `0.5px solid ${FL.border}` } : undefined}>
                <span className="grid shrink-0 place-items-center" aria-hidden="true"
                  style={{ width: 30, height: 30, borderRadius: 8, background: tile[i % tile.length], color: '#fff' }}>
                  <Icon size={17} strokeWidth={2.2} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[17px] font-semibold leading-tight" style={{ color: FL.ink }}>{card.label}</span>
                  <span className="block text-[13px]" style={{ color: FL.muted }}>{card.due} {card.due === 1 ? 'job' : 'jobs'}</span>
                </span>
                {d && <span className="mock-pill-due shrink-0">{d.overdue ? 'Late' : d.text.replace(' left', '')}</span>}
                <ChevronRight size={16} style={{ color: FL.muted }} aria-hidden="true" />
              </button> ); })}
            <button type="button" onClick={() => onEvent({ type: 'daily-records', kind: 'receivingSending' })}
              className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left"
              style={{ borderTop: `0.5px solid ${FL.border}` }}>
              <span className="grid shrink-0 place-items-center" aria-hidden="true"
                style={{ width: 30, height: 30, borderRadius: 8, background: '#34c759', color: '#fff' }}>
                <Truck size={17} strokeWidth={2.2} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[17px] font-semibold leading-tight" style={{ color: FL.ink }}>Delivery arrived</span>
                <span className="block text-[13px]" style={{ color: FL.muted }}>Tap when supplier comes</span>
              </span>
              <ChevronRight size={16} style={{ color: FL.muted }} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      <button type="button" onClick={() => setShowEvents((v) => !v)} aria-expanded={showEvents}
        className="mock-card mt-4 w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left">
        <span className="grid shrink-0 place-items-center" aria-hidden="true"
          style={{ width: 30, height: 30, borderRadius: 8, background: '#ff9500', color: '#fff' }}>
          <AlertTriangle size={17} strokeWidth={2.2} />
        </span>
        <span className="flex-1 text-[17px] font-semibold" style={{ color: FL.ink }}>Report a problem</span>
        <ChevronRight size={16} style={{ color: FL.muted }} aria-hidden="true" />
      </button>
      {showEvents && (
        <div className="mock-card overflow-hidden mt-3">
          {EVENTS.map((e, i) => { const Icon = e.icon; return (
            <button key={e.label} type="button" onClick={() => onEvent(e.event)}
              className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left text-[15px] font-medium"
              style={{ color: FL.ink, ...(i > 0 ? { borderTop: `0.5px solid ${FL.border}` } : {}) }}>
              <Icon size={19} style={{ color: FL.muted }} aria-hidden="true" />{e.label}
              <ChevronRight size={15} className="ml-auto" style={{ color: FL.muted }} aria-hidden="true" />
            </button> ); })}
        </div>
      )}

      {/* Staff tab bar — mock board: Today / Checks / Temps / Delivery */}
      <nav aria-label="Staff" className="mock-staff-tabbar">
        <button type="button" aria-current="page" className="is-active"><Home size={22} /><span>Today</span></button>
        <button type="button" onClick={() => first && onGroup(first.id)}><ListChecks size={22} /><span>Checks</span></button>
        <button type="button" onClick={() => onGroup('temp-checks')}><Thermometer size={22} /><span>Temps</span></button>
        <button type="button" onClick={() => onEvent({ type: 'daily-records', kind: 'receivingSending' })}><Truck size={22} /><span>Delivery</span></button>
      </nav>
    </div>
  );
}
