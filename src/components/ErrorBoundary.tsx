import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BACKUP_PIN_EXCLUSION_NOTE, gatherBackupData } from '../lib/backup';
import { staffRestricted } from '../lib/roles';
import { KAIO_SCHEMA_VERSION, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';

/**
 * Root error boundary: a render crash (or a failed lazy chunk after an
 * update) shows a recovery screen instead of a blank page. Records live in
 * localStorage and are untouched by a render error, so the screen offers a
 * reload and a full backup download before anything else is tried.
 */
interface ErrorBoundaryState {
  error: Error | null;
  backupError: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, backupError: '' };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // No error-reporting service yet; keep the details in the console for
    // anyone supporting the café, without showing a stack trace to staff.
    console.error('Kaio crashed:', error, info.componentStack);
  }

  private downloadBackup = () => {
    try {
      const data = gatherBackupData();
      const payload = {
        _backup: {
          app: 'Kaio',
          version: '1.0.0',
          schemaVersion: KAIO_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          exportedBy: 'Kaio recovery screen',
          keyCount: Object.keys(data).length,
          excludes: ['staff PINs', 'manager PIN', 'PIN settings', 'staff mode', 'demo mode'],
          note: BACKUP_PIN_EXCLUSION_NOTE,
        },
        ...data,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
      a.href = url;
      a.download = `kaio-full-backup-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      saveStr(STORAGE_KEYS.lastBackupAt, new Date().toISOString());
      this.setState({ backupError: '' });
    } catch {
      this.setState({
        backupError: 'The backup could not be created on this device. Try reloading Kaio first.',
      });
    }
  };

  render() {
    if (!this.state.error) return this.props.children;
    // Backup download is a manager action: in staff mode the recovery
    // screen offers reload only (the backup itself never contains PINs).
    let staffMode = true; // fail closed: backup is manager-only
    try { staffMode = staffRestricted(); } catch { staffMode = true; }

    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--bg, #F6F8FB)',
          color: 'var(--text, #0F172A)',
          fontFamily: "'Poppins', system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          role="alert"
          style={{
            width: '100%',
            maxWidth: 440,
            background: 'var(--bg-card, #FFFFFF)',
            border: '1px solid var(--border, #E2E8F0)',
            borderRadius: 24,
            padding: 28,
            textAlign: 'center',
            boxShadow: '0 18px 48px rgba(15, 23, 42, 0.12)',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: 56,
              height: 56,
              margin: '0 auto 16px',
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              background: 'var(--kaio-primary-soft, #dceee8)',
              color: 'var(--navy, #0a5e5e)',
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            !
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>Kaio hit a snag</h1>
          <p style={{ margin: '0 0 20px', fontSize: 15, lineHeight: 1.55, color: 'var(--text-muted, #55677C)' }}>
            Your records are saved on this device and have not been changed.
            Reload Kaio to keep going — or download a backup first, just in case.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              width: '100%',
              minHeight: 52,
              border: 0,
              borderRadius: 16,
              background: 'var(--navy, #0a5e5e)',
              color: 'var(--btn-primary-text, #FFFFFF)',
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
              marginBottom: 10,
            }}
          >
            Reload Kaio
          </button>
          {staffMode ? (
            <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.55, color: 'var(--text-muted, #55677C)' }}>
              If reloading does not help, get help — downloading a
              backup is a manager action.
            </p>
          ) : (
            <>
          <p style={{ margin: '0 0 10px', fontSize: 13, lineHeight: 1.5, color: 'var(--text-muted, #55677C)' }}>
            A backup file contains personal data — staff contact details, sickness
            records and customer complaint names. Keep it private. PINs are not
            included and must be re-set on a new device.
          </p>
          <button
            type="button"
            onClick={this.downloadBackup}
            style={{
              width: '100%',
              minHeight: 52,
              borderRadius: 16,
              background: 'transparent',
              border: '1px solid var(--border, #E2E8F0)',
              color: 'var(--text, #0F172A)',
              fontSize: 15,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Download backup (JSON)
          </button>
            </>
          )}
          {this.state.backupError && (
            <p style={{ margin: '14px 0 0', fontSize: 14, color: '#dc2626' }}>{this.state.backupError}</p>
          )}
        </div>
      </main>
    );
  }
}
