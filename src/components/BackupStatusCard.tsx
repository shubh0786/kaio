import { useCallback, useEffect, useRef, useState } from 'react';
import { format, formatDistanceToNow, parseISO } from 'date-fns';
import { CloudUpload, Download, Upload, AlertTriangle, HardDrive, RefreshCw } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import { backupStatus } from '../lib/backupStatus';
import {
  formatStorageBytes, loadStorageSummary, storageHealth, type StorageSummary,
} from '../lib/storageMeter';

export default function BackupStatusCard({
  onBackup,
  onRestore,
}: {
  onBackup: () => void;
  onRestore: () => void;
}) {
  const st = backupStatus();
  // E6 storage health (read-only): same summary as StorageMeterCard,
  // compact here so backup urgency and storage pressure sit together.
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refreshStorage = useCallback(async () => {
    const next = await loadStorageSummary();
    if (mounted.current) setSummary(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadStorageSummary().then((next) => {
      if (!cancelled) setSummary(next);
    });
    return () => { cancelled = true; };
  }, []);

  const health = summary ? storageHealth(summary) : null;
  const barColour = health?.level === 'critical'
    ? '#ef4444'
    : health?.level === 'warning'
      ? '#f59e0b'
      : 'var(--navy)';

  return (
    <Card size="lg" className="min-w-0 max-w-full">
      <div className="flex items-center gap-3 mb-3 min-w-0">
        <span className="record-card-icon shrink-0" style={{ background: 'rgba(14,165,233,0.12)', color: 'var(--kaio-blue)' }}>
          <CloudUpload size={20} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>Backup & data safety</p>
          <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            {st.never
              ? 'Never backed up'
              : st.lastAt
                ? `Last backup ${formatDistanceToNow(parseISO(st.lastAt))} ago`
                : 'No backup yet'}
          </p>
        </div>
      </div>

      {st.never && (
        <div className="mb-3 min-w-0 break-words">
          <AlertBanner variant="warning" title="No backup yet" icon={AlertTriangle}>
            This device holds the sole copy of your records. Back up off-device now — a lost phone or cleared browser can lose records you must keep for at least 4 years.
          </AlertBanner>
        </div>
      )}
      {st.stale && !st.never && (
        <div className="mb-3 min-w-0 break-words">
          <AlertBanner variant="warning" title="Backup recommended" icon={AlertTriangle}>
            It's been over 7 days since your last backup. Until you export one off-device, this device holds the sole copy of newer records.
          </AlertBanner>
        </div>
      )}

      <div className="mb-3 rounded-xl p-3 min-w-0" style={{ border: '1px solid var(--border)' }}>
        <div className="flex items-center gap-2 min-w-0">
          <HardDrive size={16} className="shrink-0" aria-hidden style={{ color: 'var(--text-muted)' }} />
          <p className="text-xs font-semibold flex-1 min-w-0 break-words" style={{ color: 'var(--text)' }}>
            Storage health{health ? `: ${health.label}` : ''}
          </p>
          <button
            type="button"
            onClick={() => void refreshStorage()}
            className="flex items-center gap-1 text-xs font-semibold underline shrink-0"
            style={{ color: 'var(--text-muted)', minHeight: 44 }}
            aria-label="Refresh storage health check"
          >
            <RefreshCw size={13} aria-hidden /> Refresh
          </button>
        </div>
        {summary === null || health === null ? (
          <p className="text-xs mt-1" role="status" style={{ color: 'var(--text-muted)' }}>Checking storage…</p>
        ) : (
          <>
            <div
              role="meter"
              aria-label="Device storage used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={health.worstPercent === null ? undefined : Math.round(health.worstPercent)}
              aria-valuetext={health.worstPercent === null
                ? 'Storage usage not reported by this browser'
                : `${health.worstPercent}% of the tighter storage limit used`}
              className="w-full overflow-hidden rounded-full mt-2"
              style={{ height: 8, background: 'var(--bg-alt, var(--border))' }}
            >
              <div style={{
                height: '100%',
                width: `${health.worstPercent ?? 0}%`,
                minWidth: health.worstPercent !== null && health.worstPercent > 0 ? 6 : 0,
                background: barColour,
                borderRadius: 999,
                transition: 'width 0.3s ease',
              }} />
            </div>
            <p className="text-xs mt-2 break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
              Kaio records on this device: {formatStorageBytes(summary.localBytes)}
              {summary.localPercent !== null
                ? ` — about ${summary.localPercent}% of the roughly 5 MB most browsers allow for records like these.`
                : '.'}
              {summary.quotaBytes !== null
                ? ` Browser storage overall: ${formatStorageBytes(summary.usageBytes)} of ${formatStorageBytes(summary.quotaBytes)}${summary.percent !== null ? ` (${summary.percent}%)` : ''}.`
                : ''}
            </p>
            <p
              className="text-xs mt-1 break-words leading-snug"
              role={health.needsBackupPrompt ? 'alert' : undefined}
              style={{ color: health.needsBackupPrompt ? 'var(--kaio-orange)' : 'var(--text-muted)' }}
            >
              {health.message}
            </p>
          </>
        )}
      </div>

      <div className="flex flex-col gap-2 min-w-0">
        <Button block size="md" icon={Download} onClick={onBackup} className="max-w-full whitespace-normal break-words [&>svg]:shrink-0">Backup now</Button>
        <Button block variant="secondary" size="md" icon={Upload} onClick={onRestore} className="max-w-full whitespace-normal break-words [&>svg]:shrink-0">Restore from file</Button>
      </div>

      {st.lastAt && (
        <p className="text-xs mt-3 break-words" style={{ color: 'var(--text-faint)' }}>
          Last backup: {format(parseISO(st.lastAt), 'd MMM yyyy, h:mm a')}
        </p>
      )}
    </Card>
  );
}
