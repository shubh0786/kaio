import { useState, useCallback, useEffect, useRef } from 'react';
import { format, addDays, subDays, isToday } from 'date-fns';
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from 'lucide-react';
import { load, save } from '../lib/storage';
import { appendAudit, type AuditEntry } from '../lib/auditTrail';
import { unsignedSignOff } from '../lib/pinAuth';
import { staffRestricted } from '../lib/roles';

const STORAGE_KEY = 'cafe-diary-checks';

export interface DiaryEntry {
  openingChecks: boolean[];
  closingChecks: boolean[];
  notes: string;
  weeklyCleaningDone: boolean;
  weeklyMaintenanceDone: boolean;
  pestActivity: boolean;
  pestNotes: string;
  recorder: string;
}

const defaultEntry = (recorder: string): DiaryEntry => ({
  openingChecks: [false, false, false],
  closingChecks: [false, false, false, false, false],
  notes: '',
  weeklyCleaningDone: false,
  weeklyMaintenanceDone: false,
  pestActivity: false,
  pestNotes: '',
  recorder,
});

const OPENING_LABELS = [
  'Staff are fit for work, clean and presentable',
  'Food preparation areas are clean',
  'Hand washing and cleaning materials available',
];

const CLOSING_LABELS = [
  'Food is protected from contamination',
  'Perishable food stored at correct temperature',
  'Food past use-by date thrown away',
  'Cleaning completed',
  'Waste removed and fresh bags in place',
];

