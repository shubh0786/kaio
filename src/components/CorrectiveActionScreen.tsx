import { useMemo, useRef, useState } from 'react';
import { AlertOctagon, History, Save, Sparkles } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import {
  ACTION_OPTIONS,
  FOOD_MADE_SAFE_OPTIONS,
  PREVENT_RECURRENCE_OPTIONS,
  WHAT_OPTIONS,
  WHO_OPTIONS,
  correctiveCanSave,
  correctiveSuggestions,
  effectiveFollowUpNeeded,
  parseRecheckTemperature,
  previousCorrective,
  recheckStillOutOfRange,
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
 * Tap a suggestion, check it, Save. Suggestions only fill what happened /
 * action taken: "food at risk", "food discarded" and follow-up start
 * unanswered (no unsafe "no" default) and a recheck temperature taken
 * after the action is required before Save enables.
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
  // Unanswered, not "no": staff must say whether food was at risk.
  const [foodAtRisk, setFoodAtRisk] = useState<boolean | null>(null);
  const [foodDiscarded, setFoodDiscarded] = useState<boolean | null>(null);
  const [who, setWho] = useState(handledBy || WHO_OPTIONS[0]);
  const [followUp, setFollowUp] = useState<boolean | null>(null);
  // Mandatory MPI answers, unanswered until staff choose for this failure.
  const [foodMadeSafe, setFoodMadeSafe] = useState('');
  const [preventRecurrence, setPreventRecurrence] = useState('');
  // Recheck reading starts unset — never prefilled with a safe value.
  const [recheckTemp, setRecheckTemp] = useState('');
  const savedRef = useRef(false);

  const suggestions = useMemo(
    () => correctiveSuggestions(temperature, minTemp, maxTemp),
    [temperature, minTemp, maxTemp],
  );
  const previous = useMemo(() => previousCorrective(refId, module), [refId, module]);

  const answers = {
    whatHappened: what, actionTaken: action, handledBy: who,
    foodAtRisk, foodDiscarded, followUpNeeded: followUp,
    foodMadeSafe, preventRecurrence,
    recheckTemperature: recheckTemp, minTemp, maxTemp,
  };
  const canSave = correctiveCanSave(answers);
  const recheckOut = recheckStillOutOfRange(answers);
  const recheckValue = parseRecheckTemperature(recheckTemp);
  // The actual handler's name is a chip too, not just the generic roles.
  const whoOptions = who && !WHO_OPTIONS.includes(who) ? [who, ...WHO_OPTIONS] : WHO_OPTIONS;

  const applyDraft = (draft: CorrectiveDraft) => {
    setWhat(draft.whatHappened);
    setAction(draft.actionTaken);
    setFoodAtRisk(draft.foodAtRisk);
    setFoodDiscarded(draft.foodDiscarded);
    setFollowUp(draft.followUpNeeded);
    setFoodMadeSafe(draft.foodMadeSafe);
    setPreventRecurrence(draft.preventRecurrence);
    // `who` is deliberately untouched: the current handler stays on record.
  };

  const isApplied = (draft: CorrectiveDraft) =>
    what === draft.whatHappened &&
    action === draft.actionTaken &&
    foodAtRisk === draft.foodAtRisk &&
    foodDiscarded === draft.foodDiscarded &&
    followUp === draft.followUpNeeded &&
    foodMadeSafe === draft.foodMadeSafe &&
    preventRecurrence === draft.preventRecurrence;

  const save = () => {
    if (!canSave || savedRef.current || foodAtRisk === null || recheckValue === null) return;
    savedRef.current = true;
    const discarded = foodAtRisk ? foodDiscarded === true : false;
    saveCorrectiveAction({
      module,
      refId,
      date: new Date().toISOString().slice(0, 10),
      whatHappened: what,
      actionTaken: action,
      foodAtRisk,
      foodDiscarded: discarded,
      foodMadeSafe,
      preventRecurrence,
      handledBy: who,
      followUpNeeded: effectiveFollowUpNeeded(answers),
      recheckTemperature: recheckValue,
      signed: signOff?.signed,
      signedAt: signOff?.signedAt,
    });
    if (signOff) {
      appendAudit(signOff, 'corrective', refId, 'create',
        `Corrective action: ${what} → ${action}. Food at risk: ${foodAtRisk ? 'yes' : 'no'}. Food discarded: ${discarded ? 'yes' : 'no'}. Food made safe: ${foodMadeSafe}. Prevent recurrence: ${preventRecurrence}. Recheck: ${recheckValue.toFixed(1)}°C.`);
    }
    onDone();
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-8 md:pb-10">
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
                    Same what/action as previous{previous.sameDay ? ' (today)' : ` (${previous.date})`} — {previous.label}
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
              Suggestions fill what happened + action only. You still answer food at risk / discarded, how the food was made safe, what prevents recurrence, enter the recheck temperature, and confirm follow-up below.
            </p>
          </div>

          {/* Detailed form — chips instead of native selects */}
          <ChipGroup label="What happened?" options={WHAT_OPTIONS} value={what} onPick={setWhat} />
          <ChipGroup label="What action was taken?" options={ACTION_OPTIONS} value={action} onPick={setAction} />
          <ChipGroup label="Who handled this?" options={whoOptions} value={who} onPick={setWho} />
          <ChipGroup label="How was the food made safe? *" options={FOOD_MADE_SAFE_OPTIONS} value={foodMadeSafe} onPick={setFoodMadeSafe} />
          <ChipGroup label="What will prevent this happening again? *" options={PREVENT_RECURRENCE_OPTIONS} value={preventRecurrence} onPick={setPreventRecurrence} />

          <div className="ca-toggle-row">
            <ToggleRow label="Was any food at risk? *" on={foodAtRisk} onChange={(v) => { setFoodAtRisk(v); if (!v) setFoodDiscarded(null); }} />
            {foodAtRisk && (
              <ToggleRow label="Was food discarded? *" on={foodDiscarded} onChange={setFoodDiscarded} />
            )}
            <ToggleRow
              label={recheckOut ? 'Follow-up check needed (recheck still out of range)' : 'Is a follow-up check needed? *'}
              on={recheckOut ? true : followUp}
              onChange={setFollowUp}
              disabled={recheckOut}
            />
          </div>

          <div>
            <label className="text-sm font-semibold block mb-2" style={{ color: 'var(--text)' }} htmlFor="corrective-recheck-temp">
              Recheck temperature after the action (°C) *
            </label>
            <input
              id="corrective-recheck-temp"
              type="number"
              inputMode="decimal"
              className="kinput"
              style={{ minHeight: 52, fontSize: 18 }}
              placeholder="Recheck the unit, then type the reading"
              value={recheckTemp}
              onChange={(e) => setRecheckTemp(e.target.value)}
            />
            {recheckValue !== null && (
              <p className="text-xs mt-2" style={{ color: recheckOut ? '#ef4444' : '#22c55e' }}>
                {recheckOut
                  ? `Recheck ${recheckValue.toFixed(1)}°C is still outside ${minTemp}°C – ${maxTemp}°C — follow-up is required. Tell the manager.`
                  : `Recheck ${recheckValue.toFixed(1)}°C recorded.`}
              </p>
            )}
          </div>

          <Button block size="lg" icon={Save} onClick={save} disabled={!canSave} className={canSave ? 'g-ready' : undefined}>
            {canSave ? 'Save & complete' : 'Answer food safety + prevention, and enter the recheck temperature'}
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

function ToggleRow({ label, on, onChange, disabled = false }: {
  label: string;
  /** null = unanswered: neither pill is pressed, no default is implied. */
  on: boolean | null;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="ca-toggle">
      <span className="ca-toggle-label">{label}</span>
      <div className="ca-toggle-pills">
        <button type="button" disabled={disabled} className={`ca-pill g-pill ${on === true ? 'ca-pill-yes' : ''}`} aria-pressed={on === true} onClick={() => onChange(true)}>Yes</button>
        <button type="button" disabled={disabled} className={`ca-pill g-pill ${on === false ? 'ca-pill-no' : ''}`} aria-pressed={on === false} onClick={() => onChange(false)}>No</button>
      </div>
    </div>
  );
}
