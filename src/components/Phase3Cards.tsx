import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ScrollText, Plus, Trash2, Lock, ArrowRight, ChevronDown } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import {
  AUDIT_MODULES,
  auditModuleLabel,
  filterAuditTrail,
  listAuditTrail,
} from '../lib/auditTrail';
import { gatherVerifierScore } from '../lib/verifierScore';
import {
  addClosedRange,
  isClosedDay,
  loadClosedRanges,
  removeClosedRange,
  type ClosedRange,
} from '../lib/closedDays';
import type { Tab } from '../lib/nav';

const todayStr = () => format(new Date(), 'yyyy-MM-dd');

/** Read-only audit trail viewer for the Verify screen. */
export function AuditTrailCard() {
  const [open, setOpen] = useState(false);
  const [module, setModule] = useState('all');
  const [query, setQuery] = useState('');
  const [signedOnly, setSignedOnly] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const entries = useMemo(() => listAuditTrail(), []);
  // Always offer every known type (temps, corrective, diary, cleaning),
  // plus any unknown module already present in stored entries.
  const modules = useMemo(
    () => [...new Set([...AUDIT_MODULES, ...entries.map((e) => e.module)])],
    [entries],
  );
  const filtered = useMemo(
    () => filterAuditTrail(entries, { module, query, signedOnly }),
    [entries, module, query, signedOnly],
  );
  const visible = showAll ? filtered : filtered.slice(0, 5);

  return (
    <Card size="lg" padded={false} className="mb-3 overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="motion-tap w-full flex items-center gap-3 px-5 py-4 text-left min-h-[56px]"
      >
        <ScrollText size={18} style={{ color: 'var(--navy)' }} />
        <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>Audit trail</span>
        <span
          className="text-xs font-bold tabular-nums rounded-full px-2 py-0.5"
          style={{ background: 'rgba(20,184,166,0.14)', color: 'var(--navy)' }}
          aria-label={`${entries.length} entries`}
        >
          {entries.length}
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className="transition-transform duration-200 motion-reduce:transition-none"
          style={{ color: 'var(--text-faint)', transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>
      {open && (
      <div className="px-5 pb-5" style={{ borderTop: '1px solid var(--border)' }}>
      <p className="text-xs mt-3 mb-3" style={{ color: 'var(--text-muted)' }}>
        Read-only — who changed what, and when.
      </p>

      {entries.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No audit entries yet. Temperature edits, corrective actions, and diary and cleaning changes will appear here.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="kfield-label" htmlFor="audit-module">Type</label>
              <select id="audit-module" className="kinput" value={module} onChange={(e) => setModule(e.target.value)}>
                <option value="all">All types</option>
                {modules.map((m) => (
                  <option key={m} value={m}>{auditModuleLabel(m)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="kfield-label" htmlFor="audit-search">Search</label>
              <input
                id="audit-search"
                className="kinput"
                placeholder="Unit, person, detail…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
            <input type="checkbox" checked={signedOnly} onChange={(e) => setSignedOnly(e.target.checked)} />
            PIN-signed only
          </label>

          {visible.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No entries match that filter.</p>
          ) : (
            <div className="space-y-3">
              {visible.map((e) => (
                <div key={e.id} className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{e.detail}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {auditModuleLabel(e.module)} · {e.action} · {e.who}
                      {e.signed ? ' · PIN-signed' : ' · unsigned'}
                    </p>
                  </div>
                  <span className="text-xs whitespace-nowrap" style={{ color: 'var(--text-faint)' }}>
                    {format(parseISO(e.at), 'd MMM, h:mm a')}
                  </span>
                </div>
              ))}
            </div>
          )}

          {filtered.length > 5 && (
            <Button size="md" variant="secondary" className="mt-3" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show latest 5' : `View all ${filtered.length} entries`}
            </Button>
          )}
        </>
      )}
      </div>
      )}
    </Card>
  );
}

/** Verifier readiness score + fix list. Full card on Verify, compact on Today. */
export function VerifierScoreCard({
  onOpen,
  compact = false,
}: {
  onOpen?: (tab: Tab) => void;
  compact?: boolean;
}) {
  const result = useMemo(() => gatherVerifierScore(todayStr()), []);
  const color = result.score >= 90 ? '#22c55e' : result.score >= 75 ? '#84cc16' : result.score >= 50 ? '#f59e0b' : '#ef4444';
  const fixes = result.fixes.slice(0, compact ? 3 : 5);

  return (
    <Card size="lg" className="mb-4">
      <div className="flex items-center gap-4 mb-2">
        <span className="text-4xl font-bold" style={{ color }}>{result.score}</span>
        <div>
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{result.label}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Last 30 days · {result.input.openDays} open days
          </p>
        </div>
      </div>
      <div className="today-progress-track mb-3">
        <div className="today-progress-fill" style={{ width: `${result.score}%`, background: color }} />
      </div>

      {fixes.length === 0 ? (
        <p className="text-sm" style={{ color: '#22c55e' }}>Nothing to fix — you're verifier ready.</p>
      ) : (
        <>
          <p className="text-sm font-semibold mb-2" style={{ color: 'var(--text)' }}>Top fixes</p>
          <div className="space-y-2">
            {fixes.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={!onOpen || !f.tab}
                onClick={() => f.tab && onOpen?.(f.tab)}
                className="w-full flex items-start justify-between gap-3 text-left"
              >
                <span className="text-sm" style={{ color: 'var(--text-muted)' }}>{f.message}</span>
                <span className="flex items-center gap-1 text-[11px] whitespace-nowrap tabular-nums" style={{ color: 'var(--text-faint)' }}>
                  +{f.points} {onOpen && f.tab ? <ArrowRight size={12} /> : null}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {!compact && (
        <details className="mt-3">
          <summary className="text-xs cursor-pointer" style={{ color: 'var(--text-faint)' }}>How this score works</summary>
          <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>
            Advisory only — an estimate from records on this device over the last 30 days
            (closed days don&rsquo;t count against you), not an MPI ruling.
            {result.fixes.length > fixes.length
              ? ` Showing the top ${fixes.length} of ${result.fixes.length} fixes.`
              : ''}
          </p>
        </details>
      )}
    </Card>
  );
}

/** Closed-day manager for Settings. */
export function ClosedDaysCard() {
  const [ranges, setRanges] = useState<ClosedRange[]>(loadClosedRanges);
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [note, setNote] = useState('');
  const today = todayStr();
  const closedToday = isClosedDay(today, ranges);

  const add = () => {
    if (!from || !to) return;
    setRanges(addClosedRange(from, to, note));
    setNote('');
  };

  return (
    <Card size="lg">
      <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
        Holidays and shutdowns don&rsquo;t count as missed checks.
        {closedToday ? ' You are marked closed today.' : ''}
      </p>

      {ranges.length === 0 ? (
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>No closed days recorded.</p>
      ) : (
        <div className="space-y-2 mb-3">
          {ranges.map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  {r.from === r.to
                    ? format(parseISO(r.from), 'd MMM yyyy')
                    : `${format(parseISO(r.from), 'd MMM')} – ${format(parseISO(r.to), 'd MMM yyyy')}`}
                </p>
                {r.note && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.note}</p>}
              </div>
              <button
                type="button"
                aria-label="Remove closed period"
                onClick={() => setRanges(removeClosedRange(r.id))}
                style={{ color: 'var(--text-faint)' }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="kfield-label" htmlFor="closed-from">From</label>
          <input id="closed-from" type="date" className="kinput" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="kfield-label" htmlFor="closed-to">To</label>
          <input id="closed-to" type="date" className="kinput" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="mb-3">
        <label className="kfield-label" htmlFor="closed-note">Reason (optional)</label>
        <input id="closed-note" className="kinput" placeholder="e.g. Christmas shutdown" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button size="md" icon={Plus} disabled={!from || !to} onClick={add}>Mark closed</Button>
      <details className="mt-3">
        <summary className="text-xs cursor-pointer" style={{ color: 'var(--text-faint)' }}>More detail</summary>
        <p className="text-xs mt-1 flex items-center gap-1" style={{ color: 'var(--text-faint)' }}>
          <Lock size={12} /> Closed days are paused — they don&rsquo;t count as missed checks, missing
          record days, or against your verifier score. Stored on this device only, like all Kaio data.
        </p>
      </details>
    </Card>
  );
}
