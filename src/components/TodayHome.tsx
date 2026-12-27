import { useState, type CSSProperties } from 'react';
import { format } from 'date-fns';
import {
  ListChecks, Thermometer, ArrowRight, CloudUpload, CalendarOff, Play,
  Bell, MapPin, CalendarDays, Check, Clock, ShieldCheck, ShieldAlert,
  TrendingUp, ChevronRight, CalendarClock,
} from 'lucide-react';
import { buildTodayTasks, computeCompliance } from '../lib/todayTasks';
import type { Tab } from '../lib/nav';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import EmptyState from './EmptyState';
import { backupStatus } from '../lib/backupStatus';
import SearchBox from './SearchBox';
import { TodayAlerts } from './Phase2Alerts';
import { addClosedRange, isClosedDay, loadClosedRanges, reopenDate } from '../lib/closedDays';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { GUIDED_PERIOD_LABELS } from '../lib/guidedFlow';
import { ComplianceRing, GlowBackdrop, Sparkline } from './visuals';
import { load, loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { cafeHero } from '../lib/kaioPhotos';
import { gatherVerifierScore } from '../lib/verifierScore';
import { expiryAlerts, loadCertificates } from '../lib/expiry';
import { listCorrectiveActions } from '../lib/correctiveActions';
import ExceptionBoard from './ExceptionBoard';
import EscalationCard from './EscalationCard';
import { BetaOdometer } from './BetaTransitions';

/**
 * Last-7-days temperature-check completion (%) derived from the
 * existing units/records — visual only, no data model change.
 * Returns null until at least two days have any record, so the
 * sparkline never invents a trend from a single day.
 */
function tempCheckTrend(today: string): number[] | null {
  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  if (units.length === 0) return null;
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const points: number[] = [];
  let daysWithData = 0;
  for (let back = 6; back >= 0; back--) {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() - back);
    const date = format(d, 'yyyy-MM-dd');
    const done = units.filter((u) =>
      records.some((r) => r.unitId === u.id && r.date === date && r.temperature),
    ).length;
    if (done > 0) daysWithData++;
    points.push(Math.round((done / units.length) * 100));
  }
  return daysWithData >= 2 ? points : null;
}

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

