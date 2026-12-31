import { useState } from 'react';
import { format } from 'date-fns';
import { Check, CheckCircle2, Minus, Plus, Save, Thermometer } from 'lucide-react';
import { load } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { isInRange, saveGridEntries, type GridEntry } from '../lib/chillerGrid';
import { correctiveSummary } from '../lib/correctiveActions';
import { attachCorrectiveToLatest, latestTempRecord } from '../temp-log/tempSecurity';
import { save } from '../lib/storage';
import { pinSessionSignOff, pinsEnabled, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import CorrectiveActionScreen from './CorrectiveActionScreen';
import PinSignOff from './PinSignOff';
import VoiceTempButton from './VoiceTempButton';
import TempChips from './TempChips';
import EmptyState from './EmptyState';

type Phase = 'grid' | 'signoff' | 'corrective' | 'done';

/**
 * One-screen chiller grid: every refrigeration unit at once, smart decimal
 * chips centred on its normal range, Save All. Every unit starts UNSET —
 * today's or yesterday's reading is never prefilled for a one-tap re-save.
 * Units already logged today are shown as logged and cannot be recorded
 * again. Out-of-range units route through the corrective-action flow one
 * by one — they never silently save.
 */
export default function ChillerGrid({
  recorder,
  onDone,
  onManageUnits,
}: {
  recorder: string;
  onDone: () => void;
  onManageUnits: () => void;
}) {
  const [units] = useState<Unit[]>(() => load<Unit[]>(STORAGE_KEYS.tempUnits, []));
  const today = format(new Date(), 'yyyy-MM-dd');
  // Start unset for every unit: no prefilled safe/last/today value to
  // save with one tap. Staff enter the reading they just took.
  const [values, setValues] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(units.map((u) => [u.id, null])),
  );
  // Units already logged today: shown as logged, excluded from entry/save.
  const [alreadyLogged] = useState<Record<string, string>>(() => {
    const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    const init: Record<string, string> = {};
    for (const u of units) {
      const latest = latestTempRecord(records, u.id, today);
      const rec = latest?.temperature ? latest : undefined;
      if (rec) init[u.id] = rec.temperature;
    }
    return init;
  });
  const [phase, setPhase] = useState<Phase>('grid');
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [failedQueue, setFailedQueue] = useState<GridEntry[]>([]);
  const [savedCount, setSavedCount] = useState(0);
  const [duplicateCount, setDuplicateCount] = useState(0);

  if (!units.length) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-8">
        <EmptyState
          icon={Thermometer}
          title="No equipment set up"
          description="Add fridges and freezers to use the chiller grid."
          actionLabel="Set up temperatures"
          onAction={onManageUnits}
        />
      </div>
    );
  }

  const unlogged = units.filter((u) => !(u.id in alreadyLogged));
  const filled = unlogged.filter((u) => values[u.id] !== null && values[u.id] !== undefined);
  const setValue = (unitId: string, v: number | null) => {
    if (unitId in alreadyLogged) return; // already logged: never re-record
    setValues((prev) => ({ ...prev, [unitId]: v }));
  };

  const doSave = (so: SignOff) => {
    const entries: GridEntry[] = filled.map((u) => ({ unit: u, temperature: values[u.id] as number }));
    const { saved, failed, duplicates, persisted } = saveGridEntries(entries, today, so);
    if (!persisted) { setSavedCount(0); return; } // M14: toast already explains; stay on grid
    setSignOff(so);
    setSavedCount(saved.length + failed.length);
    setDuplicateCount(duplicates.length);
    setFailedQueue(failed);
    setPhase(failed.length ? 'corrective' : 'done');
  };

  const handleSaveAll = () => {
    if (!filled.length) return;
    if (pinsEnabled()) {
      // Live PIN session (entered in guided/quick/grid): sign without re-prompting.
      const sessionSignOff = pinSessionSignOff();
      if (sessionSignOff) doSave(sessionSignOff);
      else setPhase('signoff');
    } else doSave(unsignedSignOff(recorder));
  };

  const handleCorrectiveDone = () => {
    const [current, ...rest] = failedQueue;
    if (current) {
      // CorrectiveActionScreen saved the detailed answers; attach summary.
      const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
      save(
        STORAGE_KEYS.tempRecords,
        attachCorrectiveToLatest(records, current.unit.id, today,
          correctiveSummary(`${current.unit.id}-${today}`)),
      );
    }
    setFailedQueue(rest);
    if (!rest.length) setPhase('done');
  };

  if (phase === 'signoff') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-8 md:pb-10">
        <PinSignOff onSigned={doSave} onCancel={() => setPhase('grid')} />
      </div>
    );
  }

  if (phase === 'corrective' && failedQueue.length) {
    const current = failedQueue[0];
    return (
      <CorrectiveActionScreen
        title={`${current.unit.name} is outside safe range`}
        detail={`${current.temperature.toFixed(1)}°C is outside ${current.unit.minTemp}°C – ${current.unit.maxTemp}°C for ${current.unit.name}. ${failedQueue.length} unit${failedQueue.length === 1 ? '' : 's'} need corrective action.`}
        module="temps"
        refId={`${current.unit.id}-${today}`}
        handledBy={signOff?.staffName || recorder}
        signOff={signOff ?? undefined}
        temperature={current.temperature}
        minTemp={current.unit.minTemp}
        maxTemp={current.unit.maxTemp}
        onDone={handleCorrectiveDone}
      />
    );
  }

  if (phase === 'done') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-8 md:pb-10">
        <Card size="lg" className="g-summary-enter">
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="g-celebrate">
              <span className="g-celebrate-ring" aria-hidden="true" />
              <span className="completed-check g-celebrate-badge" style={{ width: 48, height: 48, background: '#22c55e' }}>
                <Check size={24} color="#fff" />
              </span>
            </span>
            <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Chiller checks saved</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {savedCount} unit{savedCount === 1 ? '' : 's'} recorded
              {duplicateCount > 0 ? ` · ${duplicateCount} already logged today — not recorded again` : ''}
              {signOff?.signed ? ` · signed by ${signOff.staffName}` : ''}
            </p>
          </div>
          <Button block size="lg" onClick={onDone}>Done</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-8 md:pb-10">
      <h2 className="text-lg font-semibold mb-1" style={{ color: 'var(--text)' }}>Chiller grid</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
        Enter the temperature you just read for each unit, then save all. Nothing is prefilled.
        {Object.keys(alreadyLogged).length > 0
          ? ` ${Object.keys(alreadyLogged).length} unit${Object.keys(alreadyLogged).length === 1 ? ' is' : 's are'} already logged today and will not be recorded again.`
          : ''}
        {' '}Out-of-range units will ask for a corrective action.
      </p>

      {unlogged.length > 0 && (
        <VoiceTempButton units={unlogged} onConfirm={(unitId, temp) => setValue(unitId, temp)} />
      )}

      <div className="space-y-3">
        {units.map((u, ui) => {
          const logged = alreadyLogged[u.id];
          const v = logged ? parseFloat(logged) : values[u.id];
          const has = v !== null && v !== undefined && !isNaN(v as number);
          const ok = has && isInRange(v as number, u);
          return (
            <Card
              key={u.id}
              size="lg"
              className={`g-unit-card g-row-enter ${has ? (ok ? 'g-unit-ok' : 'g-unit-bad') : ''}`}
              style={{ animationDelay: `${Math.min(ui, 8) * 45}ms` }}
            >
              <div className="flex items-center justify-between gap-3 mb-2">
                <div>
                  <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{u.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Safe range {u.minTemp}°C – {u.maxTemp}°C
                  </p>
                </div>
                <span
                  key={has ? String(v) : 'none'}
                  className="temp-value g-status g-status-pop"
                  style={{ fontSize: 28, color: !has ? 'var(--text-faint)' : ok ? '#22c55e' : '#ef4444' }}
                >
                  {has ? `${(v as number).toFixed(1)}°C` : '—'}
                </span>
              </div>

              {!logged && (
                <TempChips
                  unit={u}
                  value={has ? (v as number) : null}
                  onPick={(n) => setValue(u.id, n)}
                />
              )}

              {!logged && (
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  className="temp-quick-btn"
                  disabled={!has}
                  aria-label={`Decrease ${u.name} by 0.5 degrees`}
                  onClick={() => { if (has) setValue(u.id, Math.round(((v as number) - 0.5) * 10) / 10); }}
                >
                  <Minus size={16} style={{ margin: '0 auto' }} />
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  className="kinput"
                  style={{ flex: 1 }}
                  placeholder="Or type exact °C"
                  aria-label={`${u.name} temperature in degrees Celsius`}
                  value={has ? String(v) : ''}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    setValue(u.id, e.target.value === '' || isNaN(parsed) ? null : parsed);
                  }}
                />
                <button
                  type="button"
                  className="temp-quick-btn"
                  disabled={!has}
                  aria-label={`Increase ${u.name} by 0.5 degrees`}
                  onClick={() => { if (has) setValue(u.id, Math.round(((v as number) + 0.5) * 10) / 10); }}
                >
                  <Plus size={16} style={{ margin: '0 auto' }} />
                </button>
              </div>
              )}

              {logged ? (
                <p className="text-xs mt-2 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  <CheckCircle2 size={14} /> Logged today at {logged}°C — not recorded again
                </p>
              ) : has && (
                <p key={ok ? 'ok' : 'bad'} className="text-xs mt-2 flex items-center gap-1 g-status g-row-enter" style={{ color: ok ? '#22c55e' : '#ef4444' }}>
                  <CheckCircle2 size={14} /> {ok ? 'Within safe range' : 'Outside safe range — corrective action required'}
                </p>
              )}
            </Card>
          );
        })}
      </div>

      <div className="mt-4">
        <Button block size="lg" icon={Save} disabled={!filled.length} onClick={handleSaveAll}>
          {unlogged.length === 0
            ? 'All units already logged today'
            : `Save all (${filled.length} of ${unlogged.length} not yet logged)`}
        </Button>
      </div>
    </div>
  );
}
