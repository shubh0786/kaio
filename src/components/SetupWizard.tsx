import { useMemo, useState } from 'react';
import { Store, Thermometer, CalendarDays, Users, ChefHat, Rocket, Snowflake, Plus, X, ShieldAlert } from 'lucide-react';
import {
  save, saveStr, load, loadStr, mergeSetupStaff, mergeSetupUnits,
  type ExistingStaff, type StaffDraft,
} from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import {
  RISK_PRESETS, RISK_PRESET_DRAFT_LABEL, buildEquipmentUnits, buildSetupConfig,
  riskPreset, saveSetupConfig,
  type OpeningDay, type RiskCategory, type SetupProcesses,
} from '../lib/setupConfig';
import type { Unit } from '../temp-log/types';
import { Stepper } from './ui/Stepper';
import { enterDemoMode } from '../lib/demoMode';
import { expireAllPendingDeletes } from '../lib/undoDelete';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { InputField, SelectField } from './ui/InputField';

const STEPS = [
  { label: 'Business' },
  { label: 'Equipment' },
  { label: 'Days' },
  { label: 'Staff' },
  { label: 'Processes' },
  { label: 'Review' },
];

const DAYS: OpeningDay[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const BUSINESS_TYPES = ['Cafe', 'Restaurant', 'Bakery', 'Takeaway', 'Food truck', 'Other'];

export default function SetupWizard({ onComplete }: { onComplete: () => void }) {
  const [step, setStep] = useState(0);
  const [business, setBusiness] = useState(loadStr(STORAGE_KEYS.venueTitle, ''));
  // Re-running setup starts from the answers saved last time.
  const [type, setType] = useState(() => {
    const saved = loadStr(STORAGE_KEYS.businessType);
    return BUSINESS_TYPES.includes(saved) ? saved : BUSINESS_TYPES[0];
  });
  const [existingUnits] = useState<Unit[]>(() => load<Unit[]>(STORAGE_KEYS.tempUnits, []));
  const [existingStaff] = useState<ExistingStaff[]>(() => load<ExistingStaff[]>(STORAGE_KEYS.staffList, []));
  const [fridges, setFridges] = useState(() =>
    existingUnits.length ? Math.max(0, existingUnits.filter((u) => u.maxTemp > 0).length) : 1);
  const [freezers, setFreezers] = useState(() =>
    existingUnits.length ? existingUnits.filter((u) => u.maxTemp <= 0).length : 1);
  const [finishError, setFinishError] = useState('');
  const [days, setDays] = useState<OpeningDay[]>(() => {
    const saved = load<OpeningDay[]>(STORAGE_KEYS.openingDays, []);
    return saved.length ? DAYS.filter((d) => saved.includes(d)) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  });
  const [staff, setStaff] = useState<StaffDraft[]>(() =>
    existingStaff.length
      ? existingStaff.map((person) => ({ id: person.id, name: person.name || '' }))
      : [{ id: null, name: '' }]);
  const [savedProcesses] = useState(() => load<Partial<SetupProcesses>>(STORAGE_KEYS.setupProcesses, {}));
  const [cooks, setCooks] = useState(savedProcesses.cooks ?? true);
  const [cools, setCools] = useState(savedProcesses.cools ?? false);
  const [reheats, setReheats] = useState(savedProcesses.reheats ?? false);
  const [displays, setDisplays] = useState(savedProcesses.displays ?? true);
  const [risk, setRisk] = useState<RiskCategory>(() => {
    const saved = loadStr(STORAGE_KEYS.riskCategory);
    return saved === 'low' || saved === 'high' ? saved : 'medium';
  });

  const toggleDay = (d: OpeningDay) =>
    setDays((p) => DAYS.filter((x) => (x === d ? !p.includes(x) : p.includes(x))));

  const processes: SetupProcesses = { cooks, cools, reheats, displays };
  // Live preview of exactly what "Generate my tasks" will persist.
  const preview = useMemo(
    () => buildSetupConfig({
      businessType: type, openingDays: days, processes, riskCategory: risk,
      units: mergeSetupUnits(existingUnits, buildEquipmentUnits(fridges, freezers, displays)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [type, days, cooks, cools, reheats, displays, risk, fridges, freezers],
  );

  const finish = () => {
    // Never overwrite data the user already has: existing units/staff keep
    // their IDs and fields (merge helpers above); only additions append.
    const results: boolean[] = [];
    if (business.trim() || !loadStr(STORAGE_KEYS.venueTitle)) {
      results.push(saveStr(STORAGE_KEYS.venueTitle, business.trim() || type));
    }
    const units = mergeSetupUnits(
      load<Unit[]>(STORAGE_KEYS.tempUnits, []),
      buildEquipmentUnits(fridges, freezers, displays));
    results.push(save(STORAGE_KEYS.tempUnits, units));
    const mergedStaff = mergeSetupStaff(
      load<ExistingStaff[]>(STORAGE_KEYS.staffList, []), staff);
    results.push(save(STORAGE_KEYS.staffList, mergedStaff));
    try {
      saveSetupConfig(buildSetupConfig({
        businessType: type, openingDays: days, processes, riskCategory: risk, units,
      }));
    } catch {
      results.push(false);
    }
    if (!results.every(Boolean)) {
      setFinishError('Setup could not be saved — device storage may be full. Your existing data was not replaced; free up space and try again.');
      return;
    }
    if (!saveStr(STORAGE_KEYS.setupComplete, '1')) {
      setFinishError('Setup could not be marked complete — device storage may be full. Try again.');
      return;
    }
    onComplete();
  };

  const tryDemo = () => {
    try {
      expireAllPendingDeletes();
      enterDemoMode();
      window.location.hash = '#/app/guided';
      window.location.reload();
    } catch {
      setFinishError('Demo could not be started. Nothing was changed — finish setup or skip instead.');
    }
  };

  const skip = () => {
    saveStr(STORAGE_KEYS.setupComplete, '1');
    onComplete();
  };

  const canNext = () => {
    if (step === 0) return business.trim().length > 0;
    if (step === 1) return fridges + freezers > 0;
    if (step === 2) return days.length > 0;
    if (step === 3) return staff.some((s) => s.name.trim().length > 0);
    return true;
  };

  return (
    <div className="min-h-dvh w-full min-w-0 flex flex-col" style={{ background: 'var(--bg)' }}>
      <div className="max-w-xl mx-auto w-full min-w-0 px-4 pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] flex-1 flex flex-col">
        <div className="flex items-center gap-3 mb-6 min-w-0">
          <img src={`${import.meta.env.BASE_URL}kaio-mark.svg`} alt="Kaio" className="h-10 w-auto max-w-[40vw] object-contain shrink-0" />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Welcome to Kaio</h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Let's set up your kitchen in 2 minutes.</p>
          </div>
        </div>

        <div className="mb-6">
          <Stepper steps={STEPS} current={step} />
        </div>

        <Card size="lg" className="flex-1">
          {step === 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2"><Store size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Business details</h2></div>
              <InputField label="Business name" value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="e.g. Majestic Cafe" helper="Shown on records and verification packs." />
              <SelectField label="Type of food business" options={BUSINESS_TYPES.map((t) => ({ value: t, label: t }))} value={type} onChange={(e) => setType(e.target.value)} />
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2"><Thermometer size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Equipment</h2></div>
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                <Counter label="Fridges" icon={Thermometer} value={fridges} setValue={setFridges} />
                <Counter label="Freezers" icon={Snowflake} value={freezers} setValue={setFreezers} />
              </div>
              <ToggleLine label="I display chilled food" on={displays} onChange={setDisplays} />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>We'll create temperature units for each piece of equipment.</p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2"><CalendarDays size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Opening days</h2></div>
              <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-2">
                {DAYS.map((d) => (
                  <button type="button" key={d} aria-pressed={days.includes(d)} onClick={() => toggleDay(d)} className={`setup-day w-full sm:w-auto min-h-[44px] ${days.includes(d) ? 'setup-day-on' : ''}`}>{d}</button>
                ))}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Daily checks are only expected on the days you trade.</p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2"><Users size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Staff</h2></div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Add staff who'll record checks.</p>
              {staff.map((s, i) => (
                <div key={s.id ?? `new-${i}`} className="flex gap-2 min-w-0">
                  <input value={s.name} onChange={(e) => setStaff((p) => p.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Staff name" aria-label={`Staff member ${i + 1} name`} className="kinput flex-1 min-w-0" />
                  {staff.length > 1 && <button onClick={() => setStaff((p) => p.filter((_, j) => j !== i))} className="kicon-btn shrink-0" aria-label={`Remove staff member ${i + 1}`}><X size={18} /></button>}
                </div>
              ))}
              <Button variant="secondary" icon={Plus} onClick={() => setStaff((p) => [...p, { id: null, name: '' }])}>Add staff</Button>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2"><ChefHat size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Food processes</h2></div>
              <ToggleLine label="We cook food" on={cooks} onChange={setCooks} />
              <ToggleLine label="We cool food for later" on={cools} onChange={setCools} />
              <ToggleLine label="We reheat food" on={reheats} onChange={setReheats} />
              <ToggleLine label="We display chilled food" on={displays} onChange={setDisplays} />

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <ShieldAlert size={18} style={{ color: 'var(--navy)' }} />
                <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Risk category</h2>
                <span className="status-badge badge-warn">{RISK_PRESET_DRAFT_LABEL}</span>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Pick the closest template. It sets the records you're expected to keep;
                your processes above add anything the template misses. Presets still need
                checking against MPI detail for your Food Control Plan.
              </p>
              <div className="space-y-2" role="radiogroup" aria-label="Risk category">
                {RISK_PRESETS.map((preset) => {
                  const selected = risk === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setRisk(preset.id)}
                      className="w-full min-w-0 text-left rounded-2xl p-3"
                      style={{
                        border: `2px solid ${selected ? 'var(--kaio-primary)' : 'var(--kaio-border)'}`,
                        background: selected ? 'var(--kaio-primary-soft)' : 'var(--kaio-surface-muted)',
                      }}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold min-w-0 break-words" style={{ color: 'var(--text)' }}>{preset.label}</span>
                        <span className="status-badge badge-warn">{RISK_PRESET_DRAFT_LABEL}</span>
                      </span>
                      <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{preset.description}</span>
                      <span className="block text-xs mt-2 break-words" style={{ color: 'var(--text-muted)' }}>
                        Records: {preset.records.map((r) => `${r.label} (${r.cadence})`).join(' · ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2"><Rocket size={18} style={{ color: 'var(--navy)' }} /><h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Review</h2></div>
              <ReviewRow label="Business" value={business || type} />
              <ReviewRow label="Business type" value={type} />
              <ReviewRow label="Equipment" value={`${fridges} fridge(s), ${freezers} freezer(s)${displays ? ', display' : ''}`} />
              <ReviewRow label="Opening days" value={days.join(', ') || '—'} />
              <ReviewRow label="Staff" value={`${staff.filter((s) => s.name.trim()).length} member(s)`} />
              <ReviewRow label="Processes" value={[cooks && 'Cook', cools && 'Cool', reheats && 'Reheat', displays && 'Display'].filter(Boolean).join(', ') || 'None'} />
              <ReviewRow label="Risk category" value={`${riskPreset(risk).label} — ${RISK_PRESET_DRAFT_LABEL}`} />
              <ReviewRow label="Cleaning cadence" value={preview.cleaningCadence} />
              <div className="pt-2">
                <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  {preview.generatedTasks.length} tasks will be generated
                </p>
                <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
                  Required records ({RISK_PRESET_DRAFT_LABEL}):{' '}
                  {preview.requiredRecords.map((r) => `${r.label} (${r.cadence})`).join(' · ')}
                </p>
                <ul className="text-xs mt-2 space-y-1" style={{ color: 'var(--text-muted)' }}>
                  {preview.generatedTasks.map((t) => (
                    <li key={t.id} className="break-words">• {t.label}{t.location ? ` — ${t.location}` : ''} ({t.cadence})</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </Card>

        {finishError && (
          <p className="text-sm mt-4" role="alert" style={{ color: '#dc2626' }}>{finishError}</p>
        )}
        <div className="flex gap-2 mt-5 min-w-0">
          {step > 0 && <Button variant="secondary" className="shrink-0" onClick={() => setStep((s) => s - 1)}>Back</Button>}
          {step === 0 && <Button variant="secondary" className="shrink-0" onClick={skip}>Skip setup</Button>}
          {step === 0 && <Button variant="secondary" className="shrink-0" onClick={tryDemo}>Try demo</Button>}
          {step < STEPS.length - 1 ? (
            <Button block className="flex-1 min-w-0" onClick={() => setStep((s) => s + 1)} disabled={!canNext()}>Continue</Button>
          ) : (
            <Button block icon={Rocket} className="flex-1 min-w-0" onClick={finish}>Generate my tasks</Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Counter({ label, icon: Icon, value, setValue }: { label: string; icon: typeof Thermometer; value: number; setValue: (n: number) => void }) {
  return (
    <div className="setup-counter">
      <div className="flex items-center gap-2"><Icon size={16} style={{ color: 'var(--text-muted)' }} /><span className="text-sm font-semibold truncate min-w-0" style={{ color: 'var(--text)' }}>{label}</span></div>
      <div className="flex items-center justify-between gap-3 mt-2">
        <button className="setup-step-btn" onClick={() => setValue(Math.max(0, value - 1))} aria-label={`Fewer ${label}`}>–</button>
        <span className="setup-count-num">{value}</span>
        <button className="setup-step-btn" onClick={() => setValue(value + 1)} aria-label={`More ${label}`}>+</button>
      </div>
    </div>
  );
}

function ToggleLine({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="ca-toggle w-full min-h-[44px]">
      <span className="ca-toggle-label min-w-0">{label}</span>
      <span className={`toggle shrink-0 ${on ? 'on' : ''}`} />
    </button>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="verify-row">
      <span className="verify-row-label min-w-0" style={{ flex: 1 }}>{label}</span>
      <span className="text-sm font-semibold min-w-0 text-right break-words" style={{ color: 'var(--text-muted)' }}>{value}</span>
    </div>
  );
}
