import { useState, type ReactNode } from 'react';
import { format, subDays } from 'date-fns';
import { ShieldCheck, FileCheck2, AlertTriangle, Wrench } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import { gatherPack, exportVerificationPdf, type VerificationPack } from '../lib/verificationPack';
import { CertificatesCard } from './Phase2Alerts';
import { AuditTrailCard, VerifierScoreCard } from './Phase3Cards';
import type { Tab } from '../lib/nav';
import { Reveal, AnimatedNumber } from './motion';

function SummaryStat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div className="verify-stat">
      <span className="verify-stat-num" style={{ color }}><AnimatedNumber value={value} /></span>
      <span className="verify-stat-lbl">{label}</span>
    </div>
  );
}

function Section({ title, index, children }: { title: string; index: number; children: ReactNode }) {
  return (
    <Reveal index={index}>
      <section className="mb-6">
        <h2 className="text-base font-semibold tracking-tight mb-3" style={{ color: 'var(--text)' }}>
          {title}
        </h2>
        {children}
      </section>
    </Reveal>
  );
}

export default function VerifyHome({ onOpen, readOnly = false }: { onOpen?: (tab: Tab) => void; readOnly?: boolean }) {
  const [from, setFrom] = useState(format(subDays(new Date(), 28), 'yyyy-MM-dd'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [pack, setPack] = useState<VerificationPack | null>(null);
  const [busy, setBusy] = useState(false);

  // One action: build the summary and generate the PDF from the same pack.
  const generate = async () => {
    const p = gatherPack(from, to);
    setPack(p);
    setBusy(true);
    try {
      await exportVerificationPdf(p);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-1" style={{ color: 'var(--text)' }}>Verify</h1>
      <p className="text-sm mb-5" style={{ color: 'var(--text-muted)' }}>
        {readOnly ? 'Read-only — records as the verifier sees them.' : 'Readiness, evidence and the verifier pack.'}
      </p>

      <Section title="Readiness" index={0}>
        <VerifierScoreCard onOpen={onOpen} />
      </Section>

      <Section title="Evidence" index={1}>
        {!readOnly && <CertificatesCard />}
        <AuditTrailCard />
      </Section>

      <Section title="Export pack" index={2}>
        <Card size="lg" className="mb-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="kfield-label" htmlFor="verify-from">From</label>
              <input
                id="verify-from"
                type="date"
                value={from}
                onChange={(e) => { setFrom(e.target.value); setPack(null); }}
                className="kinput"
              />
            </div>
            <div>
              <label className="kfield-label" htmlFor="verify-to">To</label>
              <input
                id="verify-to"
                type="date"
                value={to}
                onChange={(e) => { setTo(e.target.value); setPack(null); }}
                className="kinput"
              />
            </div>
          </div>
          <Button block size="lg" icon={ShieldCheck} onClick={generate} disabled={busy} className="mt-4">
            {busy ? 'Generating…' : pack ? 'Regenerate verification pack (PDF)' : 'Generate verification pack (PDF)'}
          </Button>
        </Card>

        {pack && (
          <>
            <Card size="lg" className="mb-4 motion-reveal">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Pack summary</p>
                <span className="status-badge badge-info">{pack.business}</span>
              </div>
              <div className="verify-stats-row motion-stagger motion-stagger--pop">
                <SummaryStat value={pack.totalRecords} label="Total records" color="var(--text)" />
                <SummaryStat value={pack.correctiveActions} label="Corrective" color="var(--kaio-purple)" />
                <SummaryStat value={pack.reviewsOverdue} label="Overdue" color="var(--kaio-red)" />
                <SummaryStat value={pack.missingDays.length} label="Missing days" color="var(--kaio-orange)" />
              </div>
              <div className="mt-2">
                {pack.sections.map((s) => (
                  <div key={s.id} className="verify-row">
                    <FileCheck2 size={18} style={{ color: 'var(--text-faint)' }} />
                    <span className="verify-row-label">{s.label}</span>
                    {s.detail && <span className="verify-row-detail">{s.detail}</span>}
                    <span className="verify-row-count">{s.count}</span>
                  </div>
                ))}
              </div>
            </Card>

            {pack.missingDays.length > 0 && (
              <div className="mb-4">
                <AlertBanner variant="warning" title={`${pack.missingDays.length} day${pack.missingDays.length > 1 ? 's' : ''} with no records`} icon={AlertTriangle}>
                  No temperature or diary records on: {pack.missingDays.slice(0, 5).join(', ')}{pack.missingDays.length > 5 ? '…' : ''}
                </AlertBanner>
              </div>
            )}

            {pack.correctiveActions > 0 && (
              <AlertBanner variant="danger" title={`${pack.correctiveActions} corrective action${pack.correctiveActions > 1 ? 's' : ''} recorded`} icon={Wrench}>
                Included in the pack with full details.
              </AlertBanner>
            )}
          </>
        )}
      </Section>
    </div>
  );
}
