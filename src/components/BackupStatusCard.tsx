import { format, formatDistanceToNow, parseISO } from 'date-fns';
import { CloudUpload, Download, Upload, AlertTriangle } from 'lucide-react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import { backupStatus } from '../lib/backupStatus';

export default function BackupStatusCard({
  onBackup,
  onRestore,
}: {
  onBackup: () => void;
  onRestore: () => void;
}) {
  const st = backupStatus();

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
