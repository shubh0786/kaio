import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import {
  formatStorageBytes,
  getPersistedState,
  getStorageEstimate,
  localStorageUsageBytes,
  requestPersistentStorage,
  summariseStorage,
  type StorageSummary,
} from '../lib/storageMeter';

/**
 * Settings storage meter: how full this device's Kaio storage is,
 * whether the browser has agreed to protect it from automatic
 * clean-up, and a backup prompt before it fills (audit §2). Records
 * live only on this device until cloud sync exists, so this is the
 * early-warning surface for quota loss.
 */
async function loadSummary(): Promise<StorageSummary> {
  const [estimate, persisted] = await Promise.all([
    getStorageEstimate(),
    getPersistedState(),
  ]);
  return summariseStorage({
    usage: estimate.usage,
    quota: estimate.quota,
    localBytes: localStorageUsageBytes(),
    persisted,
  });
}

export default function StorageMeterCard({ onBackup }: { onBackup: () => void }) {
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [requestMsg, setRequestMsg] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const next = await loadSummary();
    if (mounted.current) setSummary(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSummary().then((next) => {
      if (!cancelled) setSummary(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const protect = async () => {
    setRequesting(true);
    setRequestMsg('');
    const result = await requestPersistentStorage();
    if (!mounted.current) return;
    setRequesting(false);
    setRequestMsg(
      result.persisted
        ? 'Protected — this browser will not clear Kaio records to free up space.'
        : result.supported
          ? 'The browser did not grant protection. Installing Kaio to the home screen and using it regularly usually helps; keep downloading backups either way.'
          : 'This browser does not offer storage protection. Keep downloading backups so records survive a browser clean-up.',
    );
    void refresh();
  };

  const percent = summary?.percent ?? null;
  const barColour =
    summary?.level === 'critical'
      ? '#ef4444'
      : summary?.level === 'warning'
        ? '#f59e0b'
        : 'var(--navy)';

  return (
    <Card size="lg" className="min-w-0 max-w-full">
      <div className="flex items-center gap-3 mb-3 min-w-0">
        <span
          className="record-card-icon shrink-0"
          style={{ background: 'rgba(22,163,74,0.12)', color: 'var(--navy)' }}
        >
          <HardDrive size={20} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>
            Device storage
          </p>
          <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            Records are stored on this device only
          </p>
        </div>
      </div>

      {summary === null ? (
        <p className="text-sm" role="status" style={{ color: 'var(--text-muted)' }}>
          Checking storage…
        </p>
      ) : (
        <>
          <div
            role="meter"
            aria-label="Device storage used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent === null ? undefined : Math.round(percent)}
            aria-valuetext={
              percent === null
                ? 'Storage quota not reported by this browser'
                : `${percent}% of available storage used`
            }
            className="w-full overflow-hidden rounded-full"
            style={{ height: 10, background: 'var(--bg-alt, var(--border))' }}
          >
            <div
              style={{
                height: '100%',
                width: `${percent ?? 0}%`,
                minWidth: percent !== null && percent > 0 ? 6 : 0,
                background: barColour,
                borderRadius: 999,
                transition: 'width 0.3s ease',
              }}
            />
          </div>

          <p className="text-sm mt-2 break-words leading-snug" style={{ color: 'var(--text)' }}>
            {summary.quotaBytes !== null ? (
              <>
                {formatStorageBytes(summary.usageBytes)} of{' '}
                {formatStorageBytes(summary.quotaBytes)} used
                {percent !== null ? ` (${percent}%)` : ''}
              </>
            ) : (
              'This browser did not report a storage quota.'
            )}
          </p>
          <p className="text-xs mt-1 break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            Kaio records on this device: {formatStorageBytes(summary.localBytes)}
            {summary.localPercent !== null
              ? ` — about ${summary.localPercent}% of the roughly 5 MB most browsers allow for records like these.`
              : '.'}{' '}
            Photos and certificate evidence use the most space.
          </p>

          <p className="text-xs mt-2 flex items-start gap-1.5 break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheck size={14} className="shrink-0 mt-0.5" aria-hidden />
            <span>
              {summary.persisted === true
                ? 'Protected from automatic browser clean-up.'
                : summary.persisted === false
                  ? 'Not protected yet — the browser may clear records if the device runs low on space.'
                  : 'Storage protection is not available in this browser.'}
            </span>
          </p>

          {summary.needsBackupPrompt && (
            <div className="mt-3 min-w-0 break-words">
              <AlertBanner
                variant="warning"
                icon={AlertTriangle}
                title={
                  summary.level === 'critical'
                    ? 'Storage nearly full'
                    : 'Storage filling up'
                }
              >
                Download a backup now, then free up space on this device.
                New records may stop saving once storage is full.
                <span className="block mt-2">
                  <Button size="md" icon={Download} onClick={onBackup}>
                    Backup now
                  </Button>
                </span>
              </AlertBanner>
            </div>
          )}

          {requestMsg && (
            <p className="text-xs mt-3 break-words leading-snug" role="status" style={{ color: 'var(--text-muted)' }}>
              {requestMsg}
            </p>
          )}

          <div className="flex flex-col gap-2 mt-4 min-w-0">
            {summary.persisted !== true && (
              <Button
                block
                size="md"
                icon={ShieldCheck}
                disabled={requesting}
                onClick={() => void protect()}
                className="max-w-full whitespace-normal break-words [&>svg]:shrink-0"
              >
                {requesting ? 'Asking browser…' : 'Protect records on this device'}
              </Button>
            )}
            <Button
              block
              variant="secondary"
              size="md"
              icon={RefreshCw}
              onClick={() => void refresh()}
              className="max-w-full whitespace-normal break-words [&>svg]:shrink-0"
            >
              Refresh storage check
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
