import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Package, Snowflake, Thermometer } from 'lucide-react';
import { FlCheckbox, FlPill } from './ItemIcon';
import { type ReceivingItem } from '../lib/chompRecords';
import { TempWheelButton } from './TempAlarmSheet';
import {
  effectiveProbeItem, groupDeliveryItems, groupedProgress,
  type DeliveryGroupKey, type GroupedDeliveryState,
} from '../lib/groupedDelivery';

/**
 * Simple grouped delivery check: Frozen solid Yes/Problem, chilled probe
 * ONE named item ≤5°C + use-by/packaging (over 5°C → corrective action
 * below + 2/4-hour recheck), dry counted, then Done who/when.
 * Exceptions: untick an item → short / damaged / missing (+ photo below).
 */

const cardStyle = {
  background: 'var(--fl-surface)', border: '1px solid var(--fl-border)', boxShadow: 'var(--fl-shadow)',
} as const;
const inputCls = 'glass-input w-full min-w-0 max-w-full min-h-[44px] px-3 sm:px-4 rounded-xl text-base sm:text-sm';

function GroupHeader({ icon: Icon, title, count, done }: {
  icon: typeof Snowflake; title: string; count: number; done: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid w-9 h-9 shrink-0 place-items-center rounded-full" style={{ background: 'var(--fl-pale)' }} aria-hidden="true">
        <Icon size={19} style={{ color: 'var(--fl-lime-deep)' }} />
      </span>
      <h2 className="flex-1 min-w-0 text-[17px] font-bold" style={{ color: 'var(--fl-ink)' }}>
        {title} <span className="font-semibold" style={{ color: 'var(--fl-muted)' }}>· {count} item{count === 1 ? '' : 's'}</span>
      </h2>
      <FlPill tone={done ? 'pass' : 'neutral'}>{done ? '✓ Done' : 'Check'}</FlPill>
    </div>
  );
}

function ChoiceButton({ selected, tone, onClick, children, label }: {
  selected: boolean; tone: 'good' | 'bad' | 'neutral'; onClick: () => void;
  children: React.ReactNode; label?: string;
}) {
  return (
    <button type="button" aria-pressed={selected} aria-label={label} onClick={onClick}
      className="flex-1 min-h-[52px] rounded-full px-3 text-[15px] font-bold active:scale-95"
      style={selected
        ? tone === 'good'
          ? { background: 'var(--fl-lime)', color: 'var(--fl-on-lime)', border: '1px solid var(--fl-lime)' }
          : tone === 'bad'
            ? { background: 'var(--fl-fail-bg)', color: 'var(--fl-fail-text)', border: '1px solid var(--fl-fail-text)' }
            : { background: 'var(--fl-warn-bg)', color: 'var(--fl-warn-text)', border: '1px solid var(--fl-warn-text)' }
        : { background: 'var(--fl-surface)', color: 'var(--fl-muted)', border: '1px solid var(--fl-border)' }}>
      {children}
    </button>
  );
}

