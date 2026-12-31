import { useState, useRef, useEffect } from 'react';
import { Download, Upload, X, CheckCircle2, AlertTriangle, Lock } from 'lucide-react';
import { format } from 'date-fns';
import { KAIO_SCHEMA_VERSION, loadStr, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import {
  assertBackupFileSize,
  BACKUP_PIN_EXCLUSION_NOTE,
  gatherBackupData,
  parseBackupJsonText,
  previewBackup,
  restoreBackup,
  type BackupPreview,
} from '../lib/backup';
import { hasManagerPin, loadStaffMode, verifyManagerPin } from '../lib/staffMode';
import { staffRestricted } from '../lib/roles';
import { MANAGER_PIN_SCOPE, getPinLockoutRemainingMs, pinLockoutMessage } from '../lib/pinAuth';
import { isDemoVenueActive } from '../lib/demoMode';
import { toast } from '../lib/toast';
import { expireAllPendingDeletes } from '../lib/undoDelete';
import { useSheetA11y } from './useSheetA11y';

/** A parsed + previewed backup waiting on the overwrite confirmation. */
interface PendingRestore {
  data: unknown;
  fileName: string;
  preview: BackupPreview;
}

type GateAction = 'download' | 'restore';

const SENSITIVE_FILE_WARNING =
  'This file contains personal data — staff contact details, sickness records and ' +
  'customer complaint names — as well as your compliance records. Store it somewhere ' +
  'private and only share it with people you trust. PINs are not included; they must ' +
  'be re-set after restoring on a new device.';

export default function GlobalExport({ recorder, onClose }: { recorder: string; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [statusMsg, setStatusMsg, ] = useState('');
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  // Manager-PIN (or explicit-confirm) gate, per action. Restore is gated
  // before the file picker opens; the preview + overwrite confirm follow.
  const [gate, setGate] = useState<GateAction | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [lockoutMs, setLockoutMs] = useState(() => getPinLockoutRemainingMs(MANAGER_PIN_SCOPE));
  // Escape steps back through the PIN gate / restore preview before
  // closing the whole sheet.
  const sheetProps = useSheetA11y(true, () => {
    if (gate) { setGate(null); setPin(''); setPinError(''); }
    else if (pendingRestore) setPendingRestore(null);
    else onClose();
  });
  const managerPinSet = hasManagerPin();
  const demoActive = isDemoVenueActive();

  // Tick the PIN lockout countdown down while the gate is open.
  useEffect(() => {
    if (!gate || !managerPinSet) return;
    const tick = () => setLockoutMs(getPinLockoutRemainingMs(MANAGER_PIN_SCOPE));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [gate, managerPinSet]);

  const fail = (msg: string) => {
    setStatus('error');
    setStatusMsg(msg);
    toast.error(msg);
  };

  const downloadBackup = () => {
    try {
      const data = gatherBackupData();
      const meta = {
        _backup: {
          app: 'Kaio',
          version: '1.0.0',
          schemaVersion: KAIO_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          exportedBy: recorder || 'Unknown',
          keyCount: Object.keys(data).length,
          excludes: ['staff PINs', 'manager PIN', 'PIN settings', 'staff mode', 'demo mode'],
          note: BACKUP_PIN_EXCLUSION_NOTE,
          ...(demoActive ? { demoData: true } : {}),
        },
        ...data,
      };
      const blob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kaio-${demoActive ? 'demo-' : ''}full-backup-${format(new Date(), 'yyyy-MM-dd-HHmm')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      saveStr(STORAGE_KEYS.lastBackupAt, new Date().toISOString());
      toast.success('Full backup downloaded');
    } catch {
      toast.error('The backup could not be downloaded. Nothing was changed.');
    }
  };

  const runGatedAction = (action: GateAction) => {
    setGate(null);
    setPin('');
    setPinError('');
    if (action === 'download') downloadBackup();
    else fileRef.current?.click();
  };

  const submitGate = async () => {
    if (!gate) return;
    if (!managerPinSet) {
      // No manager PIN set: the gate panel itself is the explicit confirm.
      runGatedAction(gate);
      return;
    }
    if (lockoutMs > 0) return;
    if (await verifyManagerPin(pin)) {
      runGatedAction(gate);
    } else {
      const remaining = getPinLockoutRemainingMs(MANAGER_PIN_SCOPE);
      setLockoutMs(remaining);
      setPinError(remaining > 0 ? pinLockoutMessage(remaining) : 'Wrong PIN — try again.');
      setPin('');
    }
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file after an error
    if (!file) return;
    setStatus('idle');
    setStatusMsg('');
    setPendingRestore(null);
    try { assertBackupFileSize(file); } catch (error) { fail(error instanceof Error ? error.message : 'Backup file is too large. Nothing was changed.'); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = ev.target?.result;
        if (typeof raw !== 'string') throw new Error('Invalid backup file: it could not be read. Nothing was changed.');
        // Size cap re-checked before parse (defence in depth); arrays and
        // foreign-app files are rejected by preview/validate below.
        const data: unknown = parseBackupJsonText(raw);
        // Validate + preview before asking: an invalid file errors here and
        // never reaches the overwrite confirmation. Nothing is written yet.
        const preview = previewBackup(data, {
          currentBusinessName: loadStr(STORAGE_KEYS.venueTitle) || null,
          currentStaffMode: loadStaffMode(),
        });
        setPendingRestore({ data, fileName: file.name, preview });
      } catch (error) {
        fail(error instanceof Error ? error.message : 'Invalid backup file. Please select a valid Kaio backup JSON.');
      }
    };
    reader.onerror = () => {
      fail('That file could not be read. Nothing was changed.');
    };
    reader.readAsText(file);
  };

  const confirmRestore = () => {
    if (!pendingRestore || demoActive) return;
    const { data } = pendingRestore;
    setPendingRestore(null);
    try {
      // Finalise any undoable deletes first so a stale Undo cannot
      // resurrect a record into the restored data set.
      expireAllPendingDeletes();
      const { restored, ignored, notices } = restoreBackup(data, { restoredBy: recorder });
      const msg =
        `Restored ${restored} Kaio data entr${restored !== 1 ? 'ies' : 'y'} successfully.` +
        (ignored > 0 ? ` Ignored ${ignored} entr${ignored !== 1 ? 'ies' : 'y'}.` : '') +
        (notices.length > 0 ? ` ${notices.join(' ')}` : '');
      setStatus('success');
      setStatusMsg(msg);
      toast.success('Backup restored');
      setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Invalid backup file. Please select a valid Kaio backup JSON.');
    }
  };

  // Defence in depth: App never opens this in staff mode, but if it is
  // ever mounted there, backup/restore stay manager-only.
  if (staffRestricted()) {
    return (
      <div className="fixed inset-0 flex items-end md:items-center justify-center z-50 no-print"
        style={{ background: 'var(--overlay)', backdropFilter: 'blur(16px)', animation: 'fadeIn 0.2s ease' }}
        onClick={onClose}>
        <div className="rounded-t-3xl md:rounded-2xl p-6 w-full md:max-w-sm shadow-2xl"
          {...sheetProps} aria-label="Manager only"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', animation: 'slideUp 0.3s cubic-bezier(0.32, 0.72, 0, 1)' }}
          onClick={e => e.stopPropagation()}>
          <h2 className="text-lg font-bold mb-3" style={{ color: 'var(--navy)' }}>
            <Lock size={18} className="inline mr-2" />Manager only
          </h2>
          <p className="text-sm mb-5" style={{ color: 'var(--text-muted)' }}>
            Backup and restore are manager actions. Ask a manager to exit Staff mode first.
          </p>
          <button onClick={onClose} className="w-full min-h-[44px] px-4 text-sm font-semibold rounded-xl btn-outline">
            Close
          </button>
        </div>
      </div>
    );
  }

  const preview = pendingRestore?.preview;
  const exportedAtLabel = preview?.exportedAt
    ? Number.isNaN(Date.parse(preview.exportedAt))
      ? preview.exportedAt
      : format(new Date(preview.exportedAt), 'd MMM yyyy, h:mm a')
    : null;

  return (
    <div className="fixed inset-0 flex items-end md:items-center justify-center z-50 no-print"
      style={{ background: 'var(--overlay)', backdropFilter: 'blur(16px)', animation: 'fadeIn 0.2s ease' }}
      onClick={onClose}>
      <div className="rounded-t-3xl md:rounded-2xl p-6 w-full md:max-w-sm shadow-2xl max-h-[90vh] overflow-y-auto"
        {...sheetProps} aria-label="Global backup"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', animation: 'slideUp 0.3s cubic-bezier(0.32, 0.72, 0, 1)' }}
        onClick={e => e.stopPropagation()}>
        <div className="w-12 h-1.5 rounded-full mx-auto mb-4 md:hidden" style={{ background: 'var(--sheet-handle)' }} />

        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold" style={{ color: 'var(--navy)' }}>
            <Download size={18} className="inline mr-2" />Global Backup
          </h2>
          <button onClick={onClose} className="p-2 rounded-xl" style={{ color: 'var(--text-faint)' }} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
          Export or restore all your Kaio data — temperatures, diary, cleaning, staff, and everything else — in a single file.
        </p>

        <div className="rounded-xl p-3 mb-5" role="note"
          style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.4)' }}>
          <p className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
            <AlertTriangle size={14} className="inline mr-1" />Keep this file private
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{SENSITIVE_FILE_WARNING}</p>
          {demoActive && (
            <p className="text-xs mt-2 font-semibold" style={{ color: 'var(--text)' }}>
              Demo mode is on: a backup downloaded now contains demo data, not your real records.
              Restore is disabled in demo — exit demo first to restore your real data.
            </p>
          )}
        </div>

        <div className="space-y-3 mb-5">
          <button onClick={() => { setGate('download'); setPin(''); setPinError(''); }}
            className="w-full flex items-center justify-center gap-2 min-h-[44px] py-3 rounded-xl font-bold text-sm btn-primary">
            <Download size={16} /> Download Full Backup (JSON)
          </button>

          <button onClick={() => { setGate('restore'); setPin(''); setPinError(''); }}
            disabled={demoActive}
            className="w-full flex items-center justify-center gap-2 min-h-[44px] py-3 rounded-xl font-bold text-sm btn-outline"
            style={demoActive ? { opacity: 0.5 } : undefined}>
            <Upload size={16} /> Restore from Backup{demoActive ? ' (disabled in demo)' : ''}
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleRestore} className="hidden" aria-label="Select backup file" />
        </div>

        {gate && (
          <div
            role="alertdialog"
            aria-labelledby="global-backup-gate-title"
            className="rounded-xl p-4 mb-4"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
          >
            <p id="global-backup-gate-title" className="text-sm font-bold mb-1" style={{ color: 'var(--text)' }}>
              <Lock size={15} className="inline mr-1" />
              {gate === 'download' ? 'Download backup?' : 'Restore from a backup file?'}
            </p>
            <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
              {gate === 'download'
                ? SENSITIVE_FILE_WARNING
                : 'Restoring replaces the records on this device with the file you choose. ' +
                  'You will see what is in the file before anything is overwritten. ' +
                  'PINs, staff mode and this device’s audit trail will not change.'}
            </p>
            {managerPinSet ? (
              <>
                <p className="text-sm mb-2" style={{ color: 'var(--text-muted)' }}>
                  Enter the manager PIN to continue.
                </p>
                <input
                  className="kinput w-full text-center"
                  style={{ fontSize: 22, letterSpacing: 8 }}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  placeholder="••••"
                  aria-label="Manager PIN"
                  value={pin}
                  onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setPinError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void submitGate(); }}
                />
                {lockoutMs > 0 ? (
                  <p className="text-sm mt-2" role="alert" style={{ color: '#ef4444' }}>
                    {pinLockoutMessage(lockoutMs)}
                  </p>
                ) : pinError && <p className="text-sm mt-2" style={{ color: '#ef4444' }}>{pinError}</p>}
              </>
            ) : (
              <p className="text-sm mb-1" style={{ color: 'var(--text-muted)' }}>
                No manager PIN is set, so anyone with this device can do this.
                Set one in Settings → Staff mode to protect backups.
              </p>
            )}
            <div className="flex gap-2 mt-3">
              <button
                onClick={() => { setGate(null); setPin(''); setPinError(''); }}
                className="flex-1 min-h-[44px] px-4 text-sm font-semibold rounded-xl btn-outline"
              >
                Cancel
              </button>
              <button
                onClick={() => void submitGate()}
                disabled={managerPinSet && (pin.length !== 4 || lockoutMs > 0)}
                autoFocus={!managerPinSet}
                className="flex-1 min-h-[44px] px-4 text-sm font-bold rounded-xl btn-primary"
              >
                {managerPinSet
                  ? gate === 'download' ? 'Unlock & download' : 'Unlock & choose file'
                  : gate === 'download' ? 'I understand — download' : 'I understand — choose file'}
              </button>
            </div>
          </div>
        )}

        {pendingRestore && preview && (
          <div
            role="alertdialog"
            aria-labelledby="global-restore-confirm-title"
            aria-describedby="global-restore-confirm-body"
            className="rounded-xl p-4 mb-4"
            style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)' }}
          >
            <p id="global-restore-confirm-title" className="text-sm font-bold mb-1" style={{ color: 'var(--text)' }}>
              Replace all current Kaio data?
            </p>
            <div id="global-restore-confirm-body" className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
              <p className="mb-2">
                “{pendingRestore.fileName}”
                {preview.exportedBy || exportedAtLabel
                  ? <> — exported{preview.exportedBy ? <> by <strong>{preview.exportedBy}</strong></> : ''}
                      {exportedAtLabel ? <> on {exportedAtLabel}</> : ''}</>
                  : ' — no exporter or date recorded in the file'}
                . It contains {preview.entryCount} Kaio data
                entr{preview.entryCount !== 1 ? 'ies' : 'y'}
                {preview.ignored > 0
                  ? ` (${preview.ignored} entr${preview.ignored !== 1 ? 'ies' : 'y'} will be ignored)`
                  : ''}
                .
              </p>
              <p className="mb-2">
                Business in file: <strong>{preview.businessNameInFile ?? 'not recorded'}</strong>
                {' · '}On this device: <strong>{preview.currentBusinessName ?? 'not set'}</strong>
              </p>
              {preview.categories.length > 0 && (
                <ul className="mb-2 list-disc pl-5">
                  {preview.categories.map((c) => (
                    <li key={c.label}>{c.label}: {c.records} record{c.records !== 1 ? 's' : ''}</li>
                  ))}
                </ul>
              )}
              <ul className="mb-2 list-disc pl-5">
                {preview.sensitiveChanges.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
              <p>
                Restoring overwrites the records currently on this device and reloads the app.
                This cannot be undone — download a backup first if you might need the current data.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setPendingRestore(null)}
                autoFocus
                className="flex-1 min-h-[44px] px-4 text-sm font-semibold rounded-xl btn-outline"
              >
                Cancel
              </button>
              <button
                onClick={confirmRestore}
                disabled={demoActive}
                className="flex-1 min-h-[44px] px-4 text-sm font-bold rounded-xl text-white"
                style={{ background: 'var(--kaio-red, #dc2626)', ...(demoActive ? { opacity: 0.5 } : {}) }}
              >
                Restore and overwrite
              </button>
            </div>
          </div>
        )}

        {status === 'success' && (
          <div className="flex items-center gap-2 p-3 rounded-xl mb-4" style={{ background: 'rgba(34,197,94,0.1)' }}>
            <CheckCircle2 size={18} className="text-green-500 shrink-0" />
            <p className="text-sm font-semibold text-green-600">{statusMsg}</p>
          </div>
        )}
        {status === 'error' && (
          <div className="flex items-center gap-2 p-3 rounded-xl mb-4" style={{ background: 'rgba(239,68,68,0.1)' }}>
            <AlertTriangle size={18} className="text-red-500 shrink-0" />
            <p className="text-sm font-semibold text-red-500">{statusMsg}</p>
          </div>
        )}

        <div className="card rounded-xl p-3 mb-4">
          <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--text-muted)' }}>What's included</p>
          <p className="text-xs" style={{ color: 'var(--text-faint)' }}>
            Temperature logs, daily diary, cleaning records, staff & training (including sickness
            records and staff contact details), suppliers & deliveries, complaints (including
            customer names), incidents, 4-week reviews, and all settings. Staff and manager PINs
            are never included.
          </p>
        </div>

        <p className="text-xs text-center mb-4" style={{ color: 'var(--text-faint)' }}>
          Restoring a backup will overwrite your current records and reload the app.
          PINs, staff mode and the audit trail on this device are kept.
        </p>

        <button onClick={onClose} className="w-full min-h-[44px] px-4 text-sm font-semibold rounded-xl" style={{ color: 'var(--text-muted)' }}>
          Close
        </button>
      </div>
    </div>
  );
}
