import { useMemo, useRef, useState } from 'react';
import { AlertOctagon, History, Save, Sparkles } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import {
  ACTION_OPTIONS,
  WHAT_OPTIONS,
  WHO_OPTIONS,
  correctiveSuggestions,
  previousCorrective,
  saveCorrectiveAction,
  type CorrectiveDraft,
} from '../lib/correctiveActions';
import type { SignOff } from '../lib/pinAuth';
import { appendAudit } from '../lib/auditTrail';

/**
 * Corrective action: detailed form retained (what / action / who / food
 * risk / discarded / follow-up all recorded), but one-tap first
 * (automation move 3):
 *  - a suggested bundle for this failure type (too warm / too cold),
 *  - "same as previous" when an earlier corrective action exists,
 *  - chips instead of native selects for what / action / who.
 * Tap a suggestion, check it, Save — 2 taps instead of 5–7. Nothing is
 * pre-filled or saved until staff confirm.
 */
export default function CorrectiveActionScreen({
  title,
  detail,
  module,
  refId,
  handledBy,
  signOff,
  temperature,
  minTemp,
  maxTemp,
  onDone,
}: {
  title: string;
  detail: string;
  module: string;
  refId: string;
  handledBy: string;
  signOff?: SignOff;
  /** Failure context, when known, so suggestions fit (too warm vs too cold). */
  temperature?: number;
  minTemp?: number;
  maxTemp?: number;
  onDone: () => void;
}) {
  const [what, setWhat] = useState('');
  const [action, setAction] = useState('');
  const [foodAtRisk, setFoodAtRisk] = useState(false);
  const [foodDiscarded, setFoodDiscarded] = useState(false);
  const [who, setWho] = useState(handledBy || WHO_OPTIONS[0]);
  const [followUp, setFollowUp] = useState(true);
  const savedRef = useRef(false);

  const suggestions = useMemo(
    () => correctiveSuggestions(temperature, minTemp, maxTemp),
    [temperature, minTemp, maxTemp],
  );
  const previous = useMemo(() => previousCorrective(refId, module), [refId, module]);

  const canSave = Boolean(what && action && who);
  // The actual handler's name is a chip too, not just the generic roles.
  const whoOptions = who && !WHO_OPTIONS.includes(who) ? [who, ...WHO_OPTIONS] : WHO_OPTIONS;

  const applyDraft = (draft: CorrectiveDraft) => {
    setWhat(draft.whatHappened);
    setAction(draft.actionTaken);
    setFoodAtRisk(draft.foodAtRisk);
    setFoodDiscarded(draft.foodDiscarded);
    setFollowUp(draft.followUpNeeded);
    // `who` is deliberately untouched: the current handler stays on record.
  };

  const isApplied = (draft: CorrectiveDraft) =>
    what === draft.whatHappened &&
    action === draft.actionTaken &&
    foodAtRisk === draft.foodAtRisk &&
    foodDiscarded === draft.foodDiscarded &&
    followUp === draft.followUpNeeded;

  const save = () => {
    if (!canSave || savedRef.current) return;
    savedRef.current = true;
    saveCorrectiveAction({
      module,
      refId,
      date: new Date().toISOString().slice(0, 10),
      whatHappened: what,
      actionTaken: action,
      foodAtRisk,
      foodDiscarded,
      handledBy: who,
      followUpNeeded: followUp,
      signed: signOff?.signed,
      signedAt: signOff?.signedAt,
    });
    if (signOff) {
      appendAudit(signOff, 'corrective', refId, 'create',
        `Corrective action: ${what} → ${action}. Food discarded: ${foodDiscarded ? 'yes' : 'no'}.`);
    }
    onDone();
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-28 md:pb-10">
      <div className="mb-4 g-alert-enter g-alert-pulse">
        <AlertBanner variant="danger" title={title} icon={AlertOctagon}>
          {detail}
        </AlertBanner>
      </div>

      <Card size="lg" className="g-slide-fwd">
        <div className="space-y-4">
          {/* One-tap suggestions + same-as-previous */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-faint)' }}>
              Quick fill — tap one, check it, save
            </p>
            <div className="flex flex-wrap gap-2">
              {previous && (
                <button
                  type="button"
                  className="temp-quick-btn g-chip"
                  aria-pressed={isApplied(previous.draft)}
                  style={{
                    flex: '1 1 100%',
                    minHeight: 52,
                    padding: '8px 12px',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    ...(isApplied(previous.draft)
                      ? { background: 'var(--navy)', color: '#fff', borderColor: 'transparent' }
                      : { borderColor: 'var(--navy)', borderWidth: 2, color: 'var(--navy)' }),
                  }}
                  onClick={() => applyDraft(previous.draft)}
                >
                  <History size={18} style={{ flexShrink: 0 }} />
                  <span>
                    Same as previous{previous.sameDay ? ' (today)' : ` (${previous.date})`} — {previous.label}
                  </span>
                </button>
              )}
              {suggestions.map((s, i) => {
                const applied = isApplied(s);
                return (
                  <button
                    key={s.label}
                    type="button"
                    className="temp-quick-btn g-chip"
                    aria-pressed={applied}
                    style={{
                      flex: '1 1 45%',
                      minHeight: 52,
                      padding: '8px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      ...(applied
                        ? { background: 'var(--navy)', color: '#fff', borderColor: 'transparent' }
                        : i === 0
                          ? { borderColor: 'var(--navy)', borderWidth: 2, color: 'var(--navy)' }
                          : { color: 'var(--text)' }),
                    }}
                    onClick={() => applyDraft(s)}
                  >
                    {i === 0 && <Sparkles size={16} style={{ flexShrink: 0 }} />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--text-faint)' }}>
              First suggestion is the most likely fix for this failure. Adjust anything below before saving.
            </p>
          </div>

          {/* Detailed form — chips instead of native selects */}
          <ChipGroup label="What happened?" options={WHAT_OPTIONS} value={what} onPick={setWhat} />
          <ChipGroup label="What action was taken?" options={ACTION_OPTIONS} value={action} onPick={setAction} />
          <ChipGroup label="Who handled this?" options={whoOptions} value={who} onPick={setWho} />

          <div className="ca-toggle-row">
            <ToggleRow label="Was any food at risk?" on={foodAtRisk} onChange={setFoodAtRisk} />
            <ToggleRow label="Was food discarded?" on={foodDiscarded} onChange={setFoodDiscarded} />
            <ToggleRow label="Is a follow-up check needed?" on={followUp} onChange={setFollowUp} />
          </div>

          <Button block size="lg" icon={Save} onClick={save} disabled={!canSave} className={canSave ? 'g-ready' : undefined}>
            {canSave ? 'Save & complete' : 'Tap a suggestion or pick what happened + action'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function ChipGroup({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: string[];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <div>
      <p className="text-sm font-semibold mb-2" style={{ color: 'var(--text)' }}>{label}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map((option) => {
          const selected = value === option;
          return (
            <button
              key={option}
              type="button"
              className="temp-quick-btn g-chip"
              aria-pressed={selected}
              style={{
                flex: '1 1 auto',
                minHeight: 48,
                padding: '8px 12px',
                ...(selected
                  ? { background: 'var(--navy)', color: '#fff', borderColor: 'transparent', fontWeight: 700 }
                  : { color: 'var(--text)' }),
              }}
              onClick={() => onPick(option)}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="ca-toggle">
      <span className="ca-toggle-label">{label}</span>
      <div className="ca-toggle-pills">
        <button type="button" className={`ca-pill g-pill ${on ? 'ca-pill-yes' : ''}`} aria-pressed={on} onClick={() => onChange(true)}>Yes</button>
        <button type="button" className={`ca-pill g-pill ${!on ? 'ca-pill-no' : ''}`} aria-pressed={!on} onClick={() => onChange(false)}>No</button>
      </div>
    </div>
  );
}
