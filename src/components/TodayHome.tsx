import { useState } from 'react';
import { format } from 'date-fns';
import { ListChecks, Thermometer, ArrowRight, CloudUpload, CalendarOff, Play } from 'lucide-react';
import { buildTodayTasks, computeCompliance } from '../lib/todayTasks';
import type { Tab } from '../lib/nav';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import EmptyState from './EmptyState';
import { backupStatus } from '../lib/backupStatus';
import SearchBox from './SearchBox';
import { TodayAlerts } from './Phase2Alerts';
import { VerifierScoreCard } from './Phase3Cards';
import { addClosedRange, isClosedDay, loadClosedRanges, reopenDate } from '../lib/closedDays';
import DemoModeCard from './DemoModeCard';
import { loadGuidedQueue } from '../lib/guidedQueue';
import { GUIDED_PERIOD_LABELS } from '../lib/guidedFlow';
import { ComplianceRing, FridgeIllustration, GlowBackdrop, Sparkline } from './visuals';
import { load } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';

const TONE = { good: '#22c55e', warn: '#f59e0b', bad: '#ef4444' };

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

export default function TodayHome({
  recorder,
  onOpen,
  onChecks,
  onGuided,
  onChillerGrid,
  onBackup,
  onHQ,
}: {
  recorder: string;
  onOpen: (tab: Tab) => void;
  onChecks: () => void;
  onGuided: () => void;
  onChillerGrid: () => void;
  onBackup: () => void;
  onHQ?: () => void;
}) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [, setClosedTick] = useState(0);
  const closedToday = isClosedDay(today, loadClosedRanges());
  const tasks = buildTodayTasks(today);
  const c = computeCompliance(tasks);
  const guided = closedToday ? null : loadGuidedQueue().queue;
  const guidedDue = guided?.items.length ?? 0;
  const bk = backupStatus();
  const trend = closedToday ? null : tempCheckTrend(today);

  const chipText = c.total === 0 ? 'Set up' : c.overdue > 0 || c.pct < 60 ? 'Overdue' : c.pct < 90 ? 'Needs attention' : 'Good';
  const chipCls = c.total === 0 ? 'badge-neutral' : c.overdue > 0 || c.pct < 60 ? 'badge-danger' : c.pct < 90 ? 'badge-warn' : 'badge-success';

  return (
    <div className="kv-page max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10">
      <GlowBackdrop tone={c.total === 0 ? 'neutral' : c.statusTone} />
      <p className="text-[11px] font-medium tracking-[0.14em] uppercase mb-1" style={{ color: 'var(--text-faint)' }}>
        {format(new Date(), 'EEEE, d MMMM yyyy')}
      </p>
      <h1 className="text-xl font-semibold tracking-tight mb-4" style={{ color: 'var(--text)' }}>
        {recorder ? `Hi, ${recorder}` : "Today's compliance"}
      </h1>

      {onHQ && (<button onClick={onHQ} className="card w-full p-4 mb-4 flex items-center gap-3 text-left"><span className="task-card-icon" style={{background:'var(--mock-grad-soft)',color:'var(--navy)'}}><ListChecks size={20}/></span><span className="flex-1"><span className="block text-sm font-bold" style={{color:'var(--text)'}}>Franchise HQ</span><span className="block text-xs" style={{color:'var(--text-muted)'}}>Network overview, store scores & alerts (demo)</span></span><ArrowRight size={18} style={{color:'var(--navy)'}}/></button>)}
      <SearchBox onHit={(h) => (h.id === 'chiller-grid' ? onChillerGrid() : onOpen(h.id))} />

      {(bk.never || bk.stale) && (
        <div className="mb-4">
          <AlertBanner
            variant="warning"
            title={bk.never ? 'Back up your records' : 'Backup recommended'}
            icon={CloudUpload}
          >
            <button onClick={onBackup} className="underline font-semibold" style={{ color: 'inherit' }}>Back up now</button> — your data lives on this device only.
          </AlertBanner>
        </div>
      )}

      <TodayAlerts />

      {closedToday ? (
        <div className="mb-4">
          <AlertBanner variant="info" title="Closed today — tasks paused" icon={CalendarOff}>
            No checks are due today and it won't count as missed.{' '}
            <button onClick={() => { reopenDate(today); setClosedTick((t) => t + 1); }} className="underline font-semibold" style={{ color: 'inherit' }}>
              Undo — we're open
            </button>
          </AlertBanner>
        </div>
      ) : (
        <div className="mb-4">
          <button
            onClick={() => { addClosedRange(today, today); setClosedTick((t) => t + 1); }}
            className="text-xs font-semibold flex items-center gap-1"
            style={{ color: 'var(--text-muted)' }}
          >
            <CalendarOff size={14} /> Mark venue closed today
          </button>
        </div>
      )}

      <VerifierScoreCard compact onOpen={onOpen} />

      {!closedToday && (
      <Card size="lg" className={`mb-4 kv-glass-card kv-glow-${c.statusTone}`}>
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center justify-center gap-4 flex-wrap">
            <ComplianceRing pct={c.pct} tone={c.statusTone} size={132}>
              <span className="today-gauge-pct">{c.pct}%</span>
              <span className="today-gauge-label">{c.insideLabel}</span>
            </ComplianceRing>
            <div className="flex flex-col items-center gap-1">
              <FridgeIllustration status={c.statusTone} size={82} />
              {trend && (
                <>
                  <Sparkline
                    points={trend}
                    tone={c.statusTone}
                    width={118}
                    height={34}
                    label={`Temperature checks completed over the last 7 days: ${trend.join('%, ')}%`}
                  />
                  <span className="text-[10px] font-semibold tracking-[0.12em] uppercase" style={{ color: 'var(--text-faint)' }}>
                    Temp checks · 7 days
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`status-badge ${chipCls}`}>{chipText}</span>
            <p className="text-sm font-semibold" style={{ color: TONE[c.statusTone] }}>{c.statusLabel}</p>
          </div>
          <div className="today-progress-track">
            <div className="today-progress-fill" style={{ width: `${c.pct}%` }} />
          </div>
        </div>

        <div className="today-counts">
          <div className="today-count">
            <span className="today-count-num" style={{ color: '#22c55e' }}>{c.completed}</span>
            <span className="today-count-lbl">Completed</span>
          </div>
          <div className="today-count">
            <span className="today-count-num" style={{ color: 'var(--text-muted)' }}>{c.missing}</span>
            <span className="today-count-lbl">Missing</span>
          </div>
          <div className="today-count">
            <span className="today-count-num" style={{ color: '#ef4444' }}>{c.overdue}</span>
            <span className="today-count-lbl">Overdue</span>
          </div>
        </div>
      </Card>
      )}

      {closedToday ? null : c.total > 0 ? (
        <div className="space-y-2">
          <Button block size="lg" icon={Play} onClick={onGuided}>
            {guidedDue > 0
              ? `Start guided checks — ${guidedDue} due`
              : 'Guided checks — all done today'}
          </Button>
          <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
            {guided
              ? `${GUIDED_PERIOD_LABELS[guided.period]}: everything due, one by one — tap and the next one comes up.${guided.nextDueLabel ? ` Next: ${guided.nextDueLabel.toLowerCase()}.` : ''}`
              : 'Fridge by fridge: tap the temperature, it saves and the next one comes up.'}
          </p>
          <Button block size="lg" variant="secondary" icon={ListChecks} onClick={onChecks}>Start today's checks</Button>
          <Button block size="lg" variant="secondary" icon={Thermometer} onClick={onChillerGrid}>Chiller grid — all fridges</Button>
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

      {!closedToday && c.total > 0 && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-3">
            <p className="ksection-title">Due now</p>
            <button onClick={onChecks} className="text-xs font-semibold flex items-center gap-1" style={{ color: 'var(--navy)' }}>
              View all <ArrowRight size={14} />
            </button>
          </div>
          <div className="space-y-2">
            {tasks.filter((t) => t.status !== 'completed').slice(0, 3).map((t) => {
              const Icon = t.icon;
              return (
                <button key={t.id} onClick={() => onOpen(t.tab)} className="task-card">
                  <span className="task-card-icon" style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b' }}>
                    <Icon size={20} />
                  </span>
                  <span className="task-card-body">
                    <span className="task-card-title">{t.label}</span>
                    <span className="task-card-sub">{t.location}</span>
                  </span>
                  <span className="task-card-due">{t.due}</span>
                </button>
              );
            })}
            {tasks.filter((t) => t.status !== 'completed').length === 0 && (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Everything's done for today.</p>
            )}
          </div>
        </div>
      )}

      <div className="mt-6">
        <DemoModeCard onGuided={onGuided} />
      </div>
    </div>
  );
}