/* Coloured icon tiles for due-check rows (screenshot palette). */
const TILE_COLOURS = [
  { bg: 'rgba(20,184,166,0.22)', fg: '#2dd4bf' },
  { bg: 'rgba(59,130,246,0.22)', fg: '#60a5fa' },
  { bg: 'rgba(168,85,247,0.22)', fg: '#c084fc' },
  { bg: 'rgba(245,158,11,0.22)', fg: '#fbbf24' },
];
const AVATAR_COLOURS = ['#0d9488', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#0891b2'];

/**
 * Manager dashboard (Today home) — layout follows Shubh's reference
 * screenshot: logo + bell/avatar header, greeting, venue + open pill,
 * date pill, compliance ring card, verifier readiness card, due
 * checks and expiry alerts. Every number is real local Kaio data;
 * where a venue has no data yet the card says so instead of
 * inventing sample figures.
 */
export default function TodayHome({
  recorder,
  onOpen,
  onChecks,
  onGuided,
  onChillerGrid,
  onBackup,
  onStaffMode,
}: {
  recorder: string;
  onOpen: (tab: Tab) => void;
  onChecks: () => void;
  onGuided: () => void;
  onChillerGrid: () => void;
  onBackup: () => void;
  onStaffMode?: () => void;
}) {
  const now = new Date();
  const today = format(now, 'yyyy-MM-dd');
  const [, setClosedTick] = useState(0);
  const closedToday = isClosedDay(today, loadClosedRanges());
  const tasks = buildTodayTasks(today);
  const c = computeCompliance(tasks);
  const guided = closedToday ? null : loadGuidedQueue().queue;
  const guidedDue = guided?.items.length ?? 0;
  const bk = backupStatus();
  const trend = closedToday ? null : tempCheckTrend(today);

  /* ---- real dashboard data ---- */
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning,' : hour < 17 ? 'Good afternoon,' : 'Good evening,';
  const shiftLabel = hour < 12 ? 'Morning shift' : hour < 17 ? 'Afternoon shift' : 'Evening shift';
  const venue = loadStr(STORAGE_KEYS.venueTitle).trim();
  const inProgress = tasks.filter((t) => t.status === 'needs_action').length;
  const dueCount = tasks.filter((t) => t.status === 'due').length;
  const remaining = dueCount + inProgress + c.overdue;
  const critical = listCorrectiveActions().filter((a) => a.followUpNeeded).length;
  const verifier = gatherVerifierScore(today);
  const expiry = expiryAlerts(loadCertificates(), today);
  const bellCount = c.overdue + expiry.length;
  const staff = load<{ id: string; name: string }[]>(STORAGE_KEYS.staffList, [])
    .filter((s) => s?.name?.trim());
  const training = load<{ staffId?: string; staffName?: string; competent?: boolean }[]>(
    STORAGE_KEYS.trainingRecords, [],
  );
  const certifiedIds = new Set(
    training.filter((t) => t.competent !== false).map((t) => t.staffId || t.staffName).filter(Boolean),
  );
  const reviews = load<{ periodEnd?: string; date?: string }[]>(STORAGE_KEYS.reviews, []);
  const lastReview = reviews
    .map((r) => r.date || r.periodEnd)
    .filter((d): d is string => Boolean(d))
    .sort()
    .pop();
  const dueTasks = tasks.filter((t) => t.status !== 'completed');

  const trackLabel = closedToday
    ? 'Closed today'
    : c.total === 0
      ? 'Set up your checks'
      : remaining === 0
        ? 'All done'
        : c.overdue > 0
          ? 'Needs attention'
          : c.pct >= 50
            ? 'On Track'
            : 'Getting started';
  const remainingText = closedToday
    ? 'Checks are paused while the venue is closed.'
    : c.total === 0
      ? 'Add fridges and freezers to start today’s checks.'
      : remaining === 0
        ? 'Every check is done — 100% for today.'
        : `${remaining} check${remaining === 1 ? '' : 's'} remaining to reach 100%`;

  const legend = [
    { label: `${c.completed} Done`, colour: '#2dd4bf', count: c.completed },
    { label: 'In Progress', colour: '#94a3b8', count: inProgress },
    { label: `${dueCount} Due`, colour: '#f59e0b', count: dueCount },
    { label: `${c.overdue} Overdue`, colour: '#ef4444', count: c.overdue },
  ];

  return (
    <div className="kv-page w-full min-w-0 max-w-2xl mx-auto px-3 min-[400px]:px-4 sm:px-6 pt-5 sm:pt-6 pb-8 md:pb-10">
      <GlowBackdrop tone={c.total === 0 ? 'neutral' : c.statusTone} />

      {/* ================= Manager dashboard panel ================= */}
      <section
        aria-label="Manager dashboard"
        className="relative overflow-hidden rounded-[28px] mb-4 text-white shadow-xl min-w-0 max-w-full"
        style={{
          background: 'linear-gradient(165deg, #0a2e4a 0%, #062a3c 55%, #04222e 100%)',
          ['--bg-alt' as string]: 'rgba(255,255,255,0.14)',
        } as CSSProperties}
      >
        {/* Café photo backdrop strip behind the header */}
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          <img src={cafeHero.src} alt="" loading="lazy" decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
            style={{ opacity: 0.32, position: 'absolute', inset: 0, width: '100%', height: '100%', maxHeight: '100%', objectFit: 'cover' }} />
          <div className="absolute inset-0"
            style={{ background: 'linear-gradient(180deg, rgba(6,42,60,0.50), rgba(6,42,60,0.94) 52%, #04222e 78%)' }} />
        </div>

        <div className="relative p-3.5 min-[400px]:p-4 sm:p-5 min-w-0">
          {/* Header: logo left, bell + avatar right */}
          <div className="flex items-start justify-end gap-2 min-w-0">
            <div className="flex items-center gap-2 min-[400px]:gap-3 pt-0.5 shrink-0">
              <button
                type="button"
                onClick={onChecks}
                aria-label={bellCount > 0 ? `${bellCount} alerts — view checks` : 'No alerts — view checks'}
                className="relative w-11 h-11 shrink-0 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.16)' }}
              >
                <Bell size={19} />
                {bellCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
                    style={{ background: '#ef4444' }}>
                    {bellCount}
                  </span>
                )}
              </button>
              <span
                aria-hidden="true"
                className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                style={{ background: 'linear-gradient(135deg,#0d9488,#0891b2)', border: '2px solid #2dd4bf' }}
              >
                {initials(recorder || venue || 'Kaio')}
              </span>
            </div>
          </div>

          {/* Greeting + date pill */}
          <div className="flex items-end justify-between gap-2 min-[400px]:gap-3 mt-3 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-white/75">{greeting}</p>
              <h1 className="text-[22px] min-[430px]:text-2xl font-bold tracking-tight leading-tight line-clamp-2 [overflow-wrap:anywhere]">
                {recorder || venue || 'Welcome to Kaio'}
              </h1>
            </div>
            <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 min-[400px]:px-3 py-2 rounded-xl shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)' }}>
              <CalendarDays size={14} className="text-teal-300" />
              {format(now, 'EEE, MMM d')}
            </span>
          </div>

          {/* Venue + open/closed pill */}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <span className="flex items-center gap-1 text-sm text-teal-100/90 min-w-0 flex-1 basis-[180px]">
              <MapPin size={15} className="text-teal-300 shrink-0" />
              <span className="truncate min-w-0">{venue || 'Your venue — add its name in Settings'}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 whitespace-nowrap"
              style={{
                background: closedToday ? 'rgba(239,68,68,0.18)' : 'rgba(20,184,166,0.20)',
                color: closedToday ? '#fca5a5' : '#5eead4',
              }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: closedToday ? '#ef4444' : '#2dd4bf' }} />
              {closedToday ? 'Closed today' : `Open • ${shiftLabel}`}
            </span>
          </div>

          {/* ---- Compliance card ---- */}
          <div className="rounded-3xl mt-4 p-3.5 min-[400px]:p-4 sm:p-5 min-w-0"
            style={{ background: 'linear-gradient(140deg, rgba(13,84,110,0.55), rgba(8,47,73,0.65))', border: '1px solid rgba(94,234,212,0.22)' }}>
            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-5 min-w-0">
              <div className="flex flex-col items-center shrink-0 max-w-full">
                <ComplianceRing pct={closedToday ? 100 : c.pct} tone={c.total === 0 ? 'neutral' : c.statusTone} size={128} strokeWidth={10}>
                  <span className="text-[30px] font-extrabold leading-none text-white">{closedToday ? '—' : `${c.pct}%`}</span>
                  <span className="text-[11px] text-white/75 text-center leading-tight mt-1">Today’s<br />Compliance</span>
                </ComplianceRing>
                <span className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full -mt-2 relative whitespace-nowrap max-w-full"
                  style={{ background: 'rgba(20,184,166,0.25)', color: '#99f6e4' }}>
                  <Check size={12} />
                  {closedToday ? 'Paused today' : `${c.completed} of ${c.total} checks done`}
                </span>
              </div>

              <div className="flex-1 min-w-0 w-full">
                <p className="text-[10px] font-bold tracking-[0.14em] uppercase text-teal-200/80 break-words">Today’s compliance gauge</p>
                <p className="flex flex-wrap items-center gap-1.5 text-xl font-bold mt-0.5 leading-tight break-words">
                  {trackLabel}
                  {trackLabel === 'On Track' && <TrendingUp size={18} className="text-teal-300" />}
                </p>
                <p className="text-[13px] text-white/70 leading-snug break-words">{remainingText}</p>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-3 text-xs">
                  {legend.map((l) => (
                    <span key={l.label} className="flex items-center gap-1.5 text-white/85 min-w-0 leading-tight">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.colour }} />
                      {l.label}
                    </span>
                  ))}
                </div>
                <div className="flex h-2 rounded-full overflow-hidden mt-2" style={{ background: 'rgba(255,255,255,0.14)' }}
                  role="img" aria-label={`${c.completed} done, ${inProgress} in progress, ${dueCount} due, ${c.overdue} overdue`}>
                  {legend.filter((l) => l.count > 0).map((l) => (
                    <span key={l.label} style={{ width: `${(l.count / Math.max(1, c.total)) * 100}%`, background: l.colour }} />
                  ))}
                </div>

                <div className="grid grid-cols-3 mt-4 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
                  {[
                    { icon: Check, value: c.completed, label: 'Completed' },
                    { icon: Clock, value: remaining, label: 'Remaining' },
                    { icon: ShieldAlert, value: critical, label: 'Critical Issues' },
                  ].map((s, i) => (
                    <div key={s.label} className={`min-w-0 ${i > 0 ? 'pl-2.5 min-[400px]:pl-3' : ''}`}
                      style={i > 0 ? { borderLeft: '1px solid rgba(255,255,255,0.12)' } : undefined}>
                      <p className="flex items-center gap-1.5 text-base font-bold min-w-0">
                        <s.icon size={15} className="text-teal-300" />{s.value}
                      </p>
                      <p className="text-[11px] text-white/60 leading-tight break-words">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {trend && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-3 min-w-0">
                <Sparkline points={trend} tone={c.statusTone} width={118} height={30}
                  label={`Temperature checks completed over the last 7 days: ${trend.join('%, ')}%`} />
                <span className="text-[10px] font-semibold tracking-[0.12em] uppercase text-white/50">
                  Temp checks · 7 days
                </span>
              </div>
            )}
          </div>

          {/* ---- Verifier readiness card ---- */}
          <div className="rounded-3xl mt-3 p-3.5 min-[400px]:p-4 sm:p-5 min-w-0"
            style={{ background: 'rgba(8,47,73,0.55)', border: '1px solid rgba(148,197,255,0.18)' }}>
            <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-teal-200/80 leading-snug break-words">
              <ShieldCheck size={14} className="text-teal-300" /> Verifier readiness score
            </p>
            <p className="mt-1">
              {/* Beta: digits roll; live: plain number, same class. */}
              <BetaOdometer value={verifier.score} className="text-[42px] min-[430px]:text-5xl font-extrabold tracking-tight" />
              <span className="text-lg text-white/55 font-medium"> /100</span>
            </p>
            <div className="h-2 rounded-full overflow-hidden mt-2" style={{ background: 'rgba(255,255,255,0.14)' }}
              role="img" aria-label={`Verifier readiness ${verifier.score} out of 100`}>
              <div className="h-full rounded-full"
                style={{ width: `${verifier.score}%`, background: 'linear-gradient(90deg,#38bdf8,#2dd4bf,#34d399)' }} />
            </div>
            <p className="text-sm font-semibold mt-3 break-words">
              {verifier.score >= 90 ? 'Ready for audit' : verifier.label}
            </p>
            <p className="flex items-start gap-1.5 text-xs text-white/65 mt-0.5 leading-snug break-words">
              <Check size={13} className="text-teal-300" />
              {lastReview
                ? `Last 4-week review ${format(new Date(`${lastReview.slice(0, 10)}T12:00:00`), 'MMM d, yyyy')}`
                : 'No verification review recorded yet'}
            </p>

            {staff.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3 min-w-0">
                <span className="flex -space-x-2 shrink-0">
                  {staff.slice(0, 3).map((s, i) => (
                    <span key={s.id || s.name} title={s.name}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold ring-2"
                      style={{ background: AVATAR_COLOURS[i % AVATAR_COLOURS.length], ['--tw-ring-color' as string]: '#0a2e4a' } as CSSProperties}>
                      {initials(s.name)}
                    </span>
                  ))}
                  {staff.length > 3 && (
                    <span className="w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold ring-2"
                      style={{ background: '#123a52', ['--tw-ring-color' as string]: '#0a2e4a' } as CSSProperties}>
                      +{staff.length - 3}
                    </span>
                  )}
                </span>
                <span className="text-[13px] text-white/80 min-w-0 flex-1 basis-[160px] leading-snug break-words">
                  {certifiedIds.size > 0
                    ? `${certifiedIds.size} staff certified`
                    : `${staff.length} staff on team · training not recorded yet`}
                </span>
              </div>
            ) : (
              <button type="button" onClick={() => onOpen('staff')}
                className="inline-flex min-h-11 items-center text-[13px] font-semibold text-teal-200 underline underline-offset-2 mt-1.5 text-left leading-snug">
                Add staff &amp; training records
              </button>
            )}
          </div>

          {/* ---- Due checks ---- */}
          <div className="flex items-center justify-between gap-2 mt-5 mb-1 min-w-0">
            <h2 className="text-base font-bold min-w-0 truncate">Due Checks</h2>
            <button type="button" onClick={onChecks}
              className="flex items-center gap-0.5 min-h-11 px-2 -mr-2 shrink-0 whitespace-nowrap text-[13px] font-semibold text-teal-300">
              View all <ChevronRight size={15} />
            </button>
          </div>
          <div className="rounded-3xl overflow-hidden" style={{ background: 'rgba(8,47,73,0.45)', border: '1px solid rgba(148,197,255,0.14)' }}>
            {closedToday ? (
              <p className="text-sm text-white/70 px-3 min-[400px]:px-4 py-4 break-words">Closed today — checks are paused, nothing is due.</p>
            ) : dueTasks.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-white/80 px-3 min-[400px]:px-4 py-4 break-words">
                <Check size={16} className="text-teal-300" />
                {c.total === 0 ? 'No checks set up yet — add your equipment below.' : 'Everything’s done for today.'}
              </p>
            ) : (
              dueTasks.slice(0, 4).map((t, i) => {
                const Icon = t.icon;
                const tile = TILE_COLOURS[i % TILE_COLOURS.length];
                const overdue = t.status === 'overdue';
                return (
                  <button key={t.id} type="button" onClick={() => onOpen(t.tab)}
                    className="w-full min-w-0 min-h-[64px] flex items-center gap-2.5 min-[400px]:gap-3 px-3 min-[400px]:px-4 py-3 text-left"
                    style={i > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}>
                    <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                      style={{ background: tile.bg, color: tile.fg }}>
                      <Icon size={21} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-bold leading-tight line-clamp-2 [overflow-wrap:anywhere]">
                        {t.id.startsWith('temp-') ? 'Temperature Log' : t.label}
                      </span>
                      <span className="block text-xs text-white/60 truncate">{t.location || t.due}</span>
                    </span>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 max-w-[104px] text-center leading-tight break-words"
                      style={overdue
                        ? { background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }
                        : { background: 'rgba(245,158,11,0.22)', color: '#fcd34d' }}>
                      {overdue ? `Overdue${t.due !== 'Overdue' ? ` ${t.due}` : ''}` : `Due ${t.due}`}
                    </span>
                    <ChevronRight size={16} className="text-white/40 shrink-0 hidden min-[400px]:block" />
                  </button>
                );
              })
            )}
          </div>

          {/* ---- Expiry alerts ---- */}
          <div className="flex items-center justify-between gap-2 mt-5 mb-1 min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold min-w-0">
              Expiry Alerts
              {expiry.length > 0 && (
                <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                  style={{ background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#ef4444' }} />
                  {expiry.length}
                </span>
              )}
            </h2>
            <button type="button" onClick={() => onOpen('verify')}
              className="flex items-center gap-0.5 min-h-11 px-2 -mr-2 shrink-0 whitespace-nowrap text-[13px] font-semibold text-teal-300">
              View all <ChevronRight size={15} />
            </button>
          </div>
          <div className="rounded-3xl overflow-hidden mb-1" style={{ background: 'rgba(8,47,73,0.45)', border: '1px solid rgba(148,197,255,0.14)' }}>
            {expiry.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-white/70 px-3 min-[400px]:px-4 py-4 break-words">
                <Check size={16} className="text-teal-300" /> No certificates expiring in the next 30 days.
              </p>
            ) : (
              expiry.slice(0, 3).map((e, i) => (
                <button key={e.cert.id} type="button" onClick={() => onOpen('verify')}
                  className="w-full min-w-0 min-h-[64px] flex items-center gap-2.5 min-[400px]:gap-3 px-3 min-[400px]:px-4 py-3 text-left"
                  style={i > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}>
                  <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                    style={{ background: 'rgba(239,68,68,0.18)', color: '#fca5a5' }}>
                    <CalendarClock size={21} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold leading-tight line-clamp-2 [overflow-wrap:anywhere]">
                      {e.cert.name}{e.cert.holder ? ` · ${e.cert.holder}` : ''}
                    </span>
                    <span className="block text-xs text-white/60 truncate">{e.message}</span>
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 max-w-[104px] text-center leading-tight break-words"
                    style={e.state === 'expired'
                      ? { background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }
                      : { background: 'rgba(245,158,11,0.22)', color: '#fcd34d' }}>
                    {e.state === 'expired' ? 'Expired' : e.daysLeft === 0 ? 'Today' : `${e.daysLeft}d left`}
                  </span>
                  <ChevronRight size={16} className="text-white/40 shrink-0 hidden min-[400px]:block" />
                </button>
              ))
            )}
          </div>
        </div>
      </section>

      <div className="mb-4 min-w-0 max-w-full"><ExceptionBoard /></div>
      <div className="mb-4 min-w-0 max-w-full"><EscalationCard onOpen={onOpen} /></div>

      {/* ================= Existing actions below ================= */}
      {onStaffMode && (<button onClick={onStaffMode} className="card w-full min-w-0 min-h-[64px] p-3.5 min-[400px]:p-4 mb-4 flex items-center gap-3 text-left"><span className="task-card-icon" style={{background:'var(--mock-grad-soft)',color:'var(--navy)'}}><ListChecks size={20}/></span><span className="flex-1 min-w-0"><span className="block text-sm font-bold break-words" style={{color:'var(--text)'}}>Staff mode</span><span className="block text-xs leading-snug break-words" style={{color:'var(--text-muted)'}}>Simple task cards for staff — hand over the tablet</span></span><ArrowRight size={18} className="shrink-0" style={{color:'var(--navy)'}}/></button>)}
      <SearchBox onHit={(h) => (h.id === 'chiller-grid' ? onChillerGrid() : onOpen(h.id))} />

      {(bk.never || bk.stale) && (
        <div className="mb-4">
          <AlertBanner
            variant="warning"
            title={bk.never ? 'Back up your records' : 'Backup recommended'}
            icon={CloudUpload}
          >
            <button onClick={onBackup} className="underline font-semibold inline-flex min-h-11 items-center" style={{ color: 'inherit' }}>Back up now</button> — your data lives on this device only.
          </AlertBanner>
        </div>
      )}

      <TodayAlerts />

      {closedToday ? (
        <div className="mb-4">
          <AlertBanner variant="info" title="Closed today — tasks paused" icon={CalendarOff}>
            No checks are due today and it won't count as missed.{' '}
            <button onClick={() => { reopenDate(today, { who: recorder }); setClosedTick((t) => t + 1); }} className="underline font-semibold inline-flex min-h-11 items-center" style={{ color: 'inherit' }}>
              Undo — we're open
            </button>
          </AlertBanner>
        </div>
      ) : (
        <div className="mb-4">
          <button
            onClick={() => { addClosedRange(today, today, undefined, { who: recorder }); setClosedTick((t) => t + 1); }}
            className="text-xs font-semibold flex items-center gap-1.5 min-h-11 px-2 -ml-2 text-left leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            <CalendarOff size={14} /> Mark venue closed today
          </button>
        </div>
      )}

      {closedToday ? null : c.total > 0 ? (
        <div className="space-y-2">
          <Button block size="lg" icon={Play} onClick={onGuided} className="whitespace-normal text-center leading-snug">
            {guidedDue > 0
              ? `Start guided checks — ${guidedDue} due`
              : 'Guided checks — all done today'}
          </Button>
          <p className="text-xs text-center leading-snug break-words px-1" style={{ color: 'var(--text-muted)' }}>
            {guided
              ? `${GUIDED_PERIOD_LABELS[guided.period]}: everything due, one by one — tap and the next one comes up.${guided.nextDueLabel ? ` Next: ${guided.nextDueLabel.toLowerCase()}.` : ''}`
              : 'Fridge by fridge: tap the temperature, it saves and the next one comes up.'}
          </p>
          <Button block size="lg" variant="secondary" icon={ListChecks} onClick={onChecks} className="whitespace-normal text-center leading-snug">Start today's checks</Button>
          <Button block size="lg" variant="secondary" icon={Thermometer} onClick={onChillerGrid} className="whitespace-normal text-center leading-snug">Chiller grid — all fridges</Button>
        </div>
      ) : (
        <div className="mt-2">
          <EmptyState
            icon={Thermometer}
            scene="fridge"
            title="No daily checks set up yet"
            description="Add your fridges and freezers to start tracking today's compliance."
            actionLabel="Set up temperatures"
            onAction={() => onOpen('temps')}
          />
        </div>
      )}
    </div>
  );
}
