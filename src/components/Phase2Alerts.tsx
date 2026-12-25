import { useState } from 'react';
import { format } from 'date-fns';
import { TrendingUp, Award, Plus, Trash2 } from 'lucide-react';
import { load } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { analyseTrends } from '../lib/trends';
import {
  CATEGORY_LABELS,
  expiryAlerts,
  expiryInfo,
  loadCertificates,
  saveCertificates,
  type Certificate,
  type CertificateCategory,
} from '../lib/expiry';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import { AlertBanner } from './ui/AlertBanner';

const todayStr = () => format(new Date(), 'yyyy-MM-dd');

/** Trend warnings + expiry alerts for the Today screen. Renders nothing when all clear. */
export function TodayAlerts() {
  const today = todayStr();
  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const records = load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, []);
  const trends = analyseTrends(units, records, today);
  const expiries = expiryAlerts(loadCertificates(), today);
  if (!trends.length && !expiries.length) return null;

  return (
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
  );
}

/** Certificate/training/registration expiry manager for the Verify screen. */
export function CertificatesCard() {
  const [certs, setCerts] = useState<Certificate[]>(loadCertificates);
  const [name, setName] = useState('');
  const [holder, setHolder] = useState('');
  const [category, setCategory] = useState<CertificateCategory>('supplier');
  const [expiryDate, setExpiryDate] = useState('');
  const today = todayStr();

  const persist = (next: Certificate[]) => {
    setCerts(next);
    saveCertificates(next);
  };

  const add = () => {
    if (!name.trim() || !expiryDate) return;
    persist([
      ...certs,
      {
        id: `cert-${Date.now()}`,
        name: name.trim(),
        holder: holder.trim() || undefined,
        category,
        expiryDate,
      },
    ]);
    setName('');
    setHolder('');
    setExpiryDate('');
  };

  const sorted = [...certs].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  return (
    <Card size="lg" className="mb-4">
      <div className="flex items-center gap-2 mb-1">
        <Award size={18} style={{ color: 'var(--navy)' }} />
        <SectionTitle>Certificates &amp; expiry dates</SectionTitle>
      </div>
      <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
        Track supplier certificates, staff training and venue registration. Kaio warns 30 days before expiry, here and on Today.
      </p>

      {sorted.length === 0 ? (
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>No certificates recorded yet.</p>
      ) : (
        <div className="space-y-2 mb-3">
          {sorted.map((cert) => {
            const info = expiryInfo(cert, today);
            const color = info.state === 'expired' ? '#ef4444' : info.state === 'due-soon' ? '#f59e0b' : '#22c55e';
            return (
              <div key={cert.id} className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    {cert.name}{cert.holder ? ` · ${cert.holder}` : ''}
                  </p>
                  <p className="text-xs" style={{ color }}>
                    {CATEGORY_LABELS[cert.category]} · {info.message}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${cert.name}`}
                  onClick={() => persist(certs.filter((c) => c.id !== cert.id))}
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
      <Button size="md" icon={Plus} disabled={!name.trim() || !expiryDate} onClick={add}>Add certificate</Button>
    </Card>
  );
}
