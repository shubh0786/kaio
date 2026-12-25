import type { CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import { MODULES, RECORDS_GROUPS, type Tab } from '../lib/nav';
import { getRecordStatus } from '../lib/recordsStatus';
import StatusBadge from './StatusBadge';
import EmptyState from './EmptyState';
import { format, parseISO, isValid } from 'date-fns';
import SearchBox from './SearchBox';

function relativeDate(d?: string): string | null {
  if (!d) return null;
  const dt = parseISO(d.length <= 10 ? d : d);
  if (!isValid(dt)) return null;
  return format(dt, 'd MMM');
}

export default function RecordsHome({ onOpen, onChillerGrid }: { onOpen: (tab: Tab) => void; onChillerGrid: () => void }) {
  return (
    <div className="w-full min-w-0 max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-8 md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-1 break-words" style={{ color: 'var(--text)' }}>Records</h1>
      <p className="text-sm mb-6 break-words" style={{ color: 'var(--text-muted)' }}>Every food safety record, grouped.</p>

      <SearchBox onHit={(h) => (h.id === 'chiller-grid' ? onChillerGrid() : onOpen(h.id))} />

      {RECORDS_GROUPS.map((group, gi) => (
        <section key={group.title} className="mb-7 min-w-0 motion-reveal" style={{ '--i': gi } as CSSProperties}>
          <p className="text-[11px] font-semibold tracking-[0.14em] uppercase mb-3 break-words" style={{ color: 'var(--text-faint)' }}>
            {group.title}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0 motion-stagger">
            {group.ids.map((id) => {
              const meta = MODULES.find((m) => m.id === id)!;
              const Icon = meta.icon;
              const st = getRecordStatus(id);
              const updated = relativeDate(st.lastUpdated);
              return (
                <button key={id} onClick={() => onOpen(id)} className="record-card w-full min-w-0 flex-wrap motion-tap motion-tap--lg">
                  <span className="record-card-icon shrink-0">
                    <Icon size={20} strokeWidth={2} />
                  </span>
                  <span className="record-card-body min-w-[9.5rem] sm:min-w-0">
                    <span className="record-card-title block break-words leading-snug">{meta.label}</span>
                    <span className="record-card-desc block break-words leading-snug">{meta.desc}</span>
                    <span className="record-card-meta block break-words leading-snug">
                      {updated ? `Updated ${updated}` : 'No records yet'}
                    </span>
                  </span>
                  {st.status && <StatusBadge status={st.status} className="ml-auto max-w-full shrink-0 whitespace-normal! text-center leading-tight" />}
                  <ChevronRight size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />
                </button>
              );
            })}
          </div>
        </section>
      ))}

      <EmptyState
        title="Records live across these modules"
        description="Tap any card to add or review records. Status badges show what's due or overdue today."
      />
    </div>
  );
}
