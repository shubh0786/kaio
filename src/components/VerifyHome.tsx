import { useState } from 'react';
import { format, subDays, parseISO } from 'date-fns';
import { ShieldCheck, FileCheck2, AlertTriangle, Wrench, CalendarDays } from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import EmptyState from './EmptyState';
import { gatherPack, exportVerificationPdf, type VerificationPack } from '../lib/verificationPack';
import { CertificatesCard } from './Phase2Alerts';
import { AuditTrailCard, VerifierScoreCard } from './Phase3Cards';
import { VerifierShareCard } from './VerifierShare';
import WeeklyDigestCard from './WeeklyDigestCard';
import type { Tab } from '../lib/nav';
import { Reveal, AnimatedNumber } from './motion';
import ItemIcon, { FL, FlPill, useNewDesign } from './ItemIcon';

function SummaryStat({ value, label, color }: { value: number; label: string; color: string }) {
  const isNew = useNewDesign();
  return (
    <div className={`${isNew ? 'fl-card' : 'verify-stat'} min-w-0`} style={isNew ? { background: FL.paper, border: `1px solid ${FL.border}`, borderRadius: 16, padding: '12px 8px', textAlign: 'center' } : undefined}>
      <span className={`${isNew ? 'fl-num block text-[36px] leading-none font-bold' : 'verify-stat-num'} max-w-full break-words text-center`} style={{ color: isNew && color === 'var(--text)' ? FL.ink : color }}><AnimatedNumber value={value} /></span>
      <span className={`${isNew ? 'fl-label mt-1.5 block' : 'verify-stat-lbl'} max-w-full break-words leading-tight`} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : undefined}>{label}</span>
    </div>
  );
}

