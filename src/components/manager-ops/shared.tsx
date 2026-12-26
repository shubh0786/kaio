import { useId, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDaysKey, formatDayLabel, todayKey, weekStartKey } from '../../lib/managerOps';

export function PanelCard({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="kcard kcard-pad min-w-0">
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 mb-3 min-w-0">
          {title && <h3 className="text-sm font-semibold break-words min-w-0" style={{ color: 'var(--text)' }}>{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm py-3 text-center break-words" style={{ color: 'var(--text-muted)' }}>{children}</p>
  );
}

export function FormError({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm font-medium rounded-xl px-3 py-2.5"
      style={{ background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' }}>
      {error}
    </p>
  );
}

/** Staff name free-text input with suggestions from the staff list. */
export function StaffNameInput({
  label, value, onChange, staffNames, placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  staffNames: string[];
  placeholder?: string;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="kfield-label">{label}</label>
      <input
        id={id}
        className="kinput"
        value={value}
        placeholder={placeholder ?? 'Staff name'}
        list={staffNames.length ? `${id}-staff` : undefined}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      {staffNames.length > 0 && (
        <datalist id={`${id}-staff`}>
          {staffNames.map((name) => <option key={name} value={name} />)}
        </datalist>
      )}
    </div>
  );
}

/** Prev / this-week / next navigation for week-based panels. */
export function WeekNav({ weekStart, onChange }: { weekStart: string; onChange: (ws: string) => void }) {
  const thisWeek = weekStartKey(todayKey());
  return (
    <div className="flex items-center gap-2 min-w-0">
      <button type="button" className="kicon-btn shrink-0" aria-label="Previous week"
        onClick={() => onChange(addDaysKey(weekStart, -7))}>
        <ChevronLeft size={20} />
      </button>
      <div className="flex-1 min-w-0 text-center">
        <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
          {formatDayLabel(weekStart)} – {formatDayLabel(addDaysKey(weekStart, 6))}
        </p>
        {weekStart !== thisWeek && (
          <button type="button" className="text-xs font-semibold underline min-h-11 px-2"
            style={{ color: 'var(--kaio-primary-text)' }} onClick={() => onChange(thisWeek)}>
            Back to this week
          </button>
        )}
      </div>
      <button type="button" className="kicon-btn shrink-0" aria-label="Next week"
        onClick={() => onChange(addDaysKey(weekStart, 7))}>
        <ChevronRight size={20} />
      </button>
    </div>
  );
}

/** Prev / today / next navigation for day-based panels. */
export function DayNav({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const today = todayKey();
  return (
    <div className="flex items-center gap-2 min-w-0">
      <button type="button" className="kicon-btn shrink-0" aria-label="Previous day"
        onClick={() => onChange(addDaysKey(date, -1))}>
        <ChevronLeft size={20} />
      </button>
      <div className="flex-1 min-w-0 text-center">
        <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
          {formatDayLabel(date)}{date === today ? ' · Today' : ''}
        </p>
        {date !== today && (
          <button type="button" className="text-xs font-semibold underline min-h-11 px-2"
            style={{ color: 'var(--kaio-primary-text)' }} onClick={() => onChange(today)}>
            Back to today
          </button>
        )}
      </div>
      <button type="button" className="kicon-btn shrink-0" aria-label="Next day"
        onClick={() => onChange(addDaysKey(date, 1))}>
        <ChevronRight size={20} />
      </button>
    </div>
  );
}
