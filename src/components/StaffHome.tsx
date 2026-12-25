import { useMemo } from 'react';
import {
  Sunrise, Thermometer, Building2, Users, SprayCan, Sparkles, Flame,
  Snowflake, Gauge, MoonStar, Truck, NotebookPen, Bug, Wrench,
  Undo2, Soup, MessageSquareWarning, HeartPulse, CheckCircle2, CalendarOff,
} from 'lucide-react';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { buildStaffCards, type StaffGroupId } from '../lib/staffGroups';
import type { ChompKind } from '../lib/chompRecords';
import { loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { Reveal } from './motion';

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
  | { type: 'chomp'; kind: ChompKind }
  | { type: 'module'; id: 'complaints' | 'staff' };

const EVENTS: { label: string; sub: string; icon: typeof Truck; gradient: string; event: StaffEvent }[] = [
  { label: 'Receiving & Sending', sub: 'Delivery arrived', icon: Truck, gradient: 'linear-gradient(135deg,#f97316,#c2410c)', event: { type: 'chomp', kind: 'receivingSending' } },
  { label: 'Diary Note', sub: 'Note something down', icon: NotebookPen, gradient: 'linear-gradient(135deg,#eab308,#a16207)', event: { type: 'chomp', kind: 'diaryTopics' } },
  { label: 'Pest Check', sub: 'Signs of pests?', icon: Bug, gradient: 'linear-gradient(135deg,#84cc16,#3f6212)', event: { type: 'chomp', kind: 'pestChecks' } },
  { label: 'Maintenance', sub: 'Something broken', icon: Wrench, gradient: 'linear-gradient(135deg,#78716c,#44403c)', event: { type: 'chomp', kind: 'maintenance' } },
  { label: 'Food Recall', sub: 'Product recalled', icon: Undo2, gradient: 'linear-gradient(135deg,#dc2626,#7f1d1d)', event: { type: 'chomp', kind: 'foodRecalls' } },
  { label: 'Hot Holding', sub: 'Food held hot', icon: Soup, gradient: 'linear-gradient(135deg,#fb7185,#be123c)', event: { type: 'chomp', kind: 'hotHolding' } },
  { label: 'Complaint', sub: 'Customer complaint', icon: MessageSquareWarning, gradient: 'linear-gradient(135deg,#d946ef,#86198f)', event: { type: 'module', id: 'complaints' } },
  { label: 'Sickness', sub: 'Staff unwell', icon: HeartPulse, gradient: 'linear-gradient(135deg,#38bdf8,#075985)', event: { type: 'module', id: 'staff' } },
];

/**
 * Staff home — ultra-simple, Chomp Kitchen App style. Colour
 * task-group cards with due counts; one tap starts that group's
 * guided flow. "Complete when it happens" event cards below.
 * No dashboards, analytics or manager tabs.
 */
export default function StaffHome({
  onGroup,
  onEvent,
}: {
  onGroup: (group: StaffGroupId) => void;
  onEvent: (event: StaffEvent) => void;
}) {
  const loaded = useMemo(() => loadGuidedQueue(), []);
  const cards = buildStaffCards(loaded.queue.items);
  const venue = loadStr(STORAGE_KEYS.venueTitle) || 'Your venue';
  const dateLabel = new Date(`${loaded.date}T12:00:00`).toLocaleDateString('en-NZ', {
    weekday: 'long', day: 'numeric', month: 'long',
  });

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-16">
      <h1 className="text-xl font-bold" style={{ color: 'var(--text)' }}>{venue}</h1>
      <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>{dateLabel}</p>

      {loaded.closed ? (
        <div className="mt-8 rounded-3xl p-6 text-center" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <CalendarOff size={36} className="mx-auto" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 font-semibold" style={{ color: 'var(--text)' }}>Closed today</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>No checks due while the venue is closed.</p>
        </div>
      ) : cards.length === 0 ? (
        <div className="mt-8 rounded-3xl p-6 text-center" style={{ background: 'linear-gradient(135deg,#22c55e,#15803d)', color: '#fff' }}>
          <CheckCircle2 size={40} className="mx-auto" />
          <p className="mt-3 text-lg font-bold">All done 🎉</p>
          <p className="text-sm opacity-90">Every check due right now is complete.</p>
        </div>
      ) : (
        <>
          <h2 className="mt-6 mb-3 text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Due now — tap a card to start
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {cards.map((card, i) => {
              const Icon = GROUP_ICONS[card.id];
              return (
                <Reveal key={card.id} index={i}>
                  <button
                    type="button"
                    onClick={() => onGroup(card.id)}
                    className="motion-tap w-full text-left rounded-3xl p-4 min-h-[132px] flex flex-col justify-between shadow-lg"
                    style={{ background: card.gradient, color: '#fff' }}
                    aria-label={`${card.label}, ${card.due} due`}
                  >
                    <span className="flex items-start justify-between">
                      <Icon size={30} />
                      <span className="rounded-full bg-white text-sm font-extrabold px-2.5 py-0.5" style={{ color: '#0f172a' }}>
                        {card.due} due
                      </span>
                    </span>
                    <span>
                      <span className="block text-lg font-bold leading-tight">{card.label}</span>
                      <span className="block text-xs opacity-90 mt-0.5">{card.sub}</span>
                    </span>
                  </button>
                </Reveal>
              );
            })}
          </div>
        </>
      )}

      <h2 className="mt-8 mb-3 text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
        Complete when it happens
      </h2>
      <div className="grid grid-cols-2 gap-3">
        {EVENTS.map((e, i) => {
          const Icon = e.icon;
          return (
            <Reveal key={e.label} index={i}>
              <button
                type="button"
                onClick={() => onEvent(e.event)}
                className="motion-tap w-full text-left rounded-3xl p-4 min-h-[104px] flex flex-col justify-between shadow"
                style={{ background: e.gradient, color: '#fff' }}
              >
                <Icon size={26} />
                <span>
                  <span className="block font-bold leading-tight">{e.label}</span>
                  <span className="block text-xs opacity-90 mt-0.5">{e.sub}</span>
                </span>
              </button>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}