export default function VerifyHome({ onOpen }: { onOpen?: (tab: Tab) => void }) {
  const [from, setFrom] = useState(format(subDays(new Date(), 28), 'yyyy-MM-dd'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [pack, setPack] = useState<VerificationPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const isNew = useNewDesign();

  const build = () => setPack(gatherPack(from, to, { includeSensitiveDetails: includeSensitive }));
  const generate = async () => {
    const p = pack?.includeSensitiveDetails === includeSensitive ? pack : gatherPack(from, to, { includeSensitiveDetails: includeSensitive });
    setPack(p);
    setBusy(true);
    try {
      await exportVerificationPdf(p);
    } finally {
      setBusy(false);
    }
  };

  const rangeLabel = `${format(parseISO(from), 'd MMM')} – ${format(parseISO(to), 'd MMM yyyy')}`;

  return (
    <div className="w-full min-w-0 max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-8 md:pb-10">
      {isNew && <p className="fl-label mb-1" style={{ color: FL.limeDeep, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Verifier readiness</p>}
      <h1 className={`${isNew ? 'text-[32px] font-bold' : 'text-xl font-semibold'} tracking-tight mb-1 break-words`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>Verification pack</h1>
      <p className="text-sm mb-5 break-words" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>Audit-ready export for an MPI or council verifier visit.</p>

      <Reveal index={0}><VerifierScoreCard onOpen={onOpen} /></Reveal>

      <Reveal index={1}><WeeklyDigestCard /></Reveal>

      <Reveal index={1}><CertificatesCard /></Reveal>

      <Reveal index={2}><AuditTrailCard /></Reveal>

      <Reveal index={3}><VerifierShareCard from={from} to={to} /></Reveal>

      <Reveal index={4}>
      <Card size="lg" className={`${isNew ? 'fl-card' : ''} mb-4 min-w-0 max-w-full`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' } : undefined}>
        <div className="flex items-center gap-2.5 mb-3 min-w-0">
          {isNew ? <ItemIcon icon={CalendarDays} /> : <CalendarDays size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />}
          <p className="text-sm font-semibold min-w-0 break-words" style={{ color: isNew ? FL.ink : 'var(--text)' }}>Date range</p>
          {isNew && <span className="ml-auto"><FlPill tone="neutral">{rangeLabel}</FlPill></span>}
        </div>
        <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-3 min-w-0">
          <div className="min-w-0">
            <label className="kfield-label break-words">From</label>
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPack(null); }} className="kinput min-w-0 max-w-full" />
          </div>
          <div className="min-w-0">
            <label className="kfield-label break-words">To</label>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPack(null); }} className="kinput min-w-0 max-w-full" />
          </div>
        </div>
        <div className="mt-4 rounded-xl p-3" style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}>
          <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input type="checkbox" checked={includeSensitive} onChange={(e) => { setIncludeSensitive(e.target.checked); setPack(null); }} className="mt-1 w-5 h-5 shrink-0" />
            <span className="text-sm leading-snug">
              <strong>Include sensitive details</strong> — off by default. Minimized packs withhold sickness names/symptoms, customer complaint names, supplier contacts and audit detail text. Turn this on only if the verifier needs those fields.
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-2 mt-3 min-w-0">
          <Button variant="secondary" size="md" onClick={build} className="max-w-full whitespace-normal break-words [&>svg]:shrink-0" style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 999, color: FL.limeDeep, minHeight: 48 } : undefined}>Preview summary</Button>
        </div>
      </Card>
      </Reveal>

      {pack ? (
        <>
          <Card size="lg" className={`${isNew ? 'fl-card' : ''} mb-4 min-w-0 max-w-full motion-reveal`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' } : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
              <p className="text-sm font-semibold flex-1 min-w-[10rem] break-words" style={{ color: isNew ? FL.ink : 'var(--text)' }}>Summary · {rangeLabel}</p>
              {isNew ? <FlPill tone="pass">{pack.business}</FlPill> : <span className="status-badge badge-info ml-auto max-w-full shrink-0 whitespace-normal! break-words text-center leading-tight">{pack.business}</span>}
            </div>
            <p className="text-xs mb-3 break-words" role="note" style={{ color: 'var(--text-muted)' }}>{pack.isDemo ? 'SAMPLE demo pack. ' : ''}{pack.personalDataNotice}</p>
            <div className="verify-stats-row min-w-0 motion-stagger motion-stagger--pop">
              <SummaryStat value={pack.totalRecords} label="Total records" color="var(--text)" />
              <SummaryStat value={pack.correctiveActions} label="Corrective" color="var(--kaio-purple)" />
              <SummaryStat value={pack.reviewsOverdue} label="Overdue" color="var(--kaio-red)" />
              <SummaryStat value={pack.missingDays.length} label="Missing days" color="var(--kaio-orange)" />
            </div>
          </Card>

          <Card size="lg" className={`${isNew ? 'fl-card' : ''} mb-4 min-w-0 max-w-full motion-reveal`} style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' } : undefined}>
            <SectionTitle className="mb-3 break-words">Included records</SectionTitle>
            <div className="space-y-2 min-w-0">
              {pack.sections.map((s) => (
                <div key={s.id} className={`${isNew ? 'fl-check-row flex items-center gap-3 px-3 py-2.5' : 'verify-row'} flex-wrap min-w-0`}
                  style={isNew ? { background: s.count > 0 ? FL.paleSoft : FL.surface, border: `1px solid ${s.count > 0 ? FL.lime : FL.border}`, borderRadius: 16 } : undefined}>
                  {isNew ? <ItemIcon icon={FileCheck2} /> : <FileCheck2 size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />}
                  <span className={`${isNew ? 'flex-1 text-[15px] font-medium' : 'verify-row-label'} min-w-[7rem] break-words leading-snug`} style={isNew ? { color: FL.ink } : undefined}>{s.label}</span>
                  {s.detail && <span className={`${isNew ? 'text-[13px]' : 'verify-row-detail'} min-w-0 break-words leading-snug`} style={isNew ? { color: FL.muted } : undefined}>{s.detail}</span>}
                  <span className={`${isNew ? 'fl-num text-[24px] leading-none font-bold' : 'verify-row-count'} shrink-0`} style={isNew ? { color: FL.ink } : undefined}>{s.count}</span>
                </div>
              ))}
            </div>
          </Card>

          {pack.missingDays.length > 0 && (
            <div className="mb-4 min-w-0 break-words">
              <AlertBanner variant="warning" title={`${pack.missingDays.length} day${pack.missingDays.length > 1 ? 's' : ''} with missing expected checks`} icon={AlertTriangle}>
                Missing expected temperature/diary checks on: {pack.missingDays.slice(0, 5).join(', ')}{pack.missingDays.length > 5 ? '…' : ''}
              </AlertBanner>
            </div>
          )}

          {pack.correctiveActions > 0 && (
            <div className="mb-4 min-w-0 break-words">
              <AlertBanner variant="danger" title={`${pack.correctiveActions} corrective action${pack.correctiveActions > 1 ? 's' : ''} recorded`} icon={Wrench}>
                Included in the pack with full details.
              </AlertBanner>
            </div>
          )}

          <Button block size="lg" icon={ShieldCheck} onClick={generate} disabled={busy} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0" style={isNew ? { background: FL.lime, color: FL.onLime, borderRadius: 999, minHeight: 56, fontWeight: 700 } : undefined}>
            {busy ? 'Generating…' : 'Generate Verification Pack'}
          </Button>
        </>
      ) : (
        <>
          <EmptyState
            icon={ShieldCheck}
            title="Pick a date range to preview"
            description="See a summary of all records, missing days, and corrective actions, then generate a single PDF for your verifier."
          />
          <Button block size="lg" icon={ShieldCheck} onClick={generate} disabled={busy} className="mt-4 max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0" style={isNew ? { background: FL.lime, color: FL.onLime, borderRadius: 999, minHeight: 56, fontWeight: 700 } : undefined}>
            {busy ? 'Generating…' : 'Generate Verification Pack'}
          </Button>
        </>
      )}
    </div>
  );
}
