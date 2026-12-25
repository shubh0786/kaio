import { useId, useState } from 'react';
import { Clock } from 'lucide-react';
import { InputField, SelectField } from './ui/InputField';
import {
  LATE_REASONS,
  composeLateReason,
  formatImmutableTimestamp,
  isLateEntry,
  parseLateReason,
} from '../lib/lateEntry';

/**
 * Required reason for a late / backdated entry.
 *
 * Renders nothing when the entry is on time. When it is late, shows a
 * required preset select plus a free-text detail, and states the immutable
 * entered-at timestamp so staff know it cannot be edited — only explained.
 *
 * `value` is the single stored reason string (see `composeLateReason` in
 * lib/lateEntry); validate it on save with `validateLateEntry(value)` when
 * `lateReasonRequired(recordedFor, enteredAt)` is true, and pass any error
 * back in via `error` (e.g. after a save attempt).
 */
export function LateEntryField({
  recordedFor,
  enteredAt,
  value,
  onChange,
  graceMinutes,
  error,
}: {
  /** When the record was due / the day it belongs to (ISO datetime or yyyy-MM-dd). */
  recordedFor: string;
  /** Immutable moment the entry is being made. Defaults to first render. */
  enteredAt?: string;
  value: string;
  onChange: (reason: string) => void;
  graceMinutes?: number;
  error?: string;
}) {
  // Captured once: the displayed timestamp must not tick or shift on
  // re-renders while the form is open.
  const [mountedAt] = useState(() => new Date().toISOString());
  const enteredAtISO = enteredAt ?? mountedAt;
  const selectId = useId();
  const detailId = useId();

  if (!isLateEntry(recordedFor, enteredAtISO, graceMinutes)) return null;

  const { preset, detail } = parseLateReason(value);
  const isOther = preset === 'other';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="alert-banner alert-warning" role="alert">
        <span className="alert-banner-icon"><Clock size={20} /></span>
        <div>
          <p className="alert-banner-title">Late entry — reason required</p>
          <div className="alert-banner-body">
            Recorded {formatImmutableTimestamp(enteredAtISO)} — cannot be edited
          </div>
        </div>
      </div>

      <SelectField
        id={selectId}
        label="Reason for late entry *"
        required
        aria-required="true"
        value={preset}
        onChange={(e) => onChange(composeLateReason(e.target.value, detail))}
        options={[
          { value: '', label: 'Select a reason…' },
          ...LATE_REASONS.map((r) => ({ value: r.value, label: r.label })),
        ]}
      />

      <InputField
        id={detailId}
        label={isOther ? 'Describe the reason *' : 'Add detail (optional)'}
        required={isOther}
        aria-required={isOther || undefined}
        value={detail}
        onChange={(e) => onChange(composeLateReason(preset, e.target.value))}
        placeholder={isOther ? 'What happened?' : 'Anything a verifier should know'}
        error={error}
      />
    </div>
  );
}
