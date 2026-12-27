import { useState } from 'react';
import { Beaker, CalendarX2, Download, LogOut, Play, Trash2 } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { BACKUP_PIN_EXCLUSION_NOTE, gatherBackupData } from '../lib/backup';
import { KAIO_SCHEMA_VERSION, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { clearTodaysRecords, enterDemoMode, exitDemoMode, fullReset, hasDemoSnapshot, isDemoVenueActive } from '../lib/demoMode';
import { displayPhoto } from '../lib/kaioPhotos';
import { toast } from '../lib/toast';
import { expireAllPendingDeletes } from '../lib/undoDelete';
import { managerPinState, verifyManagerPin } from '../lib/staffMode';
import {
  getPinLockoutRemainingMs, isValidPin, MANAGER_PIN_SCOPE, pinLockoutMessage,
} from '../lib/pinAuth';

/**
 * Demo venue / reset card — Settings only, for trials and training.
 * Demo snapshots real data and restores it exactly on exit; clear-today
 * only removes today's records (audit history kept, tombstone added);
 * full reset requires a backup download plus typing RESET and is hidden
 * while a demo snapshot exists. Exit is offered whenever a snapshot
 * exists, even if a restore during demo orphaned it (H5). Every
 * destructive path reloads so no screen keeps showing stale data.
 */
export default function DemoModeCard({ onGuided }: { onGuided?: () => void }) {
  const [demoActive] = useState(() => isDemoVenueActive());
  // Snapshot existence is the source of truth (H5): a snapshot orphaned
  // by a restore during demo still holds the only copy of the real
  // data, so Exit is offered and reset/enter stay blocked until it is
  // restored, even though the demo flag/venue name no longer say demo.
  const [snapshotExists] = useState(() => hasDemoSnapshot());
  const orphanedSnapshot = snapshotExists && !demoActive;
  const [confirmClear, setConfirmClear] = useState(false);
  // M1: clear-today is manager-PIN gated when a manager PIN is set;
  // an unreadable manager PIN blocks it outright (M5 fail closed).
  const [managerPin] = useState(() => managerPinState());
  const [clearPinDraft, setClearPinDraft] = useState('');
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
      // Finalise undoable deletes so a stale Undo cannot write a real
      // record into the demo data (or vice versa on exit).
      expireAllPendingDeletes();
      enterDemoMode();
      reloadTo('guided');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Demo mode could not be started. Nothing was changed.';
      setError(msg);
      toast.error(msg);
    }
  };

  const exitDemo = () => {
    setError('');
    try {
      expireAllPendingDeletes();
      exitDemoMode();
      reloadTo('today');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Your real data could not be restored yet. Your snapshot is still saved.';
      setError(msg);
      toast.error(msg);
    }
  };

  const clearToday = async () => {
    setError('');
    try {
      let managerPinVerified = false;
      if (managerPin === 'unreadable') {
        throw new Error('Clear-today was not done: the manager PIN on this device could not be read, so it cannot be checked. Change or remove the manager PIN in Settings, then try again. Nothing was changed.');
      }
      if (managerPin === 'set') {
        if (!isValidPin(clearPinDraft) || !(await verifyManagerPin(clearPinDraft))) {
          const remaining = getPinLockoutRemainingMs(MANAGER_PIN_SCOPE);
          setClearPinDraft('');
          throw new Error(remaining > 0
            ? pinLockoutMessage(remaining)
            : 'Wrong manager PIN — today’s records were not cleared.');
        }
        managerPinVerified = true;
        setClearPinDraft('');
      }
      expireAllPendingDeletes();
      const { removed, tombstoneSaved } = clearTodaysRecords(new Date(), { managerPinVerified });
      const msg = removed === 0
        ? 'No records dated today were found — checks are already due.'
        : `Removed ${removed} record${removed === 1 ? '' : 's'} dated today. Guided checks are due again.` +
          (tombstoneSaved ? '' : ' Warning: the audit note about this clear could not be saved (device storage may be full).');
      setNotice(msg);
      if (removed > 0 && !tombstoneSaved) toast.error(msg);
      else toast.success(msg);
      setConfirmClear(false);
      setTimeout(() => reloadTo('guided'), 900);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Today’s records could not be cleared.';
      setError(msg);
      toast.error(msg);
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
        note: BACKUP_PIN_EXCLUSION_NOTE,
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
    toast.success('Backup downloaded');
  };

  const doFullReset = () => {
    setError('');
    try {
      expireAllPendingDeletes();
      // Lib refuses while a demo snapshot exists (H5) — surface that
      // instead of reloading as if the reset happened.
      fullReset();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Full reset was not done. Nothing was changed.';
      setError(msg);
      toast.error(msg);
      setResetStep(0);
      setResetText('');
      return;
    }
    window.location.hash = '#/app/today';
    window.location.reload();
  };

  return (
    <Card size="lg" className="min-w-0 max-w-full">
      <div className="relative overflow-hidden rounded-2xl mb-3 max-w-full" style={{ aspectRatio: '21 / 9' }}>
        <img src={displayPhoto.src} alt={displayPhoto.alt} loading="lazy" decoding="async"
          className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 50%, rgba(6, 42, 52, 0.55))' }} />
        <span className="absolute bottom-2 left-3 right-3 text-[11px] font-bold tracking-[0.14em] uppercase text-white break-words leading-tight">Demo venue</span>
      </div>
      <div className="flex items-center gap-3 mb-3 min-w-0">
        <span className="record-card-icon shrink-0" style={{ background: 'rgba(139,92,246,0.12)', color: 'var(--kaio-purple)' }}>
          <Beaker size={18} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>
            Demo venue (for trials)
            {snapshotExists && <span className="status-badge badge-warn ml-2 max-w-full whitespace-normal! align-middle">DEMO</span>}
          </p>
          <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            {demoActive
              ? 'You are in the demo venue. Your real data is snapshotted and will be restored exactly when you exit.'
              : orphanedSnapshot
                ? 'A snapshot of your real data is saved on this device, but demo mode is not on (this can happen after restoring a backup during demo). Exit demo to restore your real data — demo and full reset stay blocked until you do.'
                : 'Try Kaio with a sample demo venue — your real data is snapshotted first and restored exactly on exit.'}
          </p>
        </div>
      </div>

      {error && <p className="text-sm mb-3 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--danger, #dc2626)' }}>{error}</p>}
      {notice && <p className="text-sm mb-3 break-words" style={{ color: 'var(--text)' }}>{notice}</p>}

      <div className="space-y-2 min-w-0">
        {snapshotExists ? (
          <>
            {demoActive && onGuided && <Button block icon={Play} onClick={onGuided} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">Open demo guided checks</Button>}
            <Button block variant="secondary" icon={LogOut} onClick={exitDemo} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">
              Exit demo — restore my real data
            </Button>
          </>
        ) : (
          <Button block icon={Play} onClick={startDemo} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">
            Try demo venue (checks due now)
          </Button>
        )}

        {!confirmClear ? (
          <Button block variant="secondary" icon={CalendarX2} onClick={() => setConfirmClear(true)} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">
            Clear today’s records only
          </Button>
        ) : (
          <div className="rounded-lg p-3 min-w-0" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2 break-words" style={{ color: 'var(--text)' }}>
              Remove records dated today only? Units, staff, setup and earlier records stay. Audit history is kept — a note about the clear is added to it.
            </p>
            {managerPin === 'set' && (
              <>
                <p className="text-sm mb-2 break-words" style={{ color: 'var(--text-muted)' }}>
                  Enter the manager PIN to clear today’s records.
                </p>
                <input
                  value={clearPinDraft}
                  onChange={(e) => setClearPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Manager PIN"
                  aria-label="Manager PIN to clear today’s records"
                  className="kinput mb-2 min-w-0 max-w-full"
                  inputMode="numeric"
                  type="password"
                  autoComplete="off"
                />
              </>
            )}
            {managerPin === 'unreadable' && (
              <p className="text-sm mb-2 break-words" style={{ color: 'var(--danger, #dc2626)' }}>
                The manager PIN on this device could not be read, so clear-today is blocked. Change or remove the manager PIN in Settings, then try again.
              </p>
            )}
            <div className="flex flex-col min-[430px]:flex-row flex-wrap gap-2 min-w-0">
              <Button variant="secondary" onClick={() => { setConfirmClear(false); setClearPinDraft(''); }} className="flex-1 min-w-0 max-w-full whitespace-normal break-words">Cancel</Button>
              <Button
                disabled={managerPin === 'unreadable' || (managerPin === 'set' && !isValidPin(clearPinDraft))}
                onClick={() => void clearToday()}
                className="flex-1 min-w-0 max-w-full whitespace-normal break-words"
              >
                Yes, clear today
              </Button>
            </div>
          </div>
        )}

        {/* Full reset hidden while a demo snapshot exists (H5): the
            pre-reset backup would contain demo data, and resetting
            would destroy the snapshotted real data. Lib refuses too. */}
        {snapshotExists ? (
          <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            Full reset is unavailable while your real data is snapshotted for demo. Exit demo first to restore it.
          </p>
        ) : resetStep === 0 && (
          <Button block variant="secondary" icon={Trash2} onClick={() => setResetStep(1)} className="max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">
            Full reset…
          </Button>
        )}
        {resetStep === 1 && (
          <div className="rounded-lg p-3 min-w-0" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2 break-words" style={{ color: 'var(--text)' }}>
              Full reset deletes <strong>all</strong> Kaio data on this device. Download a backup first — you can restore it later in Settings.
            </p>
            <p className="text-sm mb-2 break-words" style={{ color: 'var(--text-muted)' }}>
              Keep the backup file private — it contains staff and customer details. {BACKUP_PIN_EXCLUSION_NOTE}
            </p>
            <div className="flex flex-wrap gap-2 min-w-0">
              <Button variant="secondary" icon={Download} onClick={downloadBackup} className="flex-1 min-w-0 max-w-full whitespace-normal break-words leading-snug [&>svg]:shrink-0">
                {backedUp ? 'Backup downloaded ✓' : 'Download backup first'}
              </Button>
              <Button disabled={!backedUp} onClick={() => setResetStep(2)} className="flex-1 min-w-0 max-w-full whitespace-normal break-words">Continue</Button>
              <Button variant="secondary" onClick={() => setResetStep(0)} className="flex-1 min-w-0 max-w-full whitespace-normal break-words">Cancel</Button>
            </div>
          </div>
        )}
        {resetStep === 2 && (
          <div className="rounded-lg p-3 min-w-0" style={{ border: '1px solid var(--border)' }}>
            <p className="text-sm mb-2 break-words" style={{ color: 'var(--text)' }}>
              Type <strong>RESET</strong> to permanently clear all Kaio data on this device.
            </p>
            <input
              value={resetText}
              onChange={(e) => setResetText(e.target.value)}
              placeholder="RESET"
              className="kinput mb-2 min-w-0 max-w-full"
              autoComplete="off"
            />
            <div className="flex flex-col min-[430px]:flex-row flex-wrap gap-2 min-w-0">
              <Button variant="secondary" onClick={() => { setResetStep(0); setResetText(''); }} className="flex-1 min-w-0 max-w-full whitespace-normal break-words">Cancel</Button>
              <Button disabled={resetText !== 'RESET'} onClick={doFullReset} className="flex-1 min-w-0 max-w-full whitespace-normal break-words">Delete everything</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
