import { useState, type CSSProperties } from 'react';
import { format } from 'date-fns';
import {
  ListChecks, Thermometer, ArrowRight, CalendarOff, Play,
  Bell, MapPin, CalendarDays, Check, ShieldCheck, ShieldAlert,
  ChevronRight, CalendarClock, MoreVertical, Settings as SettingsIcon,
} from 'lucide-react';
import { buildTodayTasks, computeCompliance, dueTodayTasks } from '../lib/todayTasks';
import type { Tab } from '../lib/nav';
import { Button } from './ui/Button';
import EmptyState from './EmptyState';
import { TodayAlerts } from './Phase2Alerts';
import { addClosedRange, isClosedDay, loadClosedRanges, reopenDate } from '../lib/closedDays';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { GUIDED_PERIOD_LABELS } from '../lib/guidedFlow';
import { GlowBackdrop } from './visuals';
import { loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { cafeHero } from '../lib/kaioPhotos';
import { gatherVerifierScore } from '../lib/verifierScore';
import { expiryAlerts, loadCertificates } from '../lib/expiry';
import { listCorrectiveActions } from '../lib/correctiveActions';

/* Coloured icon tiles for due-check rows (screenshot palette). */
const TILE_COLOURS = [
  { bg: 'rgba(20,184,166,0.22)', fg: '#2dd4bf' },
  { bg: 'rgba(59,130,246,0.22)', fg: '#60a5fa' },
  { bg: 'rgba(168,85,247,0.22)', fg: '#c084fc' },
  { bg: 'rgba(245,158,11,0.22)', fg: '#fbbf24' },
];

/**
 * Manager dashboard (Today home), slim: greeting, venue/shift pill,
 * date, ONE progress row (no ring/gauge/legend/tiles repeating it),
 * a verifier-readiness chip (full score in Verify), one primary Start
 * button, Due Checks and Expiry Alerts lists. The app header/sidebar
 * already carries the logo and avatar, so neither repeats here.
 * Search lives in Records; demo/clear-today/full-reset, backup and
 * notification settings live in Settings.
 *
 * Due count: `remaining` from computeCompliance — every task not yet
 * completed, overdue included (see isDueTask). The Start button, the
 * progress row and the Due Checks heading/list all use that one count.
 */
export default function TodayHome({
  recorder,
  onOpen,
  onChecks,
  onGuided,
  onChillerGrid,
  onHQ,
}: {
  recorder: string;
  onOpen: (tab: Tab) => void;
  onChecks: () => void;
  onGuided: () => void;
  onChillerGrid: () => void;
  onHQ?: () => void;
}) {
  const now = new Date();
  const today = format(now, 'yyyy-MM-dd');
  const [, setClosedTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const closedToday = isClosedDay(today, loadClosedRanges());
  const tasks = buildTodayTasks(today);
  const c = computeCompliance(tasks);
  const dueTasks = dueTodayTasks(tasks);
  const remaining = c.remaining;
  // Guided period/next-due wording only — guided step counts (each
  // fridge, each diary line, open/skip reminders) are never shown as a
  // competing "due" number.
  const guided = closedToday ? null : loadGuidedQueue().queue;

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning,' : hour < 17 ? 'Good afternoon,' : 'Good evening,';
  const shiftLabel = hour < 12 ? 'Morning shift' : hour < 17 ? 'Afternoon shift' : 'Evening shift';
  const venue = loadStr(STORAGE_KEYS.venueTitle).trim();
  const critical = listCorrectiveActions().filter((a) => a.followUpNeeded).length;
  const verifier = gatherVerifierScore(today);
  const expiry = expiryAlerts(loadCertificates(), today);
  const bellCount = c.overdue + expiry.length;

  const progressText = closedToday
    ? 'Closed today — checks are paused'
    : c.total === 0
      ? 'Set up your checks to get started'
      : remaining === 0
        ? `Today ${c.completed}/${c.total} done — all done`
        : `Today ${c.completed}/${c.total} done · ${remaining} due${c.overdue > 0 ? ` (${c.overdue} overdue)` : ''}`;

  const toggleClosed = () => {
    if (closedToday) reopenDate(today);
    else addClosedRange(today, today);
    setMenuOpen(false);
    setClosedTick((t) => t + 1);
  };

  return (
    <div className="kv-page max-w-2xl mx-auto px-4 sm:px-6 pt-4 pb-6 md:pb-10">
      <GlowBackdrop tone={c.total === 0 ? 'neutral' : c.statusTone} />

      {/* ================= Manager dashboard panel ================= */}
      <section
        aria-label="Manager dashboard"
        className="relative overflow-hidden rounded-[28px] mb-4 text-white shadow-xl"
        style={{
          background: 'linear-gradient(165deg, #0a2e4a 0%, #062a3c 55%, #04222e 100%)',
          ['--bg-alt' as string]: 'rgba(255,255,255,0.14)',
        } as CSSProperties}
      >
        {/* Café photo backdrop strip behind the header (slim hero) */}
        <div className="absolute inset-x-0 top-0 pointer-events-none" style={{ height: 150 }} aria-hidden="true">
          <img src={cafeHero.src} alt="" loading="lazy" decoding="async"
            className="absolute inset-0 w-full h-full object-cover" style={{ opacity: 0.32 }} />
          <div className="absolute inset-0"
            style={{ background: 'linear-gradient(180deg, rgba(6,42,60,0.55), rgba(6,42,60,0.94) 88%)' }} />
        </div>

        <div className="relative p-4 sm:p-5">
          {/* Greeting + date, bell, overflow (mark closed etc.) */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] text-white/75">{greeting}</p>
              <h1 className="text-xl font-bold tracking-tight truncate">
                {recorder || venue || 'Welcome to Kaio'}
              </h1>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)' }}>
                <CalendarDays size={14} className="text-teal-300" />
                {format(now, 'EEE, MMM d')}
              </span>
              <button
                type="button"
                onClick={onChecks}
                aria-label={bellCount > 0 ? `${bellCount} alerts — view checks` : 'No alerts — view checks'}
                className="relative w-9 h-9 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.16)' }}
              >
                <Bell size={17} />
                {bellCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
                    style={{ background: '#ef4444' }}>
                    {bellCount}
                  </span>
                )}
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="More options"
                  className="w-9 h-9 rounded-full flex items-center justify-center"
                  style={{ background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.16)' }}
                >
                  <MoreVertical size={17} />
                </button>
                {menuOpen && (
                  <>
                    <button
                      type="button"
                      aria-hidden="true"
                      tabIndex={-1}
                      className="fixed inset-0 z-10 cursor-default"
                      onClick={() => setMenuOpen(false)}
                    />
                    <div
                      role="menu"
                      className="absolute right-0 top-11 z-20 w-64 rounded-2xl p-1.5 shadow-xl"
                      style={{ background: '#0a2e4a', border: '1px solid rgba(94,234,212,0.25)' }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={toggleClosed}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm font-medium text-white"
                      >
                        <CalendarOff size={16} className="text-teal-300 shrink-0" />
                        {closedToday ? "Undo — we're open today" : 'Mark venue closed today'}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuOpen(false); onOpen('settings'); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm font-medium text-white"
                      >
                        <SettingsIcon size={16} className="text-teal-300 shrink-0" />
                        Demo, backup &amp; reminders
                        <span className="text-xs text-white/55">Settings</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Venue + open/closed pill (+ date on small screens) */}
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <span className="flex items-center gap-1 text-sm text-teal-100/90 min-w-0">
              <MapPin size={15} className="text-teal-300 shrink-0" />
              <span className="truncate">{venue || 'Your venue — add its name in Settings'}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full"
              style={{
                background: closedToday ? 'rgba(239,68,68,0.18)' : 'rgba(20,184,166,0.20)',
                color: closedToday ? '#fca5a5' : '#5eead4',
              }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: closedToday ? '#ef4444' : '#2dd4bf' }} />
              {closedToday ? 'Closed today' : `Open • ${shiftLabel}`}
            </span>
            <span className="sm:hidden flex items-center gap-1 text-xs font-semibold text-white/70">
              <CalendarDays size={13} className="text-teal-300" />
              {format(now, 'EEE, MMM d')}
            </span>
          </div>

          {/* ---- One compact progress row (the only progress display) ---- */}
          <div className="rounded-2xl mt-3.5 px-3.5 py-3"
            style={{ background: 'rgba(8,47,73,0.55)', border: '1px solid rgba(94,234,212,0.20)' }}>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold min-w-0 truncate">{progressText}</p>
              {!closedToday && c.total > 0 && (
                <span className="text-sm font-extrabold text-teal-200 shrink-0">{c.pct}%</span>
              )}
            </div>
            <div
              className="motion-progress mt-2"
              style={{ height: 6, background: 'rgba(255,255,255,0.14)' }}
              role="progressbar"
              aria-valuenow={closedToday ? 0 : c.pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={progressText}
            >
              <div
                className="motion-progress-fill motion-progress-fill--animate"
                style={{ '--value': closedToday ? 0 : c.pct / 100 } as CSSProperties}
              />
            </div>
            {critical > 0 && (
              <p className="flex items-center gap-1.5 text-xs font-semibold mt-2" style={{ color: '#fca5a5' }}>
                <ShieldAlert size={13} />
                {critical} critical issue{critical === 1 ? '' : 's'} needing follow-up
              </p>
            )}
          </div>

          {/* ---- Verifier readiness: chip only (full score in Verify) ---- */}
          <button
            type="button"
            onClick={() => onOpen('verify')}
            className="flex items-center gap-2 mt-3 text-[13px] font-semibold px-3 py-2 rounded-full"
            style={{ background: 'rgba(8,47,73,0.55)', border: '1px solid rgba(148,197,255,0.22)', color: '#dbeafe' }}
            aria-label={`Verifier readiness ${verifier.score} out of 100 — open Verify for the full score`}
          >
            <ShieldCheck size={15} className="text-teal-300" />
            Verifier readiness {verifier.score}/100
            <ChevronRight size={14} className="text-white/50" />
          </button>

          {/* ---- One primary Start; chiller grid is a secondary link ---- */}
          {!closedToday && c.total > 0 && (
            <div className="mt-4">
              <Button
                block
                size="lg"
                variant={remaining > 0 ? 'primary' : 'secondary'}
                icon={Play}
                onClick={onGuided}
              >
                {remaining > 0
                  ? `Start checks — ${remaining} due`
                  : 'Guided checks — all done today'}
              </Button>
              <p className="text-xs text-white/60 text-center mt-2">
                {guided
                  ? `${GUIDED_PERIOD_LABELS[guided.period]}: guided walks each fridge and diary step one by one.${guided.nextDueLabel ? ` Next: ${guided.nextDueLabel.toLowerCase()}.` : ''}`
                  : 'Guided walks each fridge and diary step one by one.'}
              </p>
              <div className="flex items-center justify-center gap-5 mt-1.5">
                <button
                  type="button"
                  onClick={onChillerGrid}
                  className="flex items-center gap-1.5 text-[13px] font-semibold text-teal-300 py-1"
                >
                  <Thermometer size={15} /> Chiller grid — all fridges
                </button>
                <button
                  type="button"
                  onClick={onChecks}
                  className="flex items-center gap-1.5 text-[13px] font-semibold text-teal-300 py-1"
                >
                  <ListChecks size={15} /> All today&apos;s checks
                </button>
              </div>
            </div>
          )}

          {/* ---- Due checks (count = Start/progress due count) ---- */}
          <div className="flex items-center justify-between mt-5 mb-2">
            <h2 className="text-base font-bold">
              Due Checks
              {!closedToday && remaining > 0 && (
                <span className="ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full align-middle"
                  style={{ background: 'rgba(245,158,11,0.22)', color: '#fcd34d' }}>
                  {remaining}
                </span>
              )}
            </h2>
            <button type="button" onClick={onChecks}
              className="flex items-center gap-0.5 text-[13px] font-semibold text-teal-300">
              View all <ChevronRight size={15} />
            </button>
          </div>
          <div className="rounded-3xl overflow-hidden" style={{ background: 'rgba(8,47,73,0.45)', border: '1px solid rgba(148,197,255,0.14)' }}>
            {closedToday ? (
              <p className="text-sm text-white/70 px-4 py-4">Closed today — checks are paused, nothing is due.</p>
            ) : dueTasks.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-white/80 px-4 py-4">
                <Check size={16} className="text-teal-300" />
                {c.total === 0 ? 'No checks set up yet — add your equipment below.' : 'Everything’s done for today.'}
              </p>
            ) : (
              <>
                {dueTasks.slice(0, 4).map((t, i) => {
                  const Icon = t.icon;
                  const tile = TILE_COLOURS[i % TILE_COLOURS.length];
                  const overdue = t.status === 'overdue';
                  return (
                    <button key={t.id} type="button" onClick={() => onOpen(t.tab)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left"
                      style={i > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}>
                      <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                        style={{ background: tile.bg, color: tile.fg }}>
                        <Icon size={21} />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-bold truncate">
                          {t.id.startsWith('temp-') ? 'Temperature Log' : t.label}
                        </span>
                        <span className="block text-xs text-white/60 truncate">{t.location || t.due}</span>
                      </span>
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                        style={overdue
                          ? { background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }
                          : { background: 'rgba(245,158,11,0.22)', color: '#fcd34d' }}>
                        {overdue ? `Overdue${t.due !== 'Overdue' ? ` ${t.due}` : ''}` : `Due ${t.due}`}
                      </span>
                      <ChevronRight size={16} className="text-white/40 shrink-0" />
                    </button>
                  );
                })}
                {dueTasks.length > 4 && (
                  <button type="button" onClick={onChecks}
                    className="w-full flex items-center justify-center gap-1 px-4 py-3 text-[13px] font-semibold text-teal-300"
                    style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    +{dueTasks.length - 4} more due — view all <ChevronRight size={14} />
                  </button>
                )}
              </>
            )}
          </div>

          {/* ---- Expiry alerts ---- */}
          <div className="flex items-center justify-between mt-5 mb-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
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
              className="flex items-center gap-0.5 text-[13px] font-semibold text-teal-300">
              View all <ChevronRight size={15} />
            </button>
          </div>
          <div className="rounded-3xl overflow-hidden mb-1" style={{ background: 'rgba(8,47,73,0.45)', border: '1px solid rgba(148,197,255,0.14)' }}>
            {expiry.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-white/70 px-4 py-4">
                <Check size={16} className="text-teal-300" /> No certificates expiring in the next 30 days.
              </p>
            ) : (
              <>
                {expiry.slice(0, 3).map((e, i) => (
                  <button key={e.cert.id} type="button" onClick={() => onOpen('verify')}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left"
                    style={i > 0 ? { borderTop: '1px solid rgba(255,255,255,0.08)' } : undefined}>
                    <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                      style={{ background: 'rgba(239,68,68,0.18)', color: '#fca5a5' }}>
                      <CalendarClock size={21} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-bold truncate">
                        {e.cert.name}{e.cert.holder ? ` · ${e.cert.holder}` : ''}
                      </span>
                      <span className="block text-xs text-white/60 truncate">{e.message}</span>
                    </span>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                      style={e.state === 'expired'
                        ? { background: 'rgba(239,68,68,0.22)', color: '#fca5a5' }
                        : { background: 'rgba(245,158,11,0.22)', color: '#fcd34d' }}>
                      {e.state === 'expired' ? 'Expired' : e.daysLeft === 0 ? 'Today' : `${e.daysLeft}d left`}
                    </span>
                    <ChevronRight size={16} className="text-white/40 shrink-0" />
                  </button>
                ))}
                {expiry.length > 3 && (
                  <button type="button" onClick={() => onOpen('verify')}
                    className="w-full flex items-center justify-center gap-1 px-4 py-3 text-[13px] font-semibold text-teal-300"
                    style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    +{expiry.length - 3} more expiring — view all <ChevronRight size={14} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {onHQ && (<button onClick={onHQ} className="card w-full p-4 mb-4 flex items-center gap-3 text-left"><span className="task-card-icon" style={{background:'var(--mock-grad-soft)',color:'var(--navy)'}}><ListChecks size={20}/></span><span className="flex-1"><span className="block text-sm font-bold" style={{color:'var(--text)'}}>Franchise HQ</span><span className="block text-xs" style={{color:'var(--text-muted)'}}>Network overview, store scores & alerts (demo)</span></span><ArrowRight size={18} style={{color:'var(--navy)'}}/></button>)}

      {/* Overdue escalation + temperature trend warnings only — no
          notification opt-in/explanation or duplicate expiry banners. */}
      <TodayAlerts />

      {!closedToday && c.total === 0 && (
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
