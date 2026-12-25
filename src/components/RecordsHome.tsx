import { useMemo, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { MODULES, RECORDS_GROUPS, type Tab } from '../lib/nav';
import { getRecordStatus } from '../lib/recordsStatus';
import StatusBadge from './StatusBadge';
import { format, parseISO, isValid } from 'date-fns';
import SearchBox from './SearchBox';

function lastEntry(d?: string): string | null {
  if (!d) return null;
  const dt = parseISO(d);
  if (!isValid(dt)) return null;
  return format(dt, 'd MMM');
}

export default function RecordsHome({ onOpen, onChillerGrid }: { onOpen: (tab: Tab) => void; onChillerGrid: () => void }) {
  // Daily open by default; the rest are one tap away with their counts showing.
  const [open, setOpen] = useState<Record<string, boolean>>({ Daily: true });

  const groups = useMemo(
    () =>
      RECORDS_GROUPS.map((group) => {
        const rows = group.ids.map((id) => ({
          id,
          meta: MODULES.find((m) => m.id === id)!,
          st: getRecordStatus(id),
        }));
        return {
          ...group,
          rows,
          count: rows.reduce((n, r) => n + r.st.count, 0),
          due: rows.filter((r) => r.st.status === 'due' || r.st.status === 'overdue').length,
        };
      }),
    [],
  );
  const total = groups.reduce((n, g) => n + g.count, 0);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-4" style={{ color: 'var(--text)' }}>Records</h1>

      <SearchBox onHit={(h) => (h.id === 'chiller-grid' ? onChillerGrid() : onOpen(h.id))} />

      {total === 0 && (
        <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
          No records yet — start with today&rsquo;s diary and temperature checks.
        </p>
      )}

      <div className="space-y-3">
        {groups.map((group, gi) => {
          const expanded = !!open[group.title];
          return (
            <section
              key={group.title}
              className="motion-reveal rounded-[18px] overflow-hidden"
              style={
                {
                  '--i': gi,
                  background: 'linear-gradient(160deg, var(--bg-card), var(--bg-alt))',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-card)',
                } as CSSProperties
              }
            >
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen((o) => ({ ...o, [group.title]: !expanded }))}
                className="motion-tap w-full flex items-center gap-3 px-4 py-3.5 text-left min-h-[52px]"
              >
                <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  {group.title}
                </span>
                {group.due > 0 && <StatusBadge status="due" label={`${group.due} due`} />}
                <span
                  className="text-xs font-bold tabular-nums rounded-full px-2 py-0.5"
                  style={{ background: 'rgba(20,184,166,0.14)', color: 'var(--navy)' }}
                  aria-label={`${group.count} records`}
                >
                  {group.count}
                </span>
                <ChevronDown
                  size={18}
                  aria-hidden="true"
                  className="transition-transform duration-200 motion-reduce:transition-none"
                  style={{ color: 'var(--text-faint)', transform: expanded ? 'rotate(180deg)' : undefined }}
                />
              </button>

              {expanded && (
                <div className="motion-stagger">
                  {group.rows.map(({ id, meta, st }) => {
                    const Icon = meta.icon;
                    const last = lastEntry(st.lastUpdated);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onOpen(id)}
                        className="motion-tap w-full flex items-center gap-3 px-4 py-2.5 text-left min-h-[52px]"
                        style={{ borderTop: '1px solid var(--border)' }}
                      >
                        <span className="record-card-icon" style={{ width: 34, height: 34, borderRadius: 10 }}>
                          <Icon size={17} strokeWidth={2} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                            {meta.label}
                          </span>
                          <span className="block text-xs tabular-nums" style={{ color: 'var(--text-faint)' }}>
                            {st.count} {st.count === 1 ? 'record' : 'records'}
                            {last ? ` · last ${last}` : ''}
                          </span>
                        </span>
                        {(st.status === 'due' || st.status === 'overdue') && <StatusBadge status={st.status} />}
                        <ChevronRight size={17} aria-hidden="true" style={{ color: 'var(--text-faint)' }} />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
