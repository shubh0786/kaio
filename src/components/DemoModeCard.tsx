import { useState } from 'react';
import { Beaker, CalendarX2, Download, LogOut, Play, Trash2 } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { gatherBackupData } from '../lib/backup';
import { KAIO_SCHEMA_VERSION, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { clearTodaysRecords, enterDemoMode, exitDemoMode, fullReset, isDemoVenueActive } from '../lib/demoMode';
import { displayPhoto } from '../lib/kaioPhotos';

/**
 * Demo venue / reset card — Settings only, for trials and training.
 * Demo snapshots real data and restores it exactly on exit; clear-today
 * only removes today's records; full reset requires a backup download
 * plus typing RESET. Every destructive path reloads so no screen keeps
 * showing stale in-memory data.
 */
export default function DemoModeCard({ onGuided }: { onGuided?: () => void }) {
  const [demoActive] = useState(() => isDemoVenueActive());
  const [confirmClear, setConfirmClear] = useState(false);
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const [resetText, setResetText] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reloadTo = (view: string) => {
    window.location.hash = `#/app/${view}`;
    window.location.reload();
  };

  const startDemo = () => {
    setError('');
    try {
      enterDemoMode();
      reloadTo('guided');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Demo mode could not be started. Nothing was changed.');
    }
  };

  const exitDemo = () => {
    setError('');
    try {
      exitDemoMode();
      reloadTo('today');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Your real data could not be restored yet. Your snapshot is still saved.');
    }
  };

  const clearToday = () => {
    setError('');
    try {
      const { removed } = clearTodaysRecords();
      setNotice(removed === 0
        ? 'No records dated today were found — checks are already due.'
        : `Removed ${removed} record${removed === 1 ? '' : 's'} dated today. Guided checks are due again.`);
      setConfirmClear(false);
      setTimeout(() => reloadTo('guided'), 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Today’s records could not be cleared.');
    }
  };

  const downloadBackup = () => {
    const data = gatherBackupData();
    const meta = {
      _backup: {
        app: 'Kaio',
        version: '1.0.0',
        schemaVersion: KAIO_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        keyCount: Object.keys(data).length,
      },
      ...data,
    };
    const blob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaio-backup-before-reset-${new Date().toISOString().slice(0, 16).replace('T', '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    saveStr(STORAGE_KEYS.lastBackupAt, new Date().toISOString());
    setBackedUp(true);
  };

  const doFullReset = () => {
    fullReset();
    window.location.hash = '#/app/today';
    window.location.reload();
  };

  return (
    <Card size="lg">
      <div className="relative overflow-hidden rounded-2xl mb-3" style={{ aspectRatio: '21 / 9' }}>
        <img src={displayPhoto.src} alt={displayPhoto.alt} loading="lazy" decoding="async"
          className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 50%, rgba(6, 42, 52, 0.55))' }} />
        <span className="absolute bottom-2 left-3 text-[11px] font-bold tracking-[0.14em] uppercase text-white">Demo venue</span>
      </div>
      <div className="flex items-center gap-3 mb-3">
        <span className="record-card-icon" style={{ background: 'rgba(139,92,246,0.12)', color: 'var(--kaio-purple)' }}>
          <Beaker size={18} />
        </span>
        <div className="flex-1">
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
            Demo venue (for trials)
            {demoActive && <span className="status-badge badge-warn ml-2">DEMO</span>}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {demoActive
              ? 'You are in the demo venue. Your real data is snapshotted and will be restored exactly when you exit.'
              : 'Try Kaio with a sample demo venue — your real data is snapshotted first and restored exactly on exit.'}
          </p>
        </div>
      </div>

      {error && <p className="text-sm mb-3" style={{ color: 'var(--danger, #dc2626)' }}>{error}</p>}
      {notice && <p className="text-sm mb-3" style={{ color: 'var(--text)' }}>{notice}</p>}

      <div className="space-y-2">
        {demoActive ? (
          <>
            {onGuided && <Button block icon={Play} onClick={onGuided}>Open demo guided checks</Button>}
            <Button block variant="secondary" icon={LogOut} onClick={exitDemo}>
              Exit demo — restore my real data
            </Button>
          </>
        ) : (
          <Button block icon={Play} onClick={startDemo}>
            Try demo venue (checks due now)
          </Button>
        )}

        {!confirmClear ? (
          <Button block variant="secondary" icon={CalendarX2} onClick={() => setConfirmClear(true)}>
            Clear today’s records only
          </Button>
        ) : (
          <div className="rounded-lg p-3" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2" style={{ color: 'var(--text)' }}>
              Remove records dated today only? Units, staff, setup and earlier records stay.
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setConfirmClear(false)}>Cancel</Button>
              <Button onClick={clearToday}>Yes, clear today</Button>
            </div>
          </div>
        )}

        {resetStep === 0 && (
          <Button block variant="secondary" icon={Trash2} onClick={() => setResetStep(1)}>
            Full reset…
          </Button>
        )}
        {resetStep === 1 && (
          <div className="rounded-lg p-3" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2" style={{ color: 'var(--text)' }}>
              Full reset deletes <strong>all</strong> Kaio data on this device. Download a backup first — you can restore it later in Settings.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={Download} onClick={downloadBackup}>
                {backedUp ? 'Backup downloaded ✓' : 'Download backup first'}
              </Button>
              <Button disabled={!backedUp} onClick={() => setResetStep(2)}>Continue</Button>
              <Button variant="secondary" onClick={() => setResetStep(0)}>Cancel</Button>
            </div>
          </div>
        )}
        {resetStep === 2 && (
          <div className="rounded-lg p-3" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2" style={{ color: 'var(--text)' }}>
              Type <strong>RESET</strong> to permanently clear all Kaio data on this device.
            </p>
            <input
              value={resetText}
              onChange={(e) => setResetText(e.target.value)}
              placeholder="RESET"
              className="kinput mb-2"
              autoComplete="off"
            />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => { setResetStep(0); setResetText(''); }}>Cancel</Button>
              <Button disabled={resetText !== 'RESET'} onClick={doFullReset}>Delete everything</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