const CheckIcon = () => (
  <svg width="14" height="10" viewBox="0 0 14 10" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M1 5L5 9L13 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

interface DailyDiaryProps {
  recorder: string;
}

export default function DailyDiary({ recorder }: DailyDiaryProps) {
  const restricted = staffRestricted(); // staff: today only, no backdated edits
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [weeklyOpen, setWeeklyOpen] = useState(true);

  const dateKey = format(selectedDate, 'yyyy-MM-dd');

  const getEntries = useCallback((): Record<string, DiaryEntry> => {
    return load<Record<string, DiaryEntry>>(STORAGE_KEY, {});
  }, []);

  const getEntry = useCallback(
    (key: string): DiaryEntry => {
      const entries = getEntries();
      const existing = entries[key];
      if (existing) {
        const merged: DiaryEntry = {
          ...defaultEntry(recorder),
          ...existing,
          // Preserve the original recorder: opening/editing an existing
          // day must not re-attribute it to whoever is signed in now.
          recorder: existing.recorder || recorder,
          openingChecks: OPENING_LABELS.map((_, i) => existing.openingChecks?.[i] ?? false),
          closingChecks: CLOSING_LABELS.map((_, i) => existing.closingChecks?.[i] ?? false),
        };
        return merged;
      }
      return defaultEntry(recorder);
    },
    [getEntries, recorder]
  );

  const [entry, setEntry] = useState<DiaryEntry>(() => getEntry(dateKey));

  useEffect(() => {
    setEntry(getEntry(dateKey));
  }, [dateKey, getEntry]);

  /**
   * Save a diary change. Discrete changes (checks/toggles) pass an audit
   * detail and are logged straight away — 'create' for the first entry on
   * a date, 'edit' after that, or the caller's explicit action (e.g.
   * 'complete' when a whole section is done). Free-text notes pass no
   * detail here; they are audited once on blur (see auditNotesBlur) so
   * typing doesn't flood the trail with an entry per keystroke.
   */
  const updateEntry = useCallback(
    (updates: Partial<DiaryEntry>, auditDetail?: string, auditAction?: AuditEntry['action']) => {
      if (staffRestricted() && dateKey !== format(new Date(), 'yyyy-MM-dd')) return;
      const entries = getEntries();
      const existed = Boolean(entries[dateKey]);
      const current = getEntry(dateKey);
      const next = { ...current, ...updates, recorder: current.recorder || recorder };
      entries[dateKey] = next;
      if (!save(STORAGE_KEY, entries)) return; // storage warning shown; no false audit
      setEntry(next);
      if (auditDetail) {
        appendAudit(
          unsignedSignOff(recorder),
          'diary',
          dateKey,
          auditAction ?? (existed ? 'edit' : 'create'),
          auditDetail,
        );
      }
    },
    [dateKey, getEntries, getEntry, recorder]
  );

  // Value + whether the day already had an entry when a notes field was
  // focused, so blur can log one create/edit for the whole typing session.
  const notesFocus = useRef<{ value: string; existed: boolean } | null>(null);
  const pestNotesFocus = useRef<{ value: string; existed: boolean } | null>(null);

  const auditNotesBlur = (
    focus: { value: string; existed: boolean } | null,
    value: string,
    fieldLabel: string,
  ) => {
    if (!focus || focus.value === value) return;
    appendAudit(
      unsignedSignOff(recorder),
      'diary',
      dateKey,
      focus.existed ? 'edit' : 'create',
      value
        ? `Daily diary ${dateKey}: ${fieldLabel} updated (${value.length} characters)`
        : `Daily diary ${dateKey}: ${fieldLabel} cleared`,
    );
  };

  const goToDate = useCallback(
    (d: Date) => {
      if (staffRestricted() && !isToday(d)) return;
      setSelectedDate(d);
      setEntry(getEntry(format(d, 'yyyy-MM-dd')));
    },
    [getEntry]
  );

  const setCheck = (
    phase: 'opening' | 'closing',
    labels: string[],
    checks: boolean[],
    index: number,
    checked: boolean,
  ) => {
    const next = [...checks];
    next[index] = checked;
    const sectionComplete = checked && next.every(Boolean);
    const otherComplete = (phase === 'opening' ? entry.closingChecks : entry.openingChecks).every(Boolean);
    updateEntry(
      phase === 'opening' ? { openingChecks: next } : { closingChecks: next },
      `Daily diary ${dateKey}: ${phase} check ${checked ? 'completed' : 'unchecked'} — "${labels[index]}"` +
        (sectionComplete
          ? otherComplete
            ? ' (all opening and closing checks complete)'
            : ` (all ${phase} checks complete)`
          : ''),
      sectionComplete ? 'complete' : undefined,
    );
  };

  const setOpeningCheck = (index: number, checked: boolean) =>
    setCheck('opening', OPENING_LABELS, entry.openingChecks, index, checked);

  const setClosingCheck = (index: number, checked: boolean) =>
    setCheck('closing', CLOSING_LABELS, entry.closingChecks, index, checked);

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 pb-24 min-h-screen" style={{ background: 'var(--bg-alt)' }}>
      <div className="space-y-4">
        <div className="card p-4">
          <div className="flex items-center justify-between gap-2">
            {!restricted && (<button
              type="button"
              onClick={() => goToDate(subDays(selectedDate, 1))}
              className="btn-outline rounded-xl p-3 min-w-[44px] min-h-[44px] flex items-center justify-center touch-manipulation"
              aria-label="Previous day"
            >
              <ChevronLeft size={24} strokeWidth={2.5} style={{ color: 'var(--navy)' }} />
            </button>)}
            <div className="flex-1 flex flex-col items-center min-w-0">
              <span className="text-lg font-bold" style={{ color: 'var(--text)' }}>
                {format(selectedDate, 'd MMM yyyy')}
              </span>
              <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                {format(selectedDate, 'EEEE')}
              </span>
              {isToday(selectedDate) && (
                <span className="mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold" style={{ background: 'var(--navy)', color: 'var(--btn-primary-text)' }}>
                  Today
                </span>
              )}
              {!isToday(selectedDate) && (
                <button
                  type="button"
                  onClick={() => goToDate(new Date())}
                  className="btn-primary mt-2 px-4 py-2 text-sm min-h-[44px] flex items-center justify-center touch-manipulation"
                >
                  Go to Today
                </button>
              )}
            </div>
            {!restricted && (<button
              type="button"
              onClick={() => goToDate(addDays(selectedDate, 1))}
              className="btn-outline rounded-xl p-3 min-w-[44px] min-h-[44px] flex items-center justify-center touch-manipulation"
              aria-label="Next day"
            >
              <ChevronRight size={24} strokeWidth={2.5} style={{ color: 'var(--navy)' }} />
            </button>)}
          </div>
        </div>

        <div className="card p-4">
          <h2 className="section-header">Opening Checks</h2>
          <div className="space-y-2">
            {OPENING_LABELS.map((label, i) => (
              <button
                type="button"
                key={i}
                role="checkbox"
                aria-checked={entry.openingChecks[i]}
                aria-label={label}
                onClick={() => setOpeningCheck(i, !entry.openingChecks[i])}
                className={`check-row min-h-[44px] w-full text-left ${entry.openingChecks[i] ? 'checked' : ''}`}
              >
                <span className="check-box" aria-hidden="true">
                  {entry.openingChecks[i] && <CheckIcon />}
                </span>
                <span className="check-label">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card p-4">
          <h2 className="section-header">Closing Checks</h2>
          <div className="space-y-2">
            {CLOSING_LABELS.map((label, i) => (
              <button
                type="button"
                key={i}
                role="checkbox"
                aria-checked={entry.closingChecks[i]}
                aria-label={label}
                onClick={() => setClosingCheck(i, !entry.closingChecks[i])}
                className={`check-row min-h-[44px] w-full text-left ${entry.closingChecks[i] ? 'checked' : ''}`}
              >
                <span className="check-box" aria-hidden="true">
                  {entry.closingChecks[i] && <CheckIcon />}
                </span>
                <span className="check-label">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card p-4">
          <h2 className="section-header">Daily Notes</h2>
          <textarea
            value={entry.notes}
            onChange={(e) => updateEntry({ notes: e.target.value })}
            onFocus={() => { notesFocus.current = { value: entry.notes, existed: Boolean(getEntries()[dateKey]) }; }}
            onBlur={() => { auditNotesBlur(notesFocus.current, entry.notes, 'daily notes'); notesFocus.current = null; }}
            className="glass-input w-full rounded-xl px-4 py-3 min-h-[100px] resize-y"
            style={{ color: 'var(--text)' }}
            placeholder="Any problems or changes – what were they and what did you do?"
          />
        </div>

        <div className="card overflow-hidden">
          <button
            type="button"
            onClick={() => setWeeklyOpen((o) => !o)}
            className="w-full flex items-center justify-between p-4 min-h-[44px] text-left touch-manipulation"
          >
            <h2 className="section-header mb-0">Weekly Checks</h2>
            {weeklyOpen ? (
              <ChevronUp size={22} className="shrink-0" style={{ color: 'var(--navy)' }} />
            ) : (
              <ChevronDown size={22} className="shrink-0" style={{ color: 'var(--navy)' }} />
            )}
          </button>
          {weeklyOpen && (
            <div className="px-4 pb-4 pt-2 border-t space-y-4" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between gap-3 min-h-[44px]">
                <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>Cleaning tasks completed</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={entry.weeklyCleaningDone ? 'true' : 'false'}
                  aria-label="Cleaning tasks completed"
                  onClick={() => updateEntry(
                    { weeklyCleaningDone: !entry.weeklyCleaningDone },
                    `Daily diary ${dateKey}: weekly cleaning tasks marked ${entry.weeklyCleaningDone ? 'not completed' : 'completed'}`,
                    entry.weeklyCleaningDone ? undefined : 'complete',
                  )}
                  className={`toggle ${entry.weeklyCleaningDone ? 'on' : ''}`}
                />
              </div>
              <div className="flex items-center justify-between gap-3 min-h-[44px]">
                <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>Maintenance tasks completed</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={entry.weeklyMaintenanceDone ? 'true' : 'false'}
                  aria-label="Maintenance tasks completed"
                  onClick={() => updateEntry(
                    { weeklyMaintenanceDone: !entry.weeklyMaintenanceDone },
                    `Daily diary ${dateKey}: weekly maintenance tasks marked ${entry.weeklyMaintenanceDone ? 'not completed' : 'completed'}`,
                    entry.weeklyMaintenanceDone ? undefined : 'complete',
                  )}
                  className={`toggle ${entry.weeklyMaintenanceDone ? 'on' : ''}`}
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-3 min-h-[44px]">
                  <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>Signs of pest activity</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={entry.pestActivity ? 'true' : 'false'}
                    aria-label="Signs of pest activity"
                    onClick={() => updateEntry(
                      { pestActivity: !entry.pestActivity, pestNotes: entry.pestActivity ? '' : entry.pestNotes },
                      `Daily diary ${dateKey}: signs of pest activity marked ${entry.pestActivity ? 'no' : 'yes'}` +
                        (entry.pestActivity && entry.pestNotes ? ' (pest notes cleared)' : ''),
                    )}
                    className={`toggle ${entry.pestActivity ? 'on' : ''}`}
                  />
                </div>
                {entry.pestActivity && (
                  <textarea
                    value={entry.pestNotes}
                    onChange={(e) => updateEntry({ pestNotes: e.target.value })}
                    onFocus={() => { pestNotesFocus.current = { value: entry.pestNotes, existed: Boolean(getEntries()[dateKey]) }; }}
                    onBlur={() => { auditNotesBlur(pestNotesFocus.current, entry.pestNotes, 'pest notes'); pestNotesFocus.current = null; }}
                    placeholder="Describe pest activity and actions taken..."
                    className="glass-input w-full rounded-xl px-4 py-3 mt-2 min-h-[80px] resize-y"
                    style={{ color: 'var(--text)' }}
                  />
                )}
              </div>
              <p className="text-sm italic pt-2" style={{ color: 'var(--text)' }}>
                The procedures in our Food Control Plan were followed and effectively supervised this week.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
