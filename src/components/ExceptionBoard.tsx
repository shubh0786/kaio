import { useMemo, type CSSProperties } from 'react';
import { format } from 'date-fns';
import { buildTodayTasks } from '../lib/todayTasks';
import {
  AlertTriangle, ArrowRight, CalendarClock, Check, ShieldAlert, Thermometer,
  Wrench, type LucideIcon,
} from 'lucide-react';
import {
  buildExceptions, severityCounts, sortExceptions,
  EXCEPTION_KIND_LABELS, EXCEPTION_SEVERITY_LABELS,
  type ExceptionItem, type ExceptionKind, type ExceptionSeverity,
} from '../lib/exceptions';

/**
 * Exception-first manager board: a single "Needs attention" card listing
 * everything wrong right now, most severe first, each with a one-tap
 * action that jumps straight to the module that fixes it.
 *
 * Self-contained: by default it reads this device's data via
 * buildExceptions() and navigates with location.hash (the app's hash
 * routing, see lib/route). Pass `items` to render a supplied list, or
 * `onAction` to handle taps yourself (e.g. via the shell's onOpen).
 *
 * Styling matches TodayHome: `card` surface, teal/navy tokens, rounded
 * icon tiles and small bold severity pills (red/amber/teal).
 */

const KIND_ICONS: Record<ExceptionKind, LucideIcon> = {
  overdue: CalendarClock,
  out_of_range: Thermometer,
  corrective: Wrench,
  expiring: ShieldAlert,
};

const KIND_TILES: Record<ExceptionKind, { bg: string; fg: string }> = {
  overdue: { bg: 'rgba(245,158,11,0.18)', fg: '#d97706' },
  out_of_range: { bg: 'rgba(239,68,68,0.16)', fg: '#dc2626' },
  corrective: { bg: 'rgba(168,85,247,0.18)', fg: '#9333ea' },
  expiring: { bg: 'rgba(59,130,246,0.18)', fg: '#2563eb' },
};

const SEVERITY_PILLS: Record<ExceptionSeverity, CSSProperties> = {
  3: { background: 'rgba(239,68,68,0.16)', color: '#dc2626' },
  2: { background: 'rgba(245,158,11,0.20)', color: '#b45309' },
  1: { background: 'rgba(20,184,166,0.18)', color: '#0d9488' },
};

function navigateToException(item: ExceptionItem): void {
  window.location.hash = item.route;
}

export interface ExceptionBoardProps {
  /** Supplied items; defaults to buildExceptions(now) from stored data. */
  items?: ExceptionItem[];
  /** Clock for the default data read (tests / previews). */
  now?: Date;
  /** Cap rows shown; the remainder is summarised as "+N more". */
  maxItems?: number;
  /** Tap handler; defaults to navigating via location.hash = item.route. */
  onAction?: (item: ExceptionItem) => void;
  className?: string;
}

export default function ExceptionBoard({
  items: supplied,
  now,
  maxItems,
  onAction,
  className = '',
}: ExceptionBoardProps) {
  const items = useMemo(() => {
    if (supplied) return sortExceptions(supplied);
    const effectiveNow = now ?? new Date();
    // Reuse the shell's real Today tasks rather than the storage derivation.
    return buildExceptions(
      effectiveNow,
      buildTodayTasks(format(effectiveNow, 'yyyy-MM-dd')),
    );
  }, [supplied, now]);
  const counts = severityCounts(items);
  const shown = maxItems != null && maxItems >= 0 ? items.slice(0, maxItems) : items;
  const hidden = items.length - shown.length;

  const act = onAction ?? navigateToException;

  return (
    <section aria-label="Needs attention" className={`card p-4 mb-4 ${className}`}>
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: 'var(--text)' }}>
          <AlertTriangle size={18} style={{ color: items.length ? '#dc2626' : 'var(--navy)' }} />
          Needs attention
          {items.length > 0 && (
            <span
              className="text-[11px] font-bold px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(239,68,68,0.16)', color: '#dc2626' }}
            >
              {items.length}
            </span>
          )}
        </h2>
        {items.length > 0 && (
          <span className="flex items-center gap-1.5 shrink-0" aria-label="Severity summary">
            {([
              [3, counts.critical],
              [2, counts.urgent],
              [1, counts.watch],
            ] as [ExceptionSeverity, number][])
              .filter(([, n]) => n > 0)
              .map(([sev, n]) => (
                <span
                  key={sev}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                  style={SEVERITY_PILLS[sev]}
                >
                  {n} {EXCEPTION_SEVERITY_LABELS[sev].toLowerCase()}
                </span>
              ))}
          </span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm py-2" style={{ color: 'var(--text-muted)' }}>
          <span
            className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'rgba(20,184,166,0.18)', color: '#0d9488' }}
          >
            <Check size={18} />
          </span>
          <span>
            <span className="block font-bold" style={{ color: 'var(--text)' }}>All clear</span>
            <span className="block text-xs">
              Nothing overdue, out of range, awaiting follow-up or expiring soon.
            </span>
          </span>
        </p>
      ) : (
        <>
          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {shown.map((item) => {
              const Icon = KIND_ICONS[item.kind];
              const tile = KIND_TILES[item.kind];
              return (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  <span
                    className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                    style={{ background: tile.bg, color: tile.fg }}
                    aria-hidden="true"
                  >
                    <Icon size={21} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="block text-sm font-bold truncate"
                        style={{ color: 'var(--text)' }}
                      >
                        {item.title}
                      </span>
                      <span
                        className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                        style={SEVERITY_PILLS[item.severity]}
                      >
                        {EXCEPTION_SEVERITY_LABELS[item.severity]}
                      </span>
                    </span>
                    <span
                      className="block text-xs truncate"
                      style={{ color: 'var(--text-muted)' }}
                      title={item.detail}
                    >
                      {item.detail}
                    </span>
                    <span className="block text-[11px] font-semibold" style={{ color: 'var(--text-faint)' }}>
                      {EXCEPTION_KIND_LABELS[item.kind]} · {item.dueLabel}
                      {item.owner ? ` · ${item.owner}` : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => act(item)}
                    aria-label={`${item.actionLabel}: ${item.title}`}
                    className="flex items-center gap-1 text-[13px] font-bold px-3 py-2 rounded-xl shrink-0"
                    style={{ background: 'var(--mock-grad-soft, rgba(20,184,166,0.16))', color: 'var(--navy)' }}
                  >
                    {item.actionLabel}
                    <ArrowRight size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
          {hidden > 0 && (
            <p className="text-xs font-semibold pt-2" style={{ color: 'var(--text-muted)' }}>
              +{hidden} more need{hidden === 1 ? 's' : ''} attention
            </p>
          )}
        </>
      )}
    </section>
  );
}
