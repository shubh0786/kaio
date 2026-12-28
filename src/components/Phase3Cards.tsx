import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ScrollText, ShieldCheck, CalendarOff, Plus, Trash2, Lock, ArrowRight } from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import {
  AUDIT_MODULES,
  auditModuleLabel,
  filterAuditTrail,
  auditTrailStatus,
  listAuditTrail,
  verifyAuditTrail,
} from '../lib/auditTrail';
import { gatherVerifierScore } from '../lib/verifierScore';
import {
  addClosedRange,
  isClosedDay,
  loadClosedRanges,
  saveClosedRanges,
  type ClosedRange,
} from '../lib/closedDays';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import type { Tab } from '../lib/nav';
import { BetaOdometer } from './BetaTransitions';

const todayStr = () => format(new Date(), 'yyyy-MM-dd');

/** Read-only audit trail viewer for the Verify screen. */
export function AuditTrailCard() {
  const [module, setModule] = useState('all');
  const [query, setQuery] = useState('');
  const [signedOnly, setSignedOnly] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const entries = useMemo(() => listAuditTrail(), []);
  const chain = useMemo(() => verifyAuditTrail(), []);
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
  const visible = showAll ? filtered : filtered.slice(0, 20);

  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      <div className="flex items-center gap-2 mb-1 min-w-0">
        <ScrollText size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />
        <SectionTitle className="min-w-0 break-words">Audit trail</SectionTitle>
      </div>
      <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
        Every edit, diary and cleaning completion, and corrective action — who made it and when. Read-only — entries can't be changed or deleted here.
      </p>

      {chain.status === 'broken' ? (
        <p className="text-sm mb-3 break-words" role="alert" style={{ color: 'var(--kaio-red)' }}>
          Audit chain verification failed — {chain.issues[0] ?? 'entries do not verify.'}{' '}
          This can mean entries were changed outside Kaio. Download a backup and keep it
          for your verifier; do not rely on this trail until it is checked.
        </p>
      ) : chain.status === 'legacy-only' ? (
        <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
          These {chain.legacyEntries} entries predate hash chaining and are not
          tamper-evident. New entries are chained and will anchor them.
        </p>
      ) : chain.chainedEntries > 0 ? (
        <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
          Hash chain verified — {chain.chainedEntries} chained{' '}
          {chain.chainedEntries === 1 ? 'entry' : 'entries'}
          {chain.legacyEntries > 0 && ` plus ${chain.legacyEntries} anchored legacy entries`}
          {chain.evictedCount > 0 &&
            `; ${chain.evictedCount} oldest ${chain.evictedCount === 1 ? 'entry' : 'entries'} evicted by the cap, checkpoint kept`}
          . Head #{chain.headSeq}
          {chain.headHash && (
            <>
              {' '}· <span className="break-all">{chain.headHash.slice(0, 16)}…</span>
            </>
          )}{' '}
          (full head hash is printed in the Verification Pack PDF).
        </p>
      ) : null}
      {auditTrailStatus().nearLimit && (
        <p className="text-sm mb-3 break-words" role="alert" style={{ color: 'var(--text)' }}>
          Audit trail is nearly full ({auditTrailStatus().count} entries). Download a backup soon — oldest entries will be removed when it fills.
        </p>
      )}
      {entries.length === 0 ? (
        <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>
          No audit entries yet. Temperature edits, corrective actions, and diary and cleaning changes will appear here.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-3 mb-3 min-w-0">
            <div className="min-w-0">
              <label className="kfield-label break-words" htmlFor="audit-module">Type</label>
              <select id="audit-module" className="kinput min-w-0 max-w-full" value={module} onChange={(e) => setModule(e.target.value)}>
                <option value="all">All types</option>
                {modules.map((m) => (
                  <option key={m} value={m}>{auditModuleLabel(m)}</option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="kfield-label break-words" htmlFor="audit-search">Search</label>
              <input
                id="audit-search"
                className="kinput min-w-0 max-w-full"
                placeholder="Unit, person, detail…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm mb-3 min-h-[44px] min-w-0 break-words" style={{ color: 'var(--text-muted)' }}>
            <input type="checkbox" className="w-5 h-5 shrink-0" checked={signedOnly} onChange={(e) => setSignedOnly(e.target.checked)} />
            PIN-signed only
          </label>

          {visible.length === 0 ? (
            <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>No entries match that filter.</p>
          ) : (
            <div className="space-y-3 min-w-0">
              {visible.map((e) => (
                <div key={e.id} className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                  <div className="flex-1 min-w-[10rem]">
                    <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>{e.detail}</p>
                    <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
                      {auditModuleLabel(e.module)} · {e.action} · {e.who}
                      {e.signed ? ' · PIN-signed' : ' · unsigned'}
                      {e.seq ? ` · #${e.seq}` : ' · legacy'}
                    </p>
                  </div>
                  <span className="text-xs whitespace-nowrap shrink-0 text-right" style={{ color: 'var(--text-faint)' }}>
                    {format(parseISO(e.at), 'd MMM, h:mm a')}
                  </span>
                </div>
              ))}
            </div>
          )}

          {filtered.length > visible.length && (
            <Button size="md" variant="secondary" className="mt-3 max-w-full whitespace-normal break-words" onClick={() => setShowAll(true)}>
              Show all {filtered.length} entries
            </Button>
          )}
        </>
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
  const fixes = compact ? result.fixes.slice(0, 3) : result.fixes;

  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      <div className="flex items-center gap-2 mb-1 min-w-0">
        <ShieldCheck size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />
        <SectionTitle className="min-w-0 break-words">Verifier readiness</SectionTitle>
      </div>
      <div className="flex items-center gap-4 mb-2 min-w-0">
        {/* Beta: digits roll (aria-label on primitive); live: plain number, same class/style. */}
        <BetaOdometer value={result.score} className="text-4xl font-bold shrink-0" style={{ color }} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>{result.label}</p>
          <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            Based on the last 30 days ({result.input.openDays} open days — closed days don't count against you).
          </p>
        </div>
      </div>
      <div className="today-progress-track mb-3 max-w-full">
        <div className="today-progress-fill" style={{ width: `${result.score}%`, background: color }} />
      </div>

      {!compact && (
        <div className="space-y-1 mb-3 min-w-0">
          {result.components.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 text-sm min-w-0">
              <span className="min-w-0 break-words leading-snug" style={{ color: 'var(--text-muted)' }}>{c.label}</span>
              <span className="shrink-0 whitespace-nowrap" style={{ color: c.earned >= c.max ? '#22c55e' : 'var(--text)' }}>
                {c.earned}/{c.max}
              </span>
            </div>
          ))}
        </div>
      )}

      {fixes.length === 0 ? (
        <p className="text-sm break-words" style={{ color: '#22c55e' }}>Nothing to fix — you're verifier ready.</p>
      ) : (
        <>
          <p className="text-sm font-semibold mb-2 break-words" style={{ color: 'var(--text)' }}>Fix these before verification:</p>
          <div className="space-y-2 min-w-0">
            {fixes.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={!onOpen || !f.tab}
                onClick={() => f.tab && onOpen?.(f.tab)}
                className="w-full min-w-0 min-h-[44px] py-2 flex items-start justify-between gap-3 text-left"
              >
                <span className="text-sm flex-1 min-w-0 break-words leading-snug" style={{ color: 'var(--text-muted)' }}>{f.message}</span>
                <span className="flex items-center gap-1 text-xs whitespace-nowrap shrink-0 pt-0.5" style={{ color: 'var(--navy)' }}>
                  +{f.points} pts {onOpen && f.tab ? <ArrowRight size={12} className="shrink-0" /> : null}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <p className="text-xs mt-3 break-words" style={{ color: 'var(--text-faint)' }}>
        Advisory only — an estimate from records on this device, not an MPI ruling.
      </p>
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
  // M13: declaring past days closed is retrospective evidence — a reason
  // is required (also enforced in addClosedRange) and the declaration is
  // audited with its declared-at date.
  const pastRange = Boolean(from && to && (from <= to ? from : to) < today);
  const reasonMissing = pastRange && !note.trim();

  const add = () => {
    if (!from || !to || reasonMissing) return;
    setRanges(addClosedRange(from, to, note));
    setNote('');
  };

  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      <div className="flex items-center gap-2 mb-1 min-w-0">
        <CalendarOff size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />
        <SectionTitle className="min-w-0 break-words">Closed days</SectionTitle>
      </div>
      <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
        Mark holidays and shutdowns. Closed days are paused — they don't count as missed checks,
        missing record days, or against your verifier score.
        {closedToday ? ' You are marked closed today.' : ''}
      </p>

      {ranges.length === 0 ? (
        <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>No closed days recorded.</p>
      ) : (
        <div className="space-y-2 mb-3 min-w-0">
          {ranges.map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-3 min-w-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>
                  {r.from === r.to
                    ? format(parseISO(r.from), 'd MMM yyyy')
                    : `${format(parseISO(r.from), 'd MMM')} – ${format(parseISO(r.to), 'd MMM yyyy')}`}
                </p>
                {r.note && <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>{r.note}</p>}
                <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-faint)' }}>
                  {r.declaredAt
                    ? `Declared ${format(parseISO(r.declaredAt), 'd MMM yyyy')}`
                    : 'Declared date not recorded'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Remove closed period"
                onClick={() => {
                  // M13: audit unconditionally — PIN-signed when a session
                  // is live, unsigned otherwise. No recorder prop here.
                  const signOff = pinSessionSignOff() ?? unsignedSignOff('Recorder');
                  deleteListItemWithUndo({
                    label: `Closed period ${r.from}${r.to !== r.from ? ` – ${r.to}` : ''}`,
                    id: r.id,
                    getItems: loadClosedRanges,
                    persist: (next) => { saveClosedRanges(next); setRanges(next); },
                    onDelete: (removed) => {
                      appendAudit(signOff, 'closed-days', removed.id, 'delete',
                        `Closed period deleted: ${removed.from} – ${removed.to}${removed.note ? ` (${removed.note})` : ''}`);
                    },
                    onUndo: (removed) => {
                      appendAudit(signOff, 'closed-days', removed.id, 'create',
                        `Closed period restored (undo delete): ${removed.from} – ${removed.to}${removed.note ? ` (${removed.note})` : ''}`);
                    },
                  });
                }}
                className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center -mr-3 -my-2"
                style={{ color: 'var(--text-faint)' }}
              >
                <Trash2 size={16} className="shrink-0" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 min-[430px]:grid-cols-2 gap-3 mb-3 min-w-0">
        <div className="min-w-0">
          <label className="kfield-label break-words" htmlFor="closed-from">From</label>
          <input id="closed-from" type="date" className="kinput min-w-0 max-w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="min-w-0">
          <label className="kfield-label break-words" htmlFor="closed-to">To</label>
          <input id="closed-to" type="date" className="kinput min-w-0 max-w-full" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="mb-3 min-w-0">
        <label className="kfield-label break-words" htmlFor="closed-note">
          {pastRange ? 'Reason (required for past dates)' : 'Reason (optional)'}
        </label>
        <input id="closed-note" className="kinput min-w-0 max-w-full" placeholder="e.g. Christmas shutdown" value={note} onChange={(e) => setNote(e.target.value)} />
        {pastRange && (
          <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
            These dates are in the past. The reason and today's declaration date are recorded
            in the audit trail and shown to verifiers.
          </p>
        )}
      </div>
      <Button size="md" icon={Plus} disabled={!from || !to || reasonMissing} onClick={add} className="max-w-full whitespace-normal break-words [&>svg]:shrink-0">Mark closed</Button>
      <p className="text-xs mt-3 flex flex-wrap items-center gap-1 break-words" style={{ color: 'var(--text-faint)' }}>
        <Lock size={12} className="shrink-0" /> Stored on this device only, like all Kaio data.
      </p>
    </Card>
  );
}
