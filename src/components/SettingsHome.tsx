import { useState, type CSSProperties, type ReactNode } from 'react';
import { Moon, Sun, Info, Store, User, ChevronDown, FlaskConical } from 'lucide-react';
import { loadStr, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import BackupStatusCard from './BackupStatusCard';
import PinSettings from './PinSettings';
import DemoModeCard from './DemoModeCard';
import { RoleSwitcherCard } from './RoleSwitcher';
import type { TestRole } from '../lib/testRole';
import { ClosedDaysCard } from './Phase3Cards';
import { OverdueReminderBanner } from './OverdueReminders';

function Section({ title, index, children }: { title: string; index: number; children: ReactNode }) {
  return (
    <section className="mb-6 motion-reveal" style={{ '--i': index } as CSSProperties}>
      <h2 className="text-base font-semibold tracking-tight mb-3" style={{ color: 'var(--text)' }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function SubHead({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-sm font-semibold mt-5 mb-2 first:mt-0" style={{ color: 'var(--text)' }}>
      {children}
    </h3>
  );
}

export default function SettingsHome({
  recorder,
  updateRecorder,
  dark,
  toggleTheme,
  onBackup,
  onAbout,
  testRole,
  onSwitchRole,
}: {
  recorder: string;
  updateRecorder: (v: string) => void;
  dark: boolean;
  toggleTheme: () => void;
  onBackup: () => void;
  onAbout: () => void;
  testRole: TestRole;
  onSwitchRole: (role: TestRole) => void;
}) {
  const [venue, setVenue] = useLocalState(STORAGE_KEYS.venueTitle, '');
  const [testingOpen, setTestingOpen] = useState(false);

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-5" style={{ color: 'var(--text)' }}>Settings</h1>

      <Section title="Venue" index={0}>
        <Card size="lg">
          <div className="space-y-4">
            <div>
              <label className="kfield-label" htmlFor="settings-venue">Business name</label>
              <div className="flex items-center gap-2">
                <Store size={18} style={{ color: 'var(--text-faint)' }} />
                <input id="settings-venue" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Majestic Cafe" className="kinput" />
              </div>
            </div>
            <div>
              <label className="kfield-label" htmlFor="settings-recorder">Your name (recorder)</label>
              <div className="flex items-center gap-2">
                <User size={18} style={{ color: 'var(--text-faint)' }} />
                <input id="settings-recorder" value={recorder} onChange={(e) => updateRecorder(e.target.value)} placeholder="Who's recording today?" className="kinput" />
              </div>
            </div>
          </div>
        </Card>
      </Section>

      <Section title="Checks & reminders" index={1}>
        <Card size="lg">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Optional reminders on this device when checks are overdue.
          </p>
          <OverdueReminderBanner alwaysShow />
        </Card>
      </Section>

      <Section title="Backup & export" index={2}>
        <BackupStatusCard onBackup={onBackup} onRestore={onBackup} />
      </Section>

      <Section title="Appearance" index={3}>
        <Card size="lg">
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={dark}
            className="motion-tap motion-tap--lg w-full flex items-center gap-3 text-left min-h-[44px]"
          >
            <span className="record-card-icon" style={{ background: 'rgba(20,184,166,0.14)', color: 'var(--navy)' }}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </span>
            <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text)' }}>
              {dark ? 'Light mode' : 'Dark mode'}
            </span>
            <span className="status-badge badge-neutral">{dark ? 'Dark' : 'Light'}</span>
          </button>
        </Card>
      </Section>

      <Section title="Closed days" index={4}>
        <ClosedDaysCard />
      </Section>

      <div className="mb-6">
        <Button block variant="secondary" icon={Info} onClick={onAbout}>About Kaio</Button>
      </div>

      {/* Testing / danger zone — collapsed, last. The header avatar remains
          the quick role switch; everything destructive lives in here. */}
      <section className="motion-reveal" style={{ '--i': 5 } as CSSProperties}>
        <Card size="lg" padded={false} className="overflow-hidden">
          <button
            type="button"
            aria-expanded={testingOpen}
            onClick={() => setTestingOpen((o) => !o)}
            className="motion-tap w-full flex items-center gap-3 px-5 py-4 text-left min-h-[56px]"
          >
            <span
              className="record-card-icon"
              style={{ background: 'rgba(139,92,246,0.14)', color: 'var(--kaio-purple)' }}
            >
              <FlaskConical size={18} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>
                Roles, PINs & testing tools
              </span>
              <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                View-as roles, PIN sign-off, demo venue, clear today, full reset
              </span>
            </span>
            <ChevronDown
              size={18}
              aria-hidden="true"
              className="transition-transform duration-200 motion-reduce:transition-none shrink-0"
              style={{ color: 'var(--text-faint)', transform: testingOpen ? 'rotate(180deg)' : undefined }}
            />
          </button>

          {testingOpen && (
            <div className="px-5 pb-5" style={{ borderTop: '1px solid var(--border)' }}>
              <SubHead>Role PINs — switch roles from the header avatar</SubHead>
              <RoleSwitcherCard role={testRole} onSwitch={onSwitchRole} />

              <SubHead>PIN sign-off</SubHead>
              <PinSettings recorder={recorder} />

              <SubHead>Demo & reset</SubHead>
              <DemoModeCard bare />
            </div>
          )}
        </Card>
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