export function GroupedDeliveryFlow({ items, state, onState, exceptionOpenIds, onToggleException, onChooseException, onUpdateItem, recorder }: {
  items: ReceivingItem[];
  state: GroupedDeliveryState;
  onState: (patch: Partial<GroupedDeliveryState>) => void;
  exceptionOpenIds: Set<string>;
  onToggleException: (item: ReceivingItem) => void;
  onChooseException: (item: ReceivingItem, condition: 'short' | 'damaged' | 'missing') => void;
  onUpdateItem: (id: string, patch: Partial<ReceivingItem>) => void;
  recorder: string;
}) {
  const groups = groupDeliveryItems(items);
  const progress = groupedProgress(items, state);
  const probe = effectiveProbeItem(items, state);
  const over5 = state.chilledTempC !== null && state.chilledTempC > 5;
  const total = groups.frozen.length + groups.chilled.length + groups.dry.length;

  const itemRow = (item: ReceivingItem, group: DeliveryGroupKey) => {
    const condition = item.condition ?? 'ok';
    const open = exceptionOpenIds.has(item.id) || condition !== 'ok';
    const ticked = !open;
    const isProbe = group === 'chilled' && probe?.id === item.id;
    return (
      <div key={item.id} className="py-2.5" style={{ borderTop: '1px solid var(--fl-border)' }}>
        <div className="flex items-center gap-3 min-h-[48px]">
          <button type="button" onClick={() => onToggleException(item)}
            aria-pressed={ticked}
            aria-label={ticked
              ? `${item.name.trim()} received OK — untick if short, damaged or missing`
              : `${item.name.trim()} unticked — tap to tick again if it is OK`}
            className="grid w-11 h-11 shrink-0 place-items-center rounded-full active:scale-95">
            <FlCheckbox checked={ticked} />
          </button>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold leading-snug break-words" style={{ color: 'var(--fl-ink)' }}>
              {item.name.trim()}
            </span>
            <span className="block text-xs" style={{ color: 'var(--fl-muted)' }}>
              Expected x{item.expectedQuantity ?? item.quantity}{item.unit ? ` ${item.unit}` : ''}
              {isProbe ? ' · probed item' : ''}
            </span>
          </span>
          {group === 'chilled' && !isProbe && condition !== 'missing' && (
            <button type="button" onClick={() => onState({ probeItemId: item.id })}
              aria-label={`Probe ${item.name.trim()} instead`}
              className="shrink-0 min-h-[44px] rounded-full px-3 text-[13px] font-bold active:scale-95"
              style={{ background: 'var(--fl-surface)', color: 'var(--fl-lime-deep)', border: '1px solid var(--fl-border)' }}>
              Probe this
            </button>
          )}
          {condition !== 'ok'
            ? <FlPill tone={condition === 'short' ? 'warn' : 'fail'}>{condition}</FlPill>
            : open
              ? <FlPill tone="warn">unticked</FlPill>
              : <FlPill tone="pass">✓ OK</FlPill>}
        </div>
        {open && (
          <div className="space-y-2 pl-14 pr-1 pb-1">
            <p className="text-[13px] font-semibold" style={{ color: 'var(--fl-muted)' }}>
              What is wrong with this item? Photo required below.
            </p>
            <div className="flex gap-2" role="group" aria-label={`${item.name.trim()} exception`}>
              {(['short', 'damaged', 'missing'] as const).map((c) => (
                <ChoiceButton key={c} selected={condition === c}
                  tone={c === 'short' ? 'neutral' : 'bad'}
                  label={`${item.name.trim()} ${c}`}
                  onClick={() => onChooseException(item, c)}>
                  {c === 'short' ? 'Short' : c === 'damaged' ? 'Damaged' : 'Missing'}
                </ChoiceButton>
              ))}
            </div>
            {condition === 'short' && (
              <label className="block">
                <span className="fl-label block mb-1" style={{ color: 'var(--fl-muted)' }}>
                  Received quantity (expected {item.expectedQuantity ?? item.quantity} {item.unit ?? ''})
                </span>
                <input value={item.quantity} inputMode="decimal"
                  aria-label={`${item.name.trim()} received quantity`}
                  onChange={(e) => onUpdateItem(item.id, { quantity: e.target.value })}
                  className={inputCls} style={{ color: 'var(--text)' }} />
              </label>
            )}
          </div>
        )}
      </div>
    );
  };

  const yesNo = (label: string, value: boolean | null, onChange: (v: boolean) => void) => (
    <div>
      <span className="fl-label block mb-1.5" style={{ color: 'var(--fl-muted)' }}>{label}</span>
      <div className="flex gap-2" role="group" aria-label={label}>
        <ChoiceButton selected={value === true} tone="good" label={`${label} Yes`} onClick={() => onChange(true)}>Yes</ChoiceButton>
        <ChoiceButton selected={value === false} tone="bad" label={`${label} No`} onClick={() => onChange(false)}>No</ChoiceButton>
      </div>
    </div>
  );

  const left: string[] = [];
  if (!progress.frozen) left.push('Frozen solid?');
  if (!progress.chilled) left.push(over5 && state.recheckHours === null ? 'Recheck in 2 or 4 hours' : 'Chilled probe, use-by and packaging');
  if (!progress.dry) left.push('Count the dry items');

  return (
    <div className="space-y-4">
      <section className="fl-card rounded-[18px] p-4" style={cardStyle} aria-label="Grouped delivery check">
        <h2 className="text-[17px] font-bold" style={{ color: 'var(--fl-ink)' }}>Delivery arrived — {total} items</h2>
        <p className="text-sm mt-1" style={{ color: 'var(--fl-muted)' }}>
          Auto-grouped Frozen {groups.frozen.length} · Chilled {groups.chilled.length} · Dry {groups.dry.length}.
          Everything is ticked OK — untick anything short, damaged or missing.
        </p>
      </section>

      {groups.frozen.length > 0 && (
        <section className="fl-card rounded-[18px] p-4 space-y-3" style={cardStyle} aria-label="Frozen group">
          <GroupHeader icon={Snowflake} title="Frozen" count={groups.frozen.length} done={progress.frozen && state.frozenSolid === true} />
          <div>{groups.frozen.map((i) => itemRow(i, 'frozen'))}</div>
          <div>
            <span className="fl-label block mb-1.5" style={{ color: 'var(--fl-muted)' }}>Frozen solid?</span>
            <div className="flex gap-2" role="group" aria-label="Frozen solid?">
              <ChoiceButton selected={state.frozenSolid === true} tone="good" label="Frozen solid Yes"
                onClick={() => onState({ frozenSolid: true })}>Yes — solid</ChoiceButton>
              <ChoiceButton selected={state.frozenSolid === false} tone="bad" label="Frozen problem"
                onClick={() => onState({ frozenSolid: false })}>Problem</ChoiceButton>
            </div>
            {state.frozenSolid === false && (
              <p className="flex items-center gap-1.5 text-sm font-semibold mt-2" role="alert" style={{ color: 'var(--fl-fail-text)' }}>
                <AlertTriangle size={15} /> Not solid — corrective action + photo required below.
              </p>
            )}
          </div>
        </section>
      )}

      {groups.chilled.length > 0 && (
        <section className="fl-card rounded-[18px] p-4 space-y-3" style={cardStyle} aria-label="Chilled group">
          <GroupHeader icon={Thermometer} title="Chilled" count={groups.chilled.length}
            done={progress.chilled && !over5 && state.chilledUseByOk === true && state.chilledPackagingOk === true} />
          <div>{groups.chilled.map((i) => itemRow(i, 'chilled'))}</div>
          {probe ? (
            <>
              <p className="text-[15px] font-semibold" style={{ color: 'var(--fl-ink)' }}>
                Probe one item: <span style={{ color: 'var(--fl-lime-deep)' }}>{probe.name.trim()}</span>
                <span className="block text-[13px] font-medium" style={{ color: 'var(--fl-muted)' }}>
                  One temperature for the chilled group — limit ≤5°C.
                </span>
              </p>
              <TempWheelButton label={`Probe · ${probe.name.trim()}`} value={state.chilledTempC} min={0} max={5} onChange={(n) => onState({ chilledTempC: n, probeItemId: probe.id })} />
              {state.chilledTempC !== null && (
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" role={over5 ? 'alert' : undefined}
                  style={{ color: over5 ? 'var(--fl-fail-text)' : 'var(--fl-lime-deep)' }}>
                  <FlPill tone={over5 ? 'fail' : 'pass'}>{over5 ? 'Over 5°C' : '✓ ≤5°C'}</FlPill>
                  {probe.name.trim()} {state.chilledTempC}°C{over5 ? ' — corrective action + photo below, and choose a recheck:' : ' — within limit.'}
                </p>
              )}
              {over5 && (
                <div>
                  <span className="fl-label block mb-1.5" style={{ color: 'var(--fl-muted)' }}>Recheck temperature in</span>
                  <div className="flex gap-2" role="group" aria-label="Recheck in 2 or 4 hours">
                    {([2, 4] as const).map((h) => (
                      <ChoiceButton key={h} selected={state.recheckHours === h} tone="neutral"
                        label={`Recheck in ${h} hours`} onClick={() => onState({ recheckHours: h })}>
                        {h} hours
                      </ChoiceButton>
                    ))}
                  </div>
                </div>
              )}
              {yesNo('Use-by dates OK?', state.chilledUseByOk, (v) => onState({ chilledUseByOk: v }))}
              {yesNo('Packaging OK?', state.chilledPackagingOk, (v) => onState({ chilledPackagingOk: v }))}
            </>
          ) : (
            <p className="text-sm font-semibold" style={{ color: 'var(--fl-muted)' }}>
              All chilled items are missing — no probe needed. Photo required below.
            </p>
          )}
        </section>
      )}

      {groups.dry.length > 0 && (
        <section className="fl-card rounded-[18px] p-4 space-y-3" style={cardStyle} aria-label="Dry group">
          <GroupHeader icon={Package} title="Dry" count={groups.dry.length} done={progress.dry && state.dryCounted} />
          <div>{groups.dry.map((i) => itemRow(i, 'dry'))}</div>
          <button type="button" aria-pressed={state.dryCounted}
            aria-label={`Counted all ${groups.dry.length} dry items`}
            onClick={() => onState({ dryCounted: !state.dryCounted })}
            className="flex w-full items-center gap-3 min-h-[56px] rounded-2xl px-3 text-left active:scale-[0.99]"
            style={{
              background: state.dryCounted ? 'var(--fl-pale-soft)' : 'var(--fl-surface)',
              border: `1px solid ${state.dryCounted ? 'var(--fl-lime)' : 'var(--fl-border)'}`,
            }}>
            <FlCheckbox checked={state.dryCounted} />
            <span className="flex-1 text-[15px] font-bold" style={{ color: 'var(--fl-ink)' }}>
              Counted — {groups.dry.length} dry item{groups.dry.length === 1 ? '' : 's'}
            </span>
            <FlPill tone={state.dryCounted ? 'pass' : 'neutral'}>{state.dryCounted ? '✓ Counted' : 'Count'}</FlPill>
          </button>
        </section>
      )}

      <section className="fl-card rounded-[18px] p-4 space-y-2" style={cardStyle} aria-label="Done summary">
        <h2 className="flex items-center gap-2 text-[17px] font-bold" style={{ color: 'var(--fl-ink)' }}>
          <CheckCircle2 size={19} style={{ color: 'var(--fl-lime-deep)' }} /> Done
        </h2>
        <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>
          {groups.frozen.length > 0 && <>Frozen {groups.frozen.length}: {state.frozenSolid === null ? 'not answered' : state.frozenSolid ? 'solid ✓' : 'problem'} · </>}
          {groups.chilled.length > 0 && <>Chilled {groups.chilled.length}: {probe && state.chilledTempC !== null ? `${probe.name.trim()} ${state.chilledTempC}°C` : 'probe not done'}{state.recheckHours && over5 ? `, recheck in ${state.recheckHours} hours` : ''} · </>}
          {groups.dry.length > 0 && <>Dry {groups.dry.length}: {state.dryCounted ? 'counted ✓' : 'not counted'}</>}
        </p>
        <p className="text-[15px] font-semibold" style={{ color: 'var(--fl-ink)' }}>
          Done by {recorder} · {format(new Date(), 'h:mm a, EEE d MMM')}
        </p>
        {left.length > 0
          ? <p className="text-sm font-semibold" style={{ color: 'var(--fl-warn-text)' }}>Still to do: {left.join(' · ')}</p>
          : <p className="text-sm" style={{ color: 'var(--fl-muted)' }}>All groups checked — confirm below to save who and when.</p>}
      </section>
    </div>
  );
}
