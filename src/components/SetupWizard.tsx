import { useMemo, useState } from 'react';
import { Store, Thermometer, CalendarDays, Users, ChefHat, Rocket, Snowflake, Plus, X, ShieldAlert } from 'lucide-react';
import { save, saveStr, load, loadStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import {
  RISK_PRESETS, RISK_PRESET_DRAFT_LABEL, buildEquipmentUnits, buildSetupConfig,
  riskPreset, saveSetupConfig,
  type OpeningDay, type RiskCategory, type SetupProcesses,
} from '../lib/setupConfig';
import type { Unit } from '../temp-log/types';
import { Stepper } from './ui/Stepper';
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
  const [fridges, setFridges] = useState(1);
  const [freezers, setFreezers] = useState(1);
  const [days, setDays] = useState<OpeningDay[]>(() => {
    const saved = load<OpeningDay[]>(STORAGE_KEYS.openingDays, []);
    return saved.length ? DAYS.filter((d) => saved.includes(d)) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  });
  const [staff, setStaff] = useState<string[]>(['']);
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
      units: buildEquipmentUnits(fridges, freezers, displays),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [type, days, cooks, cools, reheats, displays, risk, fridges, freezers],
  );

  const finish = () => {
    // Never overwrite data the user already has: only seed defaults where
    // nothing exists yet, and keep an existing business name if left blank.
    if (business.trim() || !loadStr(STORAGE_KEYS.venueTitle)) {
      saveStr(STORAGE_KEYS.venueTitle, business.trim() || type);
    }
    // Equipment: seed from the answers only where nothing exists yet;
    // generated tasks always reflect the units actually on the device.
    let units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
    if (!units.length) {
      units = buildEquipmentUnits(fridges, freezers, displays);
      save(STORAGE_KEYS.tempUnits, units);
    }
    if (!load<unknown[]>(STORAGE_KEYS.staffList, []).length) {
      // Save staff
      const cleanStaff = staff.map((s) => s.trim()).filter(Boolean);
      save(STORAGE_KEYS.staffList, cleanStaff.map((name, i) => ({
        id: `s-${i}`, name, position: '', startDate: '', email: '', phone: '',
      })));
    }
    // Persist every answer and generate the task configuration Today and
    // Guided checks read: business type, opening days, processes, risk
    // preset, required records and the generated tasks themselves.
    saveSetupConfig(buildSetupConfig({
      businessType: type, openingDays: days, processes, riskCategory: risk, units,
    }));
    saveStr(STORAGE_KEYS.setupComplete, '1');
    onComplete();
  };

  const skip = () => {
    saveStr(STORAGE_KEYS.setupComplete, '1');
    onComplete();
  };

  const canNext = () => {
    if (step === 0) return business.trim().length > 0;
    if (step === 1) return fridges + freezers > 0;
    if (step === 2) return days.length > 0;
    if (step === 3) return staff.some((s) => s.trim().length > 0);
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
                  <button key={d} onClick={() => toggleDay(d)} className={`setup-day w-full sm:w-auto ${days.includes(d) ? 'setup-day-on' : ''}`}>{d}</button>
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
                <div key={i} className="flex gap-2 min-w-0">
                  <input value={s} onChange={(e) => setStaff((p) => p.map((x, j) => (j === i ? e.target.value : x)))} placeholder="Staff name" className="kinput flex-1 min-w-0" />
                  {staff.length > 1 && <button onClick={() => setStaff((p) => p.filter((_, j) => j !== i))} className="kicon-btn shrink-0" aria-label="Remove"><X size={18} /></button>}
                </div>
              ))}
              <Button variant="secondary" icon={Plus} onClick={() => setStaff((p) => [...p, ''])}>Add staff</Button>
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
              <ReviewRow label="Staff" value={`${staff.filter((s) => s.trim()).length} member(s)`} />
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

        <div className="flex gap-2 mt-5 min-w-0">
          {step > 0 && <Button variant="secondary" className="shrink-0" onClick={() => setStep((s) => s - 1)}>Back</Button>}
          {step === 0 && <Button variant="secondary" className="shrink-0" onClick={skip}>Skip setup</Button>}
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
    <button type="button" onClick={() => onChange(!on)} className="ca-toggle w-full">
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
