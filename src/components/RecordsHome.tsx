import type { CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import { MODULES, RECORDS_GROUPS, type Tab } from '../lib/nav';
import { getRecordStatus } from '../lib/recordsStatus';
import StatusBadge from './StatusBadge';
import EmptyState from './EmptyState';
import { format, parseISO, isValid } from 'date-fns';
import SearchBox from './SearchBox';
import { FL, FlCheckbox, FlPill, useNewDesign } from './ItemIcon';

function relativeDate(d?: string): string | null {
  if (!d) return null;
  const dt = parseISO(d.length <= 10 ? d : d);
  if (!isValid(dt)) return null;
  return format(dt, 'd MMM');
}

export default function RecordsHome({ onOpen, onChillerGrid }: { onOpen: (tab: Tab) => void; onChillerGrid: () => void }) {
  const isNew = useNewDesign();
  return (
    <div className="w-full min-w-0 max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-8 md:pb-10">
      {isNew && <p className="fl-label mb-1" style={{ color: FL.limeDeep, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Food safety</p>}
      <h1 className={`${isNew ? 'text-[32px] font-bold' : 'text-xl font-semibold'} tracking-tight mb-1 break-words`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>Records</h1>
      <p className="text-sm mb-6 break-words" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>Every food safety record, grouped.</p>

      <SearchBox onHit={(h) => (h.id === 'chiller-grid' ? onChillerGrid() : onOpen(h.id))} />

      {RECORDS_GROUPS.map((group, gi) => (
        <section key={group.title} className="mb-7 min-w-0 motion-reveal" style={{ '--i': gi } as CSSProperties}>
          <p className={`${isNew ? 'fl-label' : ''} text-[11px] font-semibold tracking-[0.14em] uppercase mb-3 break-words`} style={{ color: isNew ? FL.muted : 'var(--text-faint)' }}>
            {group.title}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0 motion-stagger">
            {group.ids.map((id) => {
              const meta = MODULES.find((m) => m.id === id)!;
              const Icon = meta.icon;
              const st = getRecordStatus(id);
              const updated = relativeDate(st.lastUpdated);
              return (
                <button key={id} onClick={() => onOpen(id)} className={`${isNew ? 'fl-card' : 'record-card'} w-full min-w-0 flex-wrap motion-tap motion-tap--lg ${isNew ? 'flex items-center gap-3 p-4 text-left' : ''}`}
                  style={isNew ? { background: st.status === 'completed' ? '#f7fee7' : FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' } : undefined}>
                  {isNew && st.status && <FlCheckbox checked={st.status === 'completed'} />}
                  <span className={isNew ? 'fl-icon-tile grid shrink-0 place-items-center' : 'record-card-icon shrink-0'}
                    style={isNew ? { width: 44, height: 44, borderRadius: 14, background: FL.pale, color: FL.limeDeep, border: `1px solid ${FL.border}` } : undefined}>
                    <Icon size={20} strokeWidth={2} />
                  </span>
                  <span className={`${isNew ? 'flex-1' : 'record-card-body'} min-w-[9.5rem] sm:min-w-0`}>
                    <span className={`${isNew ? 'text-[15px] font-semibold' : 'record-card-title'} block break-words leading-snug`} style={isNew ? { color: FL.ink } : undefined}>{meta.label}</span>
                    <span className={`${isNew ? 'text-[13px]' : 'record-card-desc'} block break-words leading-snug`} style={isNew ? { color: FL.muted } : undefined}>{meta.desc}</span>
                    <span className={`${isNew ? 'text-xs font-medium' : 'record-card-meta'} block break-words leading-snug`} style={isNew ? { color: FL.muted } : undefined}>
                      {updated ? `Updated ${updated}` : 'No records yet'}
                    </span>
                  </span>
                  {st.status && (isNew
                    ? <span className="ml-auto shrink-0"><FlPill tone={st.status === 'completed' || st.status === 'exported' ? 'pass' : st.status === 'overdue' || st.status === 'failed' ? 'fail' : st.status === 'due' || st.status === 'needs_action' ? 'warn' : 'neutral'}>{st.status === 'completed' ? 'Completed' : st.status === 'needs_action' ? 'Needs action' : st.status[0].toUpperCase() + st.status.slice(1)}</FlPill></span>
                    : <StatusBadge status={st.status} className="ml-auto max-w-full shrink-0 whitespace-normal! text-center leading-tight" />)}
                  <ChevronRight size={18} className="shrink-0" style={{ color: isNew ? FL.muted : 'var(--text-faint)' }} />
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
