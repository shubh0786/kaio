import { useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import { searchModules, type SearchHit } from '../lib/search';

/** Forgiving search over modules — "chiller" finds temperature checks. */
export default function SearchBox({ onHit }: { onHit: (hit: SearchHit) => void }) {
  const [query, setQuery] = useState('');
  const hits = searchModules(query);

  return (
    <div className="mb-5 min-w-0">
      <div className="relative min-w-0">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-faint)' }} aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search checks — try “chiller” or “diary”"
          className="kinput w-full min-w-0" style={{ paddingLeft: 42 }}
          aria-label="Search checks and records"
        />
      </div>
      {query.trim() && (
        <div className="space-y-2 mt-3 min-w-0">
          {hits.length === 0 ? (
            <p className="text-sm break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              No matches for “{query}”. Try “fridge”, “cleaning” or “staff”.
            </p>
          ) : (
            hits.map((h) => (
              <button key={h.id} onClick={() => onHit(h)} className="task-card w-full max-w-full min-w-0">
                <span className="task-card-body min-w-0">
                  <span className="task-card-title break-words leading-snug">{h.label}</span>
                  <span className="task-card-sub break-words leading-snug">{h.desc}</span>
                </span>
                <ArrowRight size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
