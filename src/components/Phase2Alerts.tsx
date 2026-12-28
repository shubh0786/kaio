import { useRef, useState } from 'react';
import { format } from 'date-fns';
import { TrendingUp, Award, Plus, Trash2, Paperclip, Eye, FileText, X, Download } from 'lucide-react';
import { load } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { analyseTrends } from '../lib/trends';
import {
  CATEGORY_LABELS,
  CERTIFICATE_QUOTA_MESSAGE,
  EVIDENCE_ACCEPT,
  EvidenceError,
  evidenceObjectUrl,
  expiryAlerts,
  expiryInfo,
  fileToEvidence,
  formatBytes,
  isImageEvidence,
  loadCertificates,
  MAX_EVIDENCE_BYTES,
  saveCertificates,
  type Certificate,
  type CertificateCategory,
  type CertificateEvidence,
} from '../lib/expiry';
import { deleteListItemWithUndo, deleteWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff } from '../lib/pinAuth';
import { Card, SectionTitle } from './ui/Card';
import { useSheetA11y } from './useSheetA11y';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';
import { OverdueReminderBanner } from './OverdueReminders';

const todayStr = () => format(new Date(), 'yyyy-MM-dd');

/** Overdue escalation + trend warnings + expiry alerts for the Today screen. */
export function TodayAlerts() {
  const today = todayStr();
  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const trends = analyseTrends(units, records, today);
  const expiries = expiryAlerts(loadCertificates(), today);

  return (
    <div>
      <OverdueReminderBanner />
      {(trends.length > 0 || expiries.length > 0) && (
        <div className="space-y-3 mb-4">
          {trends.map((w) => (
            <AlertBanner
              key={w.unitId}
              variant={w.severity === 'bad' ? 'danger' : 'warning'}
              title={w.severity === 'bad' ? 'Temperature alert' : 'Temperature trend'}
              icon={TrendingUp}
            >
              {w.message}
            </AlertBanner>
          ))}
          {expiries.map((i) => (
            <AlertBanner
              key={i.cert.id}
              variant={i.state === 'expired' ? 'danger' : 'warning'}
              title={i.state === 'expired' ? 'Certificate expired' : 'Certificate expiring soon'}
              icon={Award}
            >
              {i.message}
            </AlertBanner>
          ))}
        </div>
      )}
    </div>
  );
}

const smallBtn =
  'text-xs font-semibold inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border disabled:opacity-50';

