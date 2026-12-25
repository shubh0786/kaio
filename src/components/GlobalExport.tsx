import { useState, useRef } from 'react';
import { Download, Upload, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import { KAIO_SCHEMA_VERSION, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import { gatherBackupData, restoreBackup, validateBackup } from '../lib/backup';
import { toast } from '../lib/toast';
import { expireAllPendingDeletes } from '../lib/undoDelete';

/** A parsed + validated backup waiting on the overwrite confirmation. */
interface PendingRestore {
  data: unknown;
  fileName: string;
  entryCount: number;
  ignored: number;
}

export default function GlobalExport({ recorder, onClose }: { recorder: string; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [statusMsg, setStatusMsg] = useState('');
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);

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
        },
        ...data,
      };
      const blob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kaio-full-backup-${format(new Date(), 'yyyy-MM-dd-HHmm')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      saveStr(STORAGE_KEYS.lastBackupAt, new Date().toISOString());
      toast.success('Full backup downloaded');
    } catch {
      toast.error('The backup could not be downloaded. Nothing was changed.');
    }
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file after an error
    if (!file) return;
    setStatus('idle');
    setStatusMsg('');
    setPendingRestore(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = ev.target?.result;
        if (typeof raw !== 'string') throw new Error('Invalid backup file: it could not be read. Nothing was changed.');
        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch {
          throw new Error('Invalid backup file: it is not a valid Kaio backup JSON. Nothing was changed.');
        }
        // Validate before asking: an invalid file errors here and never
        // reaches the overwrite confirmation. Nothing is written yet.
        const { entries, ignored } = validateBackup(data);
        setPendingRestore({ data, fileName: file.name, entryCount: entries.length, ignored });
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
    if (!pendingRestore) return;
    const { data } = pendingRestore;
    setPendingRestore(null);
    try {
      // Finalise any undoable deletes first so a stale Undo cannot
      // resurrect a record into the restored data set.
      expireAllPendingDeletes();
      const { restored, ignored } = restoreBackup(data);
      const msg =
        `Restored ${restored} Kaio data entr${restored !== 1 ? 'ies' : 'y'} successfully.` +
        (ignored > 0 ? ` Ignored ${ignored} non-Kaio entr${ignored !== 1 ? 'ies' : 'y'}.` : '');
      setStatus('success');
      setStatusMsg(msg);
      toast.success(msg);
      setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Invalid backup file. Please select a valid Kaio backup JSON.');
    }
  };

  return (
    <div className="fixed inset-0 flex items-end md:items-center justify-center z-50 no-print"
      style={{ background: 'var(--overlay)', backdropFilter: 'blur(16px)', animation: 'fadeIn 0.2s ease' }}
      onClick={onClose}>
      <div className="rounded-t-3xl md:rounded-2xl p-6 w-full md:max-w-sm shadow-2xl max-h-[90vh] overflow-y-auto"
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

        <p className="text-sm mb-5" style={{ color: 'var(--text-muted)' }}>
          Export or restore all your Kaio data — temperatures, diary, cleaning, staff, and everything else — in a single file.
        </p>

        <div className="space-y-3 mb-5">
          <button onClick={downloadBackup}
            className="w-full flex items-center justify-center gap-2 min-h-[44px] py-3 rounded-xl font-bold text-sm btn-primary">
            <Download size={16} /> Download Full Backup (JSON)
          </button>

          <button onClick={() => fileRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 min-h-[44px] py-3 rounded-xl font-bold text-sm btn-outline">
            <Upload size={16} /> Restore from Backup
          </button>
          <input ref={fileRef} type="file" accept=".json" onChange={handleRestore} className="hidden" aria-label="Select backup file" />
        </div>

        {pendingRestore && (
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
            <p id="global-restore-confirm-body" className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
              “{pendingRestore.fileName}” contains {pendingRestore.entryCount} Kaio data
              entr{pendingRestore.entryCount !== 1 ? 'ies' : 'y'}
              {pendingRestore.ignored > 0
                ? ` (${pendingRestore.ignored} non-Kaio entr${pendingRestore.ignored !== 1 ? 'ies' : 'y'} will be ignored)`
                : ''}
              . Restoring overwrites everything currently on this device and reloads the app.
              This cannot be undone — download a backup first if you might need the current data.
            </p>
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
                className="flex-1 min-h-[44px] px-4 text-sm font-bold rounded-xl text-white"
                style={{ background: 'var(--kaio-red, #dc2626)' }}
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
            Temperature logs, daily diary, cleaning records, staff & training, suppliers & deliveries, complaints, incidents, 4-week reviews, and all settings.
          </p>
        </div>

        <p className="text-xs text-center mb-4" style={{ color: 'var(--text-faint)' }}>
          Restoring a backup will overwrite your current data and reload the app.
        </p>

        <button onClick={onClose} className="w-full min-h-[44px] px-4 text-sm font-semibold rounded-xl" style={{ color: 'var(--text-muted)' }}>
          Close
        </button>
      </div>
    </div>
  );
}
