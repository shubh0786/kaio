import { useState, type CSSProperties } from 'react';
import { Moon, Sun, Info, Store, User } from 'lucide-react';
import { loadStr, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import BackupStatusCard from './BackupStatusCard';
import PinSettings from './PinSettings';
import DemoModeCard from './DemoModeCard';
import { RoleSwitcherCard } from './RoleSwitcher';
import type { TestRole } from '../lib/testRole';
import { ClosedDaysCard } from './Phase3Cards';
import { Reveal } from './motion';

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

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-1" style={{ color: 'var(--text)' }}>Settings</h1>
      <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>Business details, data safety, and preferences.</p>

      <section className="mb-6 motion-reveal" style={{ '--i': 0 } as CSSProperties}>
        <SectionTitle className="mb-3">Business profile</SectionTitle>
        <Card size="lg">
          <div className="space-y-4">
            <div>
              <label className="kfield-label">Business name</label>
              <div className="flex items-center gap-2">
                <Store size={18} style={{ color: 'var(--text-faint)' }} />
                <input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Majestic Cafe" className="kinput" />
              </div>
            </div>
            <div>
              <label className="kfield-label">Your name (recorder)</label>
              <div className="flex items-center gap-2">
                <User size={18} style={{ color: 'var(--text-faint)' }} />
                <input value={recorder} onChange={(e) => updateRecorder(e.target.value)} placeholder="Who's recording today?" className="kinput" />
              </div>
            </div>
          </div>
        </Card>
      </section>

      <Reveal index={1}><RoleSwitcherCard role={testRole} onSwitch={onSwitchRole} /></Reveal>

      <Reveal index={1}><PinSettings recorder={recorder} /></Reveal>

      <section className="mb-6 motion-reveal" style={{ '--i': 1 } as CSSProperties}>
        <SectionTitle className="mb-3">Closed days</SectionTitle>
        <ClosedDaysCard />
      </section>

      <section className="mb-6 motion-reveal" style={{ '--i': 2 } as CSSProperties}>
        <SectionTitle className="mb-3">Backup & restore</SectionTitle>
        <BackupStatusCard onBackup={onBackup} onRestore={onBackup} />
      </section>

      <section className="mb-6 motion-reveal" style={{ '--i': 3 } as CSSProperties}>
        <SectionTitle className="mb-3">App appearance</SectionTitle>
        <Card size="lg">
          <button onClick={toggleTheme} className="motion-tap motion-tap--lg w-full flex items-center gap-3 text-left">
            <span className="record-card-icon" style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </span>
            <div className="flex-1">
              <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{dark ? 'Light mode' : 'Dark mode'}</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Switch theme</p>
            </div>
            <span className="status-badge badge-neutral">{dark ? 'Dark' : 'Light'}</span>
          </button>
        </Card>
      </section>

      <section className="mb-6 motion-reveal" style={{ '--i': 4 } as CSSProperties}>
        <SectionTitle className="mb-3">Try demo / Reset for testing</SectionTitle>
        <DemoModeCard />
        <div className="mt-3">
          <Button block variant="secondary" icon={Info} onClick={onAbout}>About Kaio</Button>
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