/** Certificate/training/registration expiry manager for the Verify screen. */
export function CertificatesCard() {
  const [certs, setCerts] = useState<Certificate[]>(loadCertificates);
  const [name, setName] = useState('');
  const [holder, setHolder] = useState('');
  const [category, setCategory] = useState<CertificateCategory>('supplier');
  const [expiryDate, setExpiryDate] = useState('');
  /** Evidence picked for the not-yet-added certificate in the form below. */
  const [pendingEvidence, setPendingEvidence] = useState<CertificateEvidence | null>(null);
  const [error, setError] = useState('');
  /** Cert id (or 'new') whose evidence is currently being processed. */
  const [busyTarget, setBusyTarget] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Certificate | null>(null);
  const viewerProps = useSheetA11y(viewing?.evidence != null, () => setViewing(null));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<string>('new');
  const today = todayStr();

  /** Save first, update UI only on success — quota failures keep old state. */
  const persist = (next: Certificate[]): boolean => {
    if (!saveCertificates(next)) {
      setError(CERTIFICATE_QUOTA_MESSAGE);
      return false;
    }
    setCerts(next);
    setError('');
    return true;
  };

  const add = () => {
    if (!name.trim() || !expiryDate) return;
    const saved = persist([
      ...certs,
      {
        id: `cert-${Date.now()}`,
        name: name.trim(),
        holder: holder.trim() || undefined,
        category,
        expiryDate,
        evidence: pendingEvidence ?? undefined,
      },
    ]);
    if (!saved) return; // keep the form + evidence so they can retry
    setName('');
    setHolder('');
    setExpiryDate('');
    setPendingEvidence(null);
  };

  const pickEvidence = (target: string) => {
    targetRef.current = target;
    fileInputRef.current?.click();
  };

  const onEvidenceFile = async (file: File | undefined) => {
    if (!file) return;
    const target = targetRef.current;
    setBusyTarget(target);
    try {
      const evidence = await fileToEvidence(file);
      if (target === 'new') {
        setPendingEvidence(evidence);
        setError('');
      } else {
        persist(certs.map((c) => (c.id === target ? { ...c, evidence } : c)));
      }
    } catch (err) {
      setError(err instanceof EvidenceError ? err.message : 'Could not attach that file. Try a photo or PDF.');
    } finally {
      setBusyTarget(null);
    }
  };

  // No recorder prop on this card: audit only when a PIN session names
  // the actor, rather than inventing an identity.
  const deleteCert = (cert: Certificate) => {
    const signOff = pinSessionSignOff();
    deleteListItemWithUndo({
      label: cert.name,
      id: cert.id,
      getItems: loadCertificates,
      persist: (next) => { persist(next); },
      onDelete: (removed) => {
        if (viewing?.id === removed.id) setViewing(null);
        if (signOff) appendAudit(signOff, 'certificates', removed.id, 'delete', `Certificate deleted: ${removed.name}`);
      },
      onUndo: (removed) => {
        if (signOff) appendAudit(signOff, 'certificates', removed.id, 'create', `Certificate restored (undo delete): ${removed.name}`);
      },
    });
  };

  const removeEvidence = (cert: Certificate) => {
    const evidence = cert.evidence;
    if (!evidence) return;
    const signOff = pinSessionSignOff();
    deleteWithUndo({
      label: `Evidence for ${cert.name}`,
      message: `Evidence removed from ${cert.name}`,
      remove: () => {
        if (viewing?.id === cert.id) setViewing(null);
        persist(loadCertificates().map((c) => (c.id === cert.id ? { ...c, evidence: undefined } : c)));
      },
      restore: () => {
        // Put the evidence back only if the certificate itself is still
        // there — an evidence undo must not resurrect a deleted cert.
        persist(loadCertificates().map((c) => (c.id === cert.id ? { ...c, evidence } : c)));
      },
      onDelete: () => {
        if (signOff) appendAudit(signOff, 'certificates', cert.id, 'delete',
          `Evidence removed from ${cert.name}: ${evidence.name}`);
      },
      onUndo: () => {
        if (signOff) appendAudit(signOff, 'certificates', cert.id, 'create',
          `Evidence restored (undo remove) on ${cert.name}: ${evidence.name}`);
      },
    });
  };

  /** Images open in a viewer; PDFs open in a new tab via a blob URL. */
  const openEvidence = (cert: Certificate) => {
    if (!cert.evidence) return;
    if (isImageEvidence(cert.evidence)) {
      setViewing(cert);
      return;
    }
    const url = evidenceObjectUrl(cert.evidence);
    const opened = window.open(url, '_blank', 'noopener');
    if (!opened) {
      // Popup blocked — fall back to downloading the file.
      const a = document.createElement('a');
      a.href = url;
      a.download = cert.evidence.name;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const sorted = [...certs].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  return (
    <Card size="lg" className="mb-4">
      <div className="flex items-center gap-2 mb-1">
        <Award size={18} style={{ color: 'var(--navy)' }} />
        <SectionTitle>Certificates &amp; expiry dates</SectionTitle>
      </div>
      <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
        Track supplier certificates, staff training and venue registration, and attach a photo or PDF
        of each one as evidence for your verifier. Kaio warns 30 days before expiry, here and on Today.
      </p>

      {error && (
        <div
          role="alert"
          className="text-sm rounded-lg px-3 py-2 mb-3"
          style={{ background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' }}
        >
          {error}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={EVIDENCE_ACCEPT}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // allow re-picking the same file
          void onEvidenceFile(file);
        }}
      />

      {sorted.length === 0 ? (
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>No certificates recorded yet.</p>
      ) : (
        <div className="space-y-3 mb-3">
          {sorted.map((cert) => {
            const info = expiryInfo(cert, today);
            const color = info.state === 'expired' ? '#ef4444' : info.state === 'due-soon' ? '#f59e0b' : '#22c55e';
            const evidence = cert.evidence;
            return (
              <div key={cert.id} className="flex items-start gap-3">
                {evidence && isImageEvidence(evidence) ? (
                  <button type="button" onClick={() => openEvidence(cert)} aria-label={`View evidence for ${cert.name}`} className="shrink-0">
                    <img
                      src={evidence.dataUri}
                      alt=""
                      className="w-11 h-11 rounded-lg object-cover border"
                      style={{ borderColor: 'var(--border)' }}
                    />
                  </button>
                ) : evidence ? (
                  <span
                    className="shrink-0 w-11 h-11 rounded-lg border flex items-center justify-center"
                    style={{ borderColor: 'var(--border)', color: 'var(--navy)' }}
                  >
                    <FileText size={20} />
                  </span>
                ) : null}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    {cert.name}{cert.holder ? ` · ${cert.holder}` : ''}
                  </p>
                  <p className="text-xs" style={{ color }}>
                    {CATEGORY_LABELS[cert.category]} · {info.message}
                  </p>
                  {evidence && (
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                      <Paperclip size={12} className="inline -mt-0.5" /> {evidence.name} · {formatBytes(evidence.size)}
                      {evidence.addedAt ? ` · added ${format(new Date(evidence.addedAt), 'd MMM yyyy')}` : ''}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 mt-1.5">
                    {evidence ? (
                      <>
                        <button type="button" className={smallBtn} style={{ borderColor: 'var(--navy)', color: 'var(--navy)' }} onClick={() => openEvidence(cert)}>
                          <Eye size={13} /> View evidence
                        </button>
                        <button
                          type="button" className={smallBtn} disabled={busyTarget === cert.id}
                          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                          onClick={() => pickEvidence(cert.id)}
                        >
                          <Paperclip size={13} /> {busyTarget === cert.id ? 'Attaching…' : 'Replace'}
                        </button>
                        <button
                          type="button" className={smallBtn}
                          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                          onClick={() => removeEvidence(cert)}
                        >
                          <Trash2 size={13} /> Remove evidence
                        </button>
                      </>
                    ) : (
                      <button
                        type="button" className={smallBtn} disabled={busyTarget === cert.id}
                        style={{ borderColor: 'var(--navy)', color: 'var(--navy)' }}
                        onClick={() => pickEvidence(cert.id)}
                      >
                        <Paperclip size={13} /> {busyTarget === cert.id ? 'Attaching…' : 'Attach photo / PDF'}
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${cert.name}`}
                  onClick={() => deleteCert(cert)}
                  style={{ color: 'var(--text-faint)' }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="kfield-label" htmlFor="cert-name">Name</label>
          <input id="cert-name" className="kinput" placeholder="e.g. Food safety cert" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="kfield-label" htmlFor="cert-holder">Holder / supplier</label>
          <input id="cert-holder" className="kinput" placeholder="Optional" value={holder} onChange={(e) => setHolder(e.target.value)} />
        </div>
        <div>
          <label className="kfield-label" htmlFor="cert-category">Type</label>
          <select id="cert-category" className="kinput" value={category} onChange={(e) => setCategory(e.target.value as CertificateCategory)}>
            {(Object.keys(CATEGORY_LABELS) as CertificateCategory[]).map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="kfield-label" htmlFor="cert-expiry">Expiry date</label>
          <input id="cert-expiry" type="date" className="kinput" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </div>
      </div>

      <div className="mb-3">
        {pendingEvidence ? (
          <div className="flex flex-wrap items-center gap-2">
            {isImageEvidence(pendingEvidence) && (
              <img src={pendingEvidence.dataUri} alt="" className="w-9 h-9 rounded-lg object-cover border" style={{ borderColor: 'var(--border)' }} />
            )}
            <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
              {pendingEvidence.name} · {formatBytes(pendingEvidence.size)}
            </span>
            <button type="button" className={smallBtn} style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }} onClick={() => pickEvidence('new')}>
              <Paperclip size={13} /> Replace
            </button>
            <button
              type="button" aria-label="Remove attached evidence" className={smallBtn}
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              onClick={() => setPendingEvidence(null)}
            >
              <X size={13} /> Remove
            </button>
          </div>
        ) : (
          <button
            type="button" className={smallBtn} disabled={busyTarget === 'new'}
            style={{ borderColor: 'var(--navy)', color: 'var(--navy)' }}
            onClick={() => pickEvidence('new')}
          >
            <Paperclip size={13} /> {busyTarget === 'new' ? 'Attaching…' : 'Attach photo / PDF evidence (optional)'}
          </button>
        )}
        <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-faint)' }}>
          Photo or PDF, max {formatBytes(MAX_EVIDENCE_BYTES)}. Photos are compressed automatically.
          Evidence is stored on this device only and included in your Kaio backup.
        </p>
      </div>

      <Button size="md" icon={Plus} disabled={!name.trim() || !expiryDate} onClick={add}>Add certificate</Button>

      {viewing?.evidence && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          style={{ background: 'var(--overlay)' }}
          {...viewerProps}
          aria-label={`Evidence for ${viewing.name}`}
          onClick={() => setViewing(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl p-4 max-h-[90vh] overflow-y-auto"
            style={{ background: 'var(--bg-card)', color: 'var(--text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{viewing.name}</p>
                <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  {viewing.evidence.name} · {formatBytes(viewing.evidence.size)}
                </p>
              </div>
              <button type="button" aria-label="Close evidence viewer" onClick={() => setViewing(null)} style={{ color: 'var(--text-muted)' }}>
                <X size={20} />
              </button>
            </div>
            <img src={viewing.evidence.dataUri} alt={`Certificate evidence for ${viewing.name}`} className="w-full rounded-lg" />
            <div className="flex flex-wrap gap-2 mt-3">
              <a
                className={smallBtn}
                style={{ borderColor: 'var(--navy)', color: 'var(--navy)' }}
                href={viewing.evidence.dataUri}
                download={viewing.evidence.name}
              >
                <Download size={13} /> Download
              </a>
              <button
                type="button" className={smallBtn}
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                onClick={() => removeEvidence(viewing)}
              >
                <Trash2 size={13} /> Remove evidence
              </button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
