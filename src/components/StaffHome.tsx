import { useEffect, useMemo, useState } from 'react';
import {
  Sunrise, Thermometer, Building2, Users, SprayCan, Sparkles, Flame,
  Snowflake, Gauge, MoonStar, Truck, NotebookPen, Bug, Wrench,
  Undo2, Soup, MessageSquareWarning, HeartPulse, CalendarOff,
  Play, Flame as StreakFlame, PartyPopper, LayoutGrid,
} from 'lucide-react';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { buildStaffCards, type StaffGroupId } from '../lib/staffGroups';
import {
  orderStaffCards, recordStreak, shiftGreeting, shiftPhase,
  shiftProgressPct, shiftSubline, sunArcT, STAFF_TABS, type StaffTab,
} from '../lib/staffShift';
import type { ChompKind } from '../lib/chompRecords';
import { load, loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { cafeHero, displayPhoto, freezerPhoto, fridgePhoto, type KaioPhoto } from '../lib/kaioPhotos';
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

const GROUP_PHOTOS: Record<StaffGroupId, KaioPhoto> = {
  opening: cafeHero,
  'temp-checks': fridgePhoto,
  facility: displayPhoto,
  staffing: cafeHero,
  'daily-cleaning': displayPhoto,
  'weekly-cleaning': cafeHero,
  cooking: displayPhoto,
  cooling: freezerPhoto,
  calibration: fridgePhoto,
  closing: cafeHero,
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

/** Animated progress ring with a sun-yellow arc on ocean teal. */
function SunRing({ pct, size = 76, stroke = 8, label, centre }: { pct: number; size?: number; stroke?: number; label: string; centre?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(pct));
    return () => cancelAnimationFrame(t);
  }, [pct]);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke="#fbbf24" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (shown / 100) * c}
          style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-white font-extrabold" style={{ fontSize: size * 0.26 }}>
        {centre ?? `${pct}%`}
      </span>
    </div>
  );
}

