import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Certificate / training / registration expiry tracking.
 * Simple optional store — older data without certificates is unaffected.
 */

export type CertificateCategory = 'supplier' | 'training' | 'registration' | 'other';

export interface Certificate {
  id: string;
  name: string;
  category: CertificateCategory;
  /** Person or supplier it belongs to (optional). */
  holder?: string;
  expiryDate: string; // yyyy-MM-dd
}

export const CATEGORY_LABELS: Record<CertificateCategory, string> = {
  supplier: 'Supplier certificate',
  training: 'Staff training',
  registration: 'Venue registration',
  other: 'Other',
};

export type ExpiryState = 'expired' | 'due-soon' | 'ok';

export interface ExpiryInfo {
  cert: Certificate;
  state: ExpiryState;
  daysLeft: number; // negative when expired
  message: string;
}

/** Whole days from today to expiryDate (negative = already expired). */
export function daysUntil(expiryDate: string, today: string): number {
  const ms = Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function expiryInfo(cert: Certificate, today: string): ExpiryInfo {
  const daysLeft = daysUntil(cert.expiryDate, today);
  const label = cert.holder ? `${cert.name} (${cert.holder})` : cert.name;
  if (daysLeft < 0) {
    return {
      cert, state: 'expired', daysLeft,
      message: `${label} expired ${Math.abs(daysLeft)} day${daysLeft === -1 ? '' : 's'} ago (${cert.expiryDate}). Renew it before your next verification.`,
    };
  }
  if (daysLeft <= 30) {
    return {
      cert, state: 'due-soon', daysLeft,
      message: daysLeft === 0
        ? `${label} expires today (${cert.expiryDate}).`
        : `${label} expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${cert.expiryDate}).`,
    };
  }
  return { cert, state: 'ok', daysLeft, message: `${label} valid until ${cert.expiryDate}.` };
}

/** Expired + due-within-30-days, most urgent first. */
export function expiryAlerts(certs: Certificate[], today: string): ExpiryInfo[] {
  return certs
    .map((c) => expiryInfo(c, today))
    .filter((i) => i.state !== 'ok')
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export function loadCertificates(): Certificate[] {
  const certs = load<Certificate[]>(STORAGE_KEYS.certificates, []);
  return Array.isArray(certs) ? certs.filter((c) => c && c.name && c.expiryDate) : [];
}

export function saveCertificates(certs: Certificate[]): void {
  save(STORAGE_KEYS.certificates, certs);
}
