import { useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import { searchModules, type SearchHit } from '../lib/search';

/** Forgiving search over modules — "chiller" finds temperature checks. */
export default function SearchBox({ onHit }: { onHit: (hit: SearchHit) => void }) {
  const [query, setQuery] = useState('');
  const hits = searchModules(query);

  return (
    <div className="mb-5">
      <div className="flex items-center gap-2">
        <Search size={18} style={{ color: 'var(--text-faint)', flexShrink: 0 }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search checks — try “chiller” or “diary”"
          className="kinput"
          aria-label="Search checks and records"
        />
      </div>
      {query.trim() && (
        <div className="space-y-2 mt-3">
          {hits.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              No matches for “{query}”. Try “fridge”, “cleaning” or “staff”.
            </p>
          ) : (
            hits.map((h) => (
              <button key={h.id} onClick={() => onHit(h)} className="task-card">
                <span className="task-card-body">
                  <span className="task-card-title">{h.label}</span>
                  <span className="task-card-sub">{h.desc}</span>
                </span>
                <ArrowRight size={18} style={{ color: 'var(--text-faint)' }} />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
