import { useState, type CSSProperties } from 'react';
import { Moon, Sun, Info, Store, User, Users, ListChecks, ShieldCheck, CloudUpload, ChevronRight, Search } from 'lucide-react';
import { load, loadStr, save, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import BackupStatusCard from './BackupStatusCard';
import StorageMeterCard from './StorageMeterCard';
import PinSettings from './PinSettings';
import { importMajesticSeed, majesticSeedImported, MAJESTIC_SEED } from '../lib/majesticSeed';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import DemoModeCard from './DemoModeCard';
import { StaffModeCard } from './StaffMode';
import { ClosedDaysCard } from './Phase3Cards';
import { Reveal } from './motion';
import ItemIcon, { FL, FlCheckbox, FlPill, useNewDesign } from './ItemIcon';
import {
  FOOD_PROCESS_OPTIONS, OPENING_DAYS, sanitizeFoodProcesses, sanitizeOpeningDays,
  type FoodProcesses, type OpeningDay,
} from '../lib/openingDays';
import { buildSetupConfig, loadSetupConfig, saveSetupConfig, type SetupConfig } from '../lib/setupConfig';
import type { Unit } from '../temp-log/types';

export default function SettingsHome({
  recorder,
  updateRecorder,
  dark,
  toggleTheme,
  onBackup,
  onAbout,
  onEnterStaffMode,
  onVerifier,
}: {
  onVerifier?: () => void;
  recorder: string;
  updateRecorder: (v: string) => void;
  dark: boolean;
  toggleTheme: () => void;
  onBackup: () => void;
  onAbout: () => void;
  onEnterStaffMode: () => void;
}) {
  const [venue, setVenue] = useLocalState(STORAGE_KEYS.venueTitle, '');
  const [seedMsg, setSeedMsg] = useState('');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const show = (...words: string[]) => !q || words.some((w) => w.toLowerCase().includes(q));
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const [seeded, setSeeded] = useState(() => majesticSeedImported());
  // Opening days + food processes (B2): editable after setup, not only in
  // the wizard. With a setup config, edits regenerate required records /
  // generated tasks in the same save so Today/Guided cannot drift; with
  // no config (legacy/seeded venue) only the answers are saved — creating
  // a config here would silently change the task list and review anchor.
  const [setupConfig, setSetupConfig] = useState<SetupConfig | null>(() => loadSetupConfig());
  const [processes, setProcesses] = useState<FoodProcesses>(() =>
    sanitizeFoodProcesses(setupConfig?.processes ?? load(STORAGE_KEYS.setupProcesses, null)));
  const [openingDays, setOpeningDays] = useState<OpeningDay[]>(() =>
    sanitizeOpeningDays(setupConfig?.openingDays ?? load(STORAGE_KEYS.openingDays, [])));
  const [scheduleMsg, setScheduleMsg] = useState('');
  const persistSchedule = (nextProcesses: FoodProcesses, nextDays: OpeningDay[], detail: string) => {
    setProcesses(nextProcesses);
    setOpeningDays(nextDays);
    save(STORAGE_KEYS.setupProcesses, nextProcesses);
    save(STORAGE_KEYS.openingDays, nextDays);
    if (setupConfig) {
      const units = load<Unit[]>(STORAGE_KEYS.tempUnits, [])
        .filter((u) => u && typeof u.id === 'string' && typeof u.name === 'string');
      const rebuilt = buildSetupConfig({
        businessType: setupConfig.businessType,
        openingDays: nextDays,
        processes: nextProcesses,
        riskCategory: setupConfig.riskCategory,
        units,
      }, setupConfig.generatedAt);
      saveSetupConfig(rebuilt);
      setSetupConfig(rebuilt);
      setScheduleMsg('Saved — task list regenerated from these answers.');
    } else {
      setScheduleMsg('Saved — applies when setup generates tasks; existing checks are unchanged until setup is run.');
    }
    appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'settings', 'opening-processes', 'edit', detail);
  };
  const toggleProcess = (key: keyof FoodProcesses) => {
    const next = { ...processes, [key]: !processes[key] };
    persistSchedule(next, openingDays,
      `Food processes updated: cooks ${next.cooks}, cools ${next.cools}, reheats ${next.reheats}, displays ${next.displays}`);
  };
  const toggleOpeningDay = (day: OpeningDay) => {
    // No saved days = legacy open-every-day; start from all seven so
    // turning one off records exactly the remaining trading days.
    const current = openingDays.length ? openingDays : [...OPENING_DAYS];
    const next = OPENING_DAYS.filter((d) => (d === day ? !current.includes(d) : current.includes(d)));
    if (!next.length) {
      setScheduleMsg('Keep at least one opening day — use Closed days for holidays and shutdowns.');
      return;
    }
    persistSchedule(processes, next, `Opening days updated: ${next.join(', ')}`);
  };
  const isNew = useNewDesign();
  const flCardStyle = isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 18, boxShadow: '0 1px 2px rgba(16,20,16,0.04)' } : undefined;

  return (
    <div className="w-full min-w-0 max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-8 md:pb-10">
      {isNew && <p className="fl-label mb-1" style={{ color: FL.limeDeep, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Business &amp; preferences</p>}
      <h1 className={`${isNew ? 'text-[32px] font-bold' : 'text-xl font-semibold'} tracking-tight mb-1 break-words`} style={{ color: isNew ? FL.ink : 'var(--text)' }}>Settings</h1>
      <label className="mock-search mb-5"><Search size={16} aria-hidden="true" /><input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="flex-1 min-w-0 outline-none text-[16px]" style={{ background: 'transparent', border: 'none', boxShadow: 'none', color: 'inherit', minHeight: 44 }} /></label>
      {show("venue","team","pins","tasks","schedules",venue) && <section aria-label="Venue" className="mb-6">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1 mb-2" style={{ color: FL.muted }}>Venue</h2>
        <div className="mock-card overflow-hidden">
          {[
            { icon: Store, label: venue || 'Majestic Whangaparāoa', sub: '', colour: '#007aff', target: 'settings-venue' },
            { icon: Users, label: 'Team & PINs', sub: '', colour: '#34c759', target: 'settings-pins' },
            { icon: ListChecks, label: 'Tasks & schedules', sub: '', colour: '#ff9500', target: 'settings-closed' },
          ].map((r, i) => (
            <button type="button" key={r.label} onClick={() => jump(r.target)} className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left" style={i > 0 ? { borderTop: `0.5px solid ${FL.border}` } : undefined}>
              <span className="grid shrink-0 place-items-center" style={{ width: 30, height: 30, borderRadius: 8, background: r.colour, color: '#fff' }}><r.icon size={17} /></span>
              <span className="flex-1 text-[16px] font-medium" style={{ color: FL.ink }}>{r.label}</span>
              <ChevronRight size={16} style={{ color: FL.muted }} />
            </button>
          ))}
        </div>
      </section>}
      {show("verifier","backup","appearance","dark","light") && <section aria-label="Records" className="mb-6">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1 mb-2" style={{ color: FL.muted }}>Records</h2>
        <div className="mock-card overflow-hidden">
          <button type="button" onClick={onVerifier ?? onBackup} className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left">
            <span className="grid shrink-0 place-items-center" style={{ width: 30, height: 30, borderRadius: 8, background: '#af52de', color: '#fff' }}><ShieldCheck size={17} /></span>
            <span className="flex-1 text-[16px] font-medium" style={{ color: FL.ink }}>Verifier pack</span>
            <ChevronRight size={16} style={{ color: FL.muted }} />
          </button>
          <button type="button" onClick={onBackup} className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left" style={{ borderTop: `0.5px solid ${FL.border}` }}>
            <span className="grid shrink-0 place-items-center" style={{ width: 30, height: 30, borderRadius: 8, background: '#32ade6', color: '#fff' }}><CloudUpload size={17} /></span>
            <span className="flex-1 text-[16px] font-medium" style={{ color: FL.ink }}>Backup &amp; sync</span>
            <span className="text-[15px]" style={{ color: FL.muted }}>{loadStr(STORAGE_KEYS.lastBackupAt) ? 'Backed up' : 'Not yet'}</span>
            <ChevronRight size={16} style={{ color: FL.muted }} />
          </button>
          <button type="button" onClick={toggleTheme} className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left" style={{ borderTop: `0.5px solid ${FL.border}` }}>
            <span className="grid shrink-0 place-items-center" style={{ width: 30, height: 30, borderRadius: 8, background: '#8e8e93', color: '#fff' }}>{dark ? <Sun size={17} /> : <Moon size={17} />}</span>
            <span className="flex-1 text-[16px] font-medium" style={{ color: FL.ink }}>Appearance</span>
            <span className="text-[15px]" style={{ color: FL.muted }}>{dark ? 'Dark' : 'Light'}</span>
            <ChevronRight size={16} style={{ color: FL.muted }} />
          </button>
        </div>
      </section>}

      <section id="settings-venue" className="mb-6 min-w-0 motion-reveal" style={{ '--i': 0 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Business profile</SectionTitle>
        <Card size="lg" className={`${isNew ? 'fl-card' : ''} min-w-0 max-w-full`} style={flCardStyle}>
          <div className="space-y-4 min-w-0">
            <div>
              <label className={`${isNew ? 'fl-label' : 'kfield-label'} break-words`} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : undefined}>Business name</label>
              <div className="flex items-center gap-2.5 min-w-0">
                {isNew ? <ItemIcon icon={Store} /> : <Store size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />}
                <input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Majestic Cafe" className="kinput flex-1 min-w-0" />
              </div>
            </div>
            <div>
              <label className={`${isNew ? 'fl-label' : 'kfield-label'} break-words`} style={isNew ? { color: FL.muted, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' } : undefined}>Your name (recorder)</label>
              <div className="flex items-center gap-2.5 min-w-0">
                {isNew ? <ItemIcon icon={User} /> : <User size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />}
                <input value={recorder} onChange={(e) => updateRecorder(e.target.value)} placeholder="Who's recording today?" className="kinput flex-1 min-w-0" aria-label="Your name (recorder)" />
              </div>
              <p className="text-xs mt-2 break-words" style={{ color: 'var(--text-muted)' }}>
                Shared-device note: this name is editable text, not proof of identity. Use PIN sign-in/sign-off when a record must be attributable to a person.
              </p>
            </div>
          </div>
        </Card>
      </section>

      <Reveal index={1}><StaffModeCard onEnterStaffMode={onEnterStaffMode} /></Reveal>

      <div id="settings-pins"><Reveal index={1}><PinSettings recorder={recorder} /></Reveal></div>

      <section className="mb-6 min-w-0 motion-reveal" style={{ '--i': 1 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Majestic seed data</SectionTitle>
        <Card size="lg" className={`${isNew ? 'fl-card' : ''} min-w-0 max-w-full`} style={flCardStyle}>
          <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
            Venue, team with roles, {MAJESTIC_SEED.suppliers.length} suppliers (with certificate expiry
            dates, so expired/expiring alerts show) and fridge/freezer units
            from Majestic Whangaparāoa ({MAJESTIC_SEED.accountedTasks} of {MAJESTIC_SEED.chompActiveTasks} active
            checks accounted for). Additive only — existing records are never overwritten.
            PINs are not seeded; assign them above.
          </p>
          <Button onClick={() => {
            const r = importMajesticSeed();
            setSeeded(true);
            appendAudit(pinSessionSignOff() ?? unsignedSignOff(recorder), 'settings', 'majestic-seed', 'create',
              `Majestic seed imported: team +${r.teamAdded}, suppliers +${r.suppliersAdded}, units +${r.unitsAdded}, supplier certificates +${r.certificatesAdded}${r.venueSet ? ', venue set' : ''}`);
            setSeedMsg(`Imported: ${r.teamAdded} team, ${r.suppliersAdded} suppliers, ${r.unitsAdded} units, ${r.certificatesAdded} supplier certificates${r.venueSet ? ', venue name set' : ''}. Now assign PINs above.`);
          }}>{seeded ? 'Re-check Majestic seed' : 'Import Majestic seed'}</Button>
          {seedMsg && <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>{seedMsg}</p>}
        </Card>
      </section>

      <section id="settings-closed" className="mb-6 min-w-0 motion-reveal" style={{ '--i': 1 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Closed days</SectionTitle>
        <ClosedDaysCard />
      </section>

      <section id="settings-processes" className="mb-6 min-w-0 motion-reveal" style={{ '--i': 1 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Opening days &amp; food processes</SectionTitle>
        <Card size="lg" className={`${isNew ? 'fl-card' : ''} min-w-0 max-w-full`} style={flCardStyle}>
          <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
            Weekly opening days{openingDays.length ? '' : ' (not set — treated as open every day)'}.
            One-off holidays belong in Closed days above; a day must pass both to count as trading.
          </p>
          <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Opening days">
            {OPENING_DAYS.map((day) => {
              const on = openingDays.length ? openingDays.includes(day) : true;
              return (
                <button key={day} type="button" aria-pressed={on} onClick={() => toggleOpeningDay(day)}
                  className="min-h-[44px] px-4 rounded-full text-sm font-semibold"
                  style={on
                    ? { background: FL.lime, color: FL.onLime, border: `1px solid ${FL.lime}` }
                    : { background: FL.surface, color: FL.muted, border: `1px solid ${FL.border}` }}>
                  {day}
                </button>
              );
            })}
          </div>
          <div className="space-y-2" role="group" aria-label="Food processes">
            {FOOD_PROCESS_OPTIONS.map((opt) => (
              <button key={opt.key} type="button" aria-pressed={processes[opt.key]}
                onClick={() => toggleProcess(opt.key)}
                className="flex w-full items-center gap-3 min-h-[52px] px-3 py-2.5 text-left rounded-2xl"
                style={{ background: processes[opt.key] ? 'var(--fl-pale-soft)' : FL.surface, border: `1px solid ${processes[opt.key] ? FL.lime : FL.border}` }}>
                <FlCheckbox checked={processes[opt.key]} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-medium leading-snug" style={{ color: FL.ink }}>{opt.label}</span>
                  <span className="block text-xs leading-snug" style={{ color: FL.muted }}>{opt.detail}</span>
                </span>
                <FlPill tone={processes[opt.key] ? 'pass' : 'neutral'}>{processes[opt.key] ? 'Yes' : 'No'}</FlPill>
              </button>
            ))}
          </div>
          {scheduleMsg && <p role="status" className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>{scheduleMsg}</p>}
        </Card>
      </section>

      <section className="mb-6 min-w-0 motion-reveal" style={{ '--i': 2 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Backup & restore</SectionTitle>
        <BackupStatusCard onBackup={onBackup} onRestore={onBackup} />
      </section>

      <section className="mb-6 min-w-0 motion-reveal" style={{ '--i': 3 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Device storage</SectionTitle>
        <StorageMeterCard onBackup={onBackup} />
      </section>

      <section className="mb-6 min-w-0 motion-reveal" style={{ '--i': 4 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">App appearance</SectionTitle>
        <Card size="lg" className={`${isNew ? 'fl-card' : ''} min-w-0 max-w-full`} style={flCardStyle}>
          <button onClick={toggleTheme} className="motion-tap motion-tap--lg w-full min-w-0 min-h-[52px] flex items-center gap-3 text-left">
            {isNew ? <ItemIcon icon={dark ? Sun : Moon} /> : (
            <span className="record-card-icon shrink-0" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </span>)}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold break-words leading-snug" style={{ color: isNew ? FL.ink : 'var(--text)' }}>{dark ? 'Light mode' : 'Dark mode'}</p>
              <p className="text-xs break-words leading-snug" style={{ color: isNew ? FL.muted : 'var(--text-muted)' }}>Switch theme</p>
            </div>
            {isNew ? <FlPill tone="neutral">{dark ? 'Dark' : 'Light'}</FlPill> : <span className="status-badge badge-neutral shrink-0">{dark ? 'Dark' : 'Light'}</span>}
          </button>
        </Card>
      </section>

      <section className="mb-6 min-w-0 motion-reveal" style={{ '--i': 5 } as CSSProperties}>
        <SectionTitle className="mb-3 break-words">Demo venue / Reset</SectionTitle>
        <DemoModeCard />
        <div className="mt-3 min-w-0">
          <Button block variant="secondary" icon={Info} onClick={onAbout} className="max-w-full whitespace-normal break-words [&>svg]:shrink-0" style={isNew ? { background: FL.surface, border: `1px solid ${FL.border}`, borderRadius: 999, color: FL.ink, minHeight: 52 } : undefined}>About Kaio</Button>
        </div>
      </section>
    </div>
  );
}

function useLocalState(key: string, initial: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => loadStr(key, initial));
  // Save on change only, so merely opening Settings doesn't rewrite storage.
  const update = (next: string) => { setV(next); saveStr(key, next); };
  return [v, update];
}
