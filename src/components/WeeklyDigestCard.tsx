import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { CalendarRange, Copy, Share2 } from 'lucide-react';
import { formatWeeklyDigestText, gatherWeeklyDigest } from '../lib/weeklyDigest';
import { gatherVerifierScore } from '../lib/verifierScore';
import { formatNzDate } from '../lib/nzDate';
import { toast } from '../lib/toast';

const card = {
  background: 'var(--fl-surface)', border: '1px solid var(--fl-border)',
  borderRadius: 18, boxShadow: 'var(--fl-shadow)', color: 'var(--fl-ink)',
} as const;

function Stat({ value, label, alert = false }: { value: string; label: string; alert?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl px-3 py-3 text-center"
      style={{ background: 'var(--fl-pale-soft)', border: '1px solid var(--fl-border)' }}>
      <span className="block text-[26px] leading-none font-extrabold tracking-tight break-words"
        style={{ color: alert ? 'var(--fl-fail-text)' : 'var(--fl-ink)' }}>{value}</span>
      <span className="block text-[11px] font-bold uppercase tracking-[0.08em] mt-1.5 leading-tight"
        style={{ color: 'var(--fl-muted)' }}>{label}</span>
    </div>
  );
}

/**
 * Weekly owner digest: last 7 days from this device's records.
 * Share/copy only — Kaio never emails it.
 */
export default function WeeklyDigestCard() {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [tick, setTick] = useState(0);
  const digest = useMemo(() => { void tick; return gatherWeeklyDigest(today, gatherVerifierScore(today)); }, [today, tick]);
  const text = useMemo(() => formatWeeklyDigestText(digest), [digest]);

  const share = async () => {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({ title: 'Kaio weekly summary', text });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // Fall through to copy.
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Weekly summary copied — paste it wherever you need it');
    } catch {
      toast.error('Could not copy. Open the preview below and copy the text manually.');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Weekly summary copied');
    } catch {
      toast.error('Could not copy. Open the preview below and copy the text manually.');
    }
  };

  return (
    <section aria-label="Weekly owner summary" className="fl-card p-4 md:p-5 mb-4 space-y-3" style={card}>
      <div className="flex flex-wrap items-center gap-2">
        <CalendarRange size={20} style={{ color: 'var(--fl-lime-deep)' }} />
        <h2 className="text-lg font-extrabold tracking-tight flex-1 min-w-[10rem]">Weekly owner summary</h2>
        <span className="text-xs font-bold px-2.5 py-1 rounded-full"
          style={{ background: 'var(--fl-pale)', color: 'var(--fl-lime-deep)' }}>
          {formatNzDate(digest.from)} – {formatNzDate(digest.to)}
        </span>
      </div>
      <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>
        Last 7 days from this device&rsquo;s records. Share or copy it yourself — Kaio does not email this summary.
      </p>
      <div className="grid grid-cols-2 min-[560px]:grid-cols-4 gap-2.5">
        <Stat value={digest.checksPct === null ? '—' : `${digest.checksPct}%`}
          label={digest.checksPct === null ? 'Checks not set up' : `Checks done (${digest.checksMissed} missed)`}
          alert={digest.checksMissed > 0} />
        <Stat value={String(digest.tempsOutOfRange)} label="Temps out of range" alert={digest.tempsOutOfRange > 0} />
        <Stat value={String(digest.deliveries)} label="Deliveries" />
        <Stat value={`${digest.verifierScore}/100`} label="Verifier readiness" />
        <Stat value={String(digest.correctiveOpen)} label="Corrective follow-ups open" alert={digest.correctiveOpen > 0} />
        <Stat value={String(digest.trainingOverdue)} label="Training overdue" alert={digest.trainingOverdue > 0} />
        <Stat value={String(digest.expiring.length)} label="Certs/docs expiring" alert={digest.expiring.length > 0} />
        <Stat value={String(digest.equipmentOverdue)} label="Equipment service overdue" alert={digest.equipmentOverdue > 0} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={share}
          className="min-h-[48px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-2"
          style={{ background: 'var(--fl-lime)', color: 'var(--fl-on-lime)' }}>
          <Share2 size={16} /> Share summary
        </button>
        <button type="button" onClick={copy}
          className="min-h-[48px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-2"
          style={{ border: '1px solid var(--fl-border)', color: 'var(--fl-lime-deep)', background: 'var(--fl-surface)' }}>
          <Copy size={16} /> Copy text
        </button>
        <button type="button" onClick={() => setTick((t) => t + 1)}
          className="min-h-[48px] px-5 rounded-full text-sm font-semibold"
          style={{ border: '1px solid var(--fl-border)', color: 'var(--fl-muted)', background: 'var(--fl-surface)' }}>
          Refresh
        </button>
      </div>
      <details>
        <summary className="min-h-[44px] flex items-center text-sm font-bold cursor-pointer"
          style={{ color: 'var(--fl-lime-deep)' }}>
          Preview the summary text
        </summary>
        <pre className="whitespace-pre-wrap break-words text-[13px] leading-relaxed rounded-2xl p-3.5 mt-1"
          style={{ background: 'var(--fl-pale-soft)', border: '1px solid var(--fl-border)', color: 'var(--fl-ink)' }}>
          {text}
        </pre>
      </details>
    </section>
  );
}
