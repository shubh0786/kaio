import { useState } from 'react';
import { format } from 'date-fns';
import { Check, CheckCircle2, ArrowRight, Thermometer, AlertTriangle } from 'lucide-react';
import { load, save } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { Stepper } from './ui/Stepper';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import TemperatureInput from './TemperatureInput';
import CorrectiveActionScreen from './CorrectiveActionScreen';
import EmptyState from './EmptyState';
import { correctiveSummary } from '../lib/correctiveActions';
import { pinSessionSignOff, pinsEnabled, unsignedSignOff, type SignOff } from '../lib/pinAuth';
import { appendAudit } from '../lib/auditTrail';
import { appendTempRecord, latestTempRecord, newTempRecordId } from '../temp-log/tempSecurity';
import PinSignOff from './PinSignOff';
import ChillerGrid from './ChillerGrid';

type Step = 'equipment' | 'check' | 'review' | 'corrective' | 'signoff' | 'grid';
const STEPS = [{ label: 'Equipment' }, { label: 'Check' }, { label: 'Review' }];

export default function QuickTempCheck({ recorder, onDone, onManageUnits }: { recorder: string; onDone: () => void; onManageUnits: () => void }) {
  const [units] = useState<Unit[]>(() => load<Unit[]>(STORAGE_KEYS.tempUnits, []));
  const [step, setStep] = useState<Step>('equipment');
  const [unitIdx, setUnitIdx] = useState(0);
  const [lastTemp, setLastTemp] = useState<number | null>(null);
  const [lastFailed, setLastFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState<{ temp: number; failed: boolean } | null>(null);
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [lastEntryId, setLastEntryId] = useState<string | null>(null);

  const today = format(new Date(), 'yyyy-MM-dd');

  if (!units.length) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-8">
        <EmptyState
          icon={Thermometer}
          title="No equipment set up"
          description="Add fridges and freezers to run quick temperature checks."
          actionLabel="Set up temperatures"
          onAction={onManageUnits}
        />
      </div>
    );
  }

  const unit = units[unitIdx];
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);

  // Rechecks APPEND (K03/S5): a second reading today is a new history
  // entry — the earlier reading, its recorder and signature are never
  // overwritten. Returns the new entry id (for corrective attach).
  const appendRecord = (unitId: string, temperature: number, correctiveAction?: string, so?: SignOff): string | null => {
    const current = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    const existing = latestTempRecord(current, unitId, today);
    const stamp = so ?? signOff ?? unsignedSignOff(recorder);
    const id = newTempRecordId();
    const entry: TemperatureRecord = {
      id, unitId, date: today, temperature: String(temperature), correctiveAction,
      recorder: stamp.staffName || undefined, signed: stamp.signed, signedAt: stamp.signedAt,
      enteredAt: new Date().toISOString(),
    };
    if (!save(STORAGE_KEYS.tempRecords, appendTempRecord(current, entry))) {
      setToast('Could not save — device storage may be full. Nothing was overwritten.');
      return null;
    }
    appendAudit(stamp, 'temps', `${unitId}-${today}`, existing ? 'edit' : 'create',
      existing
        ? `${unit.name}: recheck ${existing.temperature}°C → ${temperature}°C (previous reading kept in history)`
        : `${unit.name}: ${temperature}°C recorded`);
    return id;
  };

  // Attach the corrective summary to the entry just appended, preserving
  // that entry's recorder/signature and every earlier history entry.
  const attachCorrective = (entryId: string | null, summary: string) => {
    if (!entryId) return;
    const current = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
    save(STORAGE_KEYS.tempRecords, current.map((r) =>
      r.id === entryId ? { ...r, correctiveAction: summary } : r));
  };

  const commitSave = (temp: number, failed: boolean, so: SignOff) => {
    setSignOff(so);
    setLastTemp(temp);
    setLastFailed(failed);
    if (failed) {
      // Append with a placeholder; corrective detail attached after the form
      setLastEntryId(appendRecord(unit.id, temp, 'Corrective action pending', so));
      setStep('corrective');
    } else {
      setLastEntryId(appendRecord(unit.id, temp, undefined, so));
      setStep('review');
      setToast(`${unit.name} check saved — ${temp.toFixed(1)}°C — Completed${so.signed ? ` · signed by ${so.staffName}` : ''}`);
    }
  };

  const handleSave = (temp: number, failed: boolean) => {
    if (pinsEnabled()) {
      // Live PIN session (entered in guided/grid/quick): sign without re-prompting,
      // including for each further unit in this run.
      const sessionSignOff = pinSessionSignOff();
      if (sessionSignOff) {
        commitSave(temp, failed, sessionSignOff);
      } else {
        setPending({ temp, failed });
        setStep('signoff');
      }
    } else {
      commitSave(temp, failed, unsignedSignOff(recorder));
    }
  };

  const handleCorrectiveDone = () => {
    if (lastTemp !== null) {
      // CorrectiveActionScreen already saved the user's detailed answers;
      // just attach their summary to the temperature record. Saving a
      // second generic record here would shadow those answers.
      attachCorrective(lastEntryId, correctiveSummary(`${unit.id}-${today}`));
    }
    setStep('review');
    setToast(`${unit.name} check saved — needs follow-up`);
  };

  const nextUnit = () => {
    const remaining = units.findIndex((_, i) => i > unitIdx);
    if (remaining > 0) {
      setUnitIdx(remaining);
      setLastTemp(null);
      setLastFailed(false);
      setStep('equipment');
    } else {
      onDone();
    }
  };

  const remainingCount = units.filter((u) => !latestTempRecord(records, u.id, today)?.temperature).length - (lastTemp !== null ? 1 : 0);

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-8 md:pb-10">
      <div className="mb-5">
        <Stepper steps={STEPS} current={step === 'equipment' ? 0 : step === 'check' || step === 'corrective' ? 1 : 2} />
      </div>

      {toast && (
        <div className="save-toast g-toast-enter" role="status">
          <CheckCircle2 size={18} /> {toast}
        </div>
      )}

      {step === 'grid' && (
        <ChillerGrid recorder={recorder} onDone={onDone} onManageUnits={onManageUnits} />
      )}

      {step === 'signoff' && pending && (
        <PinSignOff
          onSigned={(so) => { commitSave(pending.temp, pending.failed, so); setPending(null); }}
          onCancel={() => { setPending(null); setStep('check'); }}
        />
      )}

      {step === 'equipment' && (
        <div>
          <h2 className="text-lg font-semibold mb-1" style={{ color: 'var(--text)' }}>Select equipment</h2>
          <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>Choose a unit to check, or do them all on one screen.</p>
          <div className="mb-3">
            <Button block size="lg" icon={Thermometer} onClick={() => setStep('grid')}>
              Chiller grid — all units
            </Button>
          </div>
          <div className="space-y-2">
            {units.map((u, i) => {
              const doneRec = latestTempRecord(records, u.id, today);
              const done = Boolean(doneRec?.temperature);
              return (
                <button key={u.id} onClick={() => { setUnitIdx(i); setStep('check'); }} className="task-card g-equip g-row-enter" style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
                  <span className="task-card-icon" style={{ background: done ? 'rgba(34,197,94,0.12)' : 'rgba(22,163,74,0.12)', color: done ? '#22c55e' : 'var(--navy)' }}>
                    <Thermometer size={20} />
                  </span>
                  <span className="task-card-body">
                    <span className="task-card-title">{u.name}</span>
                    <span className="task-card-sub">{done ? `Logged today at ${doneRec?.temperature}°C — tap to re-check (history kept)` : `Safe range ${u.minTemp}°C – ${u.maxTemp}°C`}</span>
                  </span>
                  {done ? <span className="completed-check" style={{ background: '#22c55e' }}><Check size={14} color="#fff" /></span> : <ArrowRight size={18} style={{ color: 'var(--text-faint)' }} />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 'check' && (
        <Card key={unit.id} size="lg" className="g-slide-fwd">
          <h2 className="text-lg font-semibold mb-1" style={{ color: 'var(--text)' }}>{unit.name}</h2>
          <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>Enter today's temperature.</p>
          <TemperatureInput unitName={unit.name} min={unit.minTemp} max={unit.maxTemp} onSave={handleSave} />
        </Card>
      )}

      {step === 'corrective' && lastTemp !== null && (
        <CorrectiveActionScreen
          title="Temperature is outside safe range"
          detail={`${lastTemp.toFixed(1)}°C is outside ${unit.minTemp}°C – ${unit.maxTemp}°C for ${unit.name}.`}
          module="temps"
          refId={`${unit.id}-${today}`}
          handledBy={signOff?.staffName || recorder}
          signOff={signOff ?? undefined}
          temperature={lastTemp}
          minTemp={unit.minTemp}
          maxTemp={unit.maxTemp}
          onDone={handleCorrectiveDone}
        />
      )}

      {step === 'review' && lastTemp !== null && (
        <Card size="lg" className="g-summary-enter">
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="completed-check g-celebrate-badge" style={{ width: 48, height: 48, background: lastFailed ? 'var(--kaio-orange)' : '#22c55e' }}>
              {lastFailed ? <AlertTriangle /> : <Check size={24} color="#fff" />}
            </span>
            <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{unit.name} check saved</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              Temperature: {lastTemp.toFixed(1)}°C · {lastFailed ? 'Needs follow-up' : 'Completed'}
            </p>
            <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
              {Math.max(0, remainingCount)} task{remainingCount === 1 ? '' : 's'} remaining today
            </p>
          </div>
          <div className="flex gap-2 mt-2">
            <Button block variant="secondary" onClick={() => { setStep('equipment'); setLastTemp(null); }}>Check another</Button>
            <Button block icon={ArrowRight} onClick={nextUnit}>{remainingCount > 0 ? 'Next' : 'Done'}</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