/** Kaio sun travelling its arc across the header — position = time of day. */
function SunArc({ t }: { t: number }) {
  const angle = Math.PI * (1 - t);
  const cx = 50 + 42 * Math.cos(angle);
  const cy = 34 - 28 * Math.sin(angle);
  return (
    <svg viewBox="0 0 100 38" className="w-full h-10" aria-hidden="true">
      <path d="M8 34 A42 28 0 0 1 92 34" fill="none" stroke="rgba(251,191,36,0.45)" strokeWidth="1.6" strokeDasharray="3 4" strokeLinecap="round" />
      <g style={{ transition: 'all 1s ease' }}>
        <circle cx={cx} cy={cy} r="7" fill="rgba(251,191,36,0.35)" />
        <circle cx={cx} cy={cy} r="4" fill="#fbbf24" />
      </g>
      <path d="M0 36 Q12.5 31 25 36 T50 36 T75 36 T100 36" fill="none" stroke="#2dd4bf" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

/**
 * Staff home — Kaio's own take, not a task-list replica.
 * Two tabs only: "Shift" keeps the first page to greeting, progress
 * and the single Start my shift hero; "More checks" holds the group
 * photo cards and event chips. Sun/ocean identity throughout;
 * no dashboards or manager tabs.
 */
export default function StaffHome({
  onGroup,
  onEvent,
  onStartShift,
}: {
  onGroup: (group: StaffGroupId) => void;
  onEvent: (event: StaffEvent) => void;
  onStartShift: () => void;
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
  const streak = useMemo(() => {
    const records = load<{ date?: string; timestamp?: string }[]>(STORAGE_KEYS.tempRecords, []);
    return recordStreak(records.map((r) => r.date ?? r.timestamp ?? ''), loaded.date);
  }, [loaded.date]);
  const dateLabel = now.toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' });
  const [tab, setTab] = useState<StaffTab>('shift');
  const hero = cards[0];
  const HeroIcon = hero ? GROUP_ICONS[hero.id] : Sunrise;

  return (
    <div className="w-full min-w-0 max-w-2xl mx-auto px-3 min-[400px]:px-4 sm:px-6 pt-5 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
      {/* Greeting under the Kaio sun */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
        <span
          className="grid place-items-center w-12 h-12 rounded-full text-lg font-extrabold text-white shrink-0 shadow-lg"
          style={{ background: 'linear-gradient(135deg,#f59e0b,#0a5e5e)' }}
          aria-hidden="true"
        >
          {(recorder.trim()[0] ?? 'K').toUpperCase()}
        </span>
        <div className="min-w-0 flex-1 basis-[170px]">
          <h1 className="text-xl font-extrabold leading-tight line-clamp-2 [overflow-wrap:anywhere]" style={{ color: 'var(--text)' }}>
            {shiftGreeting(now.getHours(), recorder)}
          </h1>
          <p className="text-sm leading-snug line-clamp-2 [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            {venue} · {dateLabel}
          </p>
        </div>
        {streak >= 2 && (
          <span
            className="ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold shrink-0 whitespace-nowrap"
            style={{ background: 'rgba(245,158,11,0.16)', color: '#d97706' }}
            title={`${streak} days in a row with checks logged`}
          >
            <StreakFlame size={14} /> {streak}-day streak
          </span>
        )}
      </div>
      <div className="mt-1 px-2"><SunArc t={sunArcT(now.getHours(), now.getMinutes())} /></div>
      <p className="text-sm font-medium leading-snug break-words" style={{ color: 'var(--text-muted)' }}>
        {loaded.closed ? 'Closed today — enjoy the break.' : shiftSubline(phase, totalDue)}
      </p>

      {/* Two-tab staff nav: Shift (start only) | More checks */}
      <nav
        className="mt-4 flex gap-1 rounded-full p-1"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        aria-label="Staff"
      >
        {STAFF_TABS.map((t) => {
          const Icon = t.id === 'shift' ? Sunrise : LayoutGrid;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={active}
              className="motion-tap flex items-center justify-center gap-1.5 min-w-0 min-h-12 rounded-full px-2 py-2.5 font-extrabold text-[13px] leading-tight whitespace-nowrap"
              style={{ flex: t.id === 'more' ? '1.45 1 0%' : '1 1 0%', ...(active
                ? { background: 'linear-gradient(135deg,#0a5e5e,#14b8a6)', color: '#fff', boxShadow: '0 6px 16px rgba(10,94,94,0.35)' }
                : { color: 'var(--text-muted)' }) }}
            >
              <Icon size={17} className="shrink-0 hidden min-[360px]:block" /> <span className="whitespace-nowrap">{t.label}</span>
              {t.id === 'more' && totalDue > 0 && (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-extrabold shrink-0 whitespace-nowrap"
                  style={active
                    ? { background: 'rgba(255,255,255,0.25)', color: '#fff' }
                    : { background: 'rgba(245,158,11,0.18)', color: '#d97706' }}
                >
                  {totalDue} due
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {tab === 'shift' && (loaded.closed ? (
        <div className="mt-6 rounded-[28px] p-5 sm:p-8 text-center min-w-0" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <CalendarOff size={36} className="mx-auto" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 font-semibold" style={{ color: 'var(--text)' }}>Closed today</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>No checks due while the venue is closed.</p>
        </div>
      ) : !hero ? (
        <div
          className="mt-6 rounded-[28px] p-5 sm:p-8 text-center text-white shadow-xl overflow-hidden relative min-w-0"
          style={{ background: 'linear-gradient(150deg,#0a5e5e,#0e7490 55%,#f59e0b 130%)' }}
        >
          <PartyPopper size={44} className="mx-auto" />
          <p className="mt-3 text-2xl font-extrabold leading-tight break-words">Shift sorted 🎉</p>
          <p className="text-sm opacity-90 mt-1 leading-snug break-words">
            Every check due right now is done{streak >= 2 ? ` — ${streak} days in a row` : ''}. Ka pai, team.
          </p>
          {loaded.queue.nextDueLabel && (
            <p className="text-xs opacity-80 mt-2">Next due: {loaded.queue.nextDueLabel}</p>
          )}
        </div>
      ) : (
        <>
          {/* Hero: next up + one-tap whole shift */}
          <Reveal index={0}>
            <section
              className="mt-5 rounded-[28px] overflow-hidden shadow-xl relative text-white"
              aria-label={`Next up: ${hero.label}`}
            >
              <img
                src={GROUP_PHOTOS[hero.id].src} alt="" loading="lazy"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0" style={{ background: 'linear-gradient(120deg,rgba(4,47,46,0.92) 30%,rgba(10,94,94,0.72) 65%,rgba(245,158,11,0.45))' }} />
              <div className="relative p-4 min-[400px]:p-5 sm:p-6 min-w-0">
                <div className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-300">Next up</p>
                    <h2 className="text-[22px] min-[430px]:text-2xl font-extrabold leading-tight mt-1 flex items-center gap-2 [overflow-wrap:anywhere]">
                      <HeroIcon size={26} className="shrink-0" /> <span className="min-w-0">{hero.label}</span>
                    </h2>
                    <p className="text-sm opacity-90 mt-0.5 leading-snug break-words">{hero.sub} · {hero.due} due</p>
                  </div>
                  <SunRing pct={pct} label={`Shift ${pct}% complete`} />
                </div>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={onStartShift}
                    className="motion-tap flex items-center justify-center gap-2 w-full min-[400px]:w-auto min-h-[52px] rounded-full bg-amber-400 text-teal-950 font-extrabold px-5 py-3 shadow-lg text-center leading-snug"
                  >
                    <Play size={18} fill="currentColor" /> Start my shift
                  </button>
                </div>
                <p className="text-xs opacity-80 mt-3 leading-snug break-words">
                  Start my shift walks you through all {totalDue} checks, one tap at a time.
                </p>
              </div>
            </section>
          </Reveal>

        </>
      ))}

      {tab === 'more' && (
        <>
          <h2 className="mt-6 mb-3 text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Checks by group
          </h2>
          {cards.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {loaded.closed ? 'Closed today — no checks due.' : 'Nothing due right now. Ka pai!'}
            </p>
          ) : (
            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2.5 min-[400px]:gap-3 min-w-0">
              {cards.map((card, i) => {
                const Icon = GROUP_ICONS[card.id];
                const share = totalDue > 0 ? Math.round((card.due / totalDue) * 100) : 0;
                return (
                  <Reveal key={card.id} index={i}>
                    <button
                      type="button"
                      onClick={() => onGroup(card.id)}
                      className="motion-tap relative w-full min-w-0 text-left rounded-[24px] overflow-hidden min-h-[140px] min-[430px]:min-h-[150px] flex shadow-lg text-white"
                      aria-label={`${card.label}, ${card.due} due`}
                    >
                      <img
                        src={GROUP_PHOTOS[card.id].src} alt="" loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                      <span className="absolute inset-0" style={{ background: 'linear-gradient(165deg,rgba(4,47,46,0.25),rgba(4,47,46,0.88) 78%)' }} />
                      <span className="relative flex flex-col justify-between gap-3 w-full min-w-0 p-3 min-[400px]:p-4">
                        <span className="flex items-start justify-between gap-2">
                          <span className="grid place-items-center w-9 h-9 min-[400px]:w-10 min-[400px]:h-10 shrink-0 rounded-2xl" style={{ background: 'rgba(255,255,255,0.18)', backdropFilter: 'blur(6px)' }}>
                            <Icon size={20} />
                          </span>
                          <SunRing pct={share} size={44} stroke={5} centre={String(card.due)} label={`${card.due} of ${totalDue} checks`} />
                        </span>
                        <span>
                          <span className="block text-[15px] min-[430px]:text-base font-extrabold leading-tight [overflow-wrap:anywhere]">{card.label}</span>
                          <span className="block text-xs opacity-90 mt-0.5 leading-snug break-words">{card.due} due · {card.sub}</span>
                        </span>
                      </span>
                    </button>
                  </Reveal>
                );
              })}
            </div>
          )}
      {/* Events — horizontal chip rail, not a card grid */}
      <h2 className="mt-8 mb-3 text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
        Something happened?
      </h2>
      <div className="flex gap-2.5 overflow-x-auto overscroll-x-contain max-w-full pb-3 -mx-3 px-3 min-[400px]:-mx-4 min-[400px]:px-4 sm:-mx-6 sm:px-6 scroll-px-4" style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}>
        {EVENTS.map((e) => {
          const Icon = e.icon;
          return (
            <button
              key={e.label}
              type="button"
              onClick={() => onEvent(e.event)}
              className="motion-tap shrink-0 flex items-center gap-2 min-h-12 rounded-full pl-2.5 pr-4 py-2 font-bold text-sm shadow whitespace-nowrap"
              style={{ background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)' }}
            >
              <span className="grid place-items-center w-8 h-8 shrink-0 rounded-full text-white" style={{ background: 'linear-gradient(135deg,#0a5e5e,#14b8a6)' }}>
                <Icon size={16} />
              </span>
              {e.label}
            </button>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
