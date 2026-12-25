import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Certificate / training / registration expiry tracking.
 * Simple optional store — older data without certificates is unaffected.
 */

export type CertificateCategory = 'supplier' | 'training' | 'registration' | 'other';

/**
 * Document evidence attached to a certificate (photo of the paper cert,
 * supplier PDF, training record…). Stored inline as a base64 data URI in
 * localStorage, so it is size-capped and images are compressed first —
 * see fileToEvidence(). It travels with the normal Kaio backup export
 * because certificates live under a kaio- storage key.
 */
export interface CertificateEvidence {
  /** Original file name, for display/download. */
  name: string;
  mimeType: string;
  /** Decoded size in bytes of the stored file (after any compression). */
  size: number;
  /** ISO timestamp when attached. */
  addedAt: string;
  /** base64 data URI: `data:<mime>;base64,…` */
  dataUri: string;
}

export interface Certificate {
  id: string;
  name: string;
  category: CertificateCategory;
  /** Person or supplier it belongs to (optional). */
  holder?: string;
  expiryDate: string; // yyyy-MM-dd
  /** Optional document evidence; absent on certificates saved before this existed. */
  evidence?: CertificateEvidence;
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

/* ------------------------------------------------------------------ */
/* Document evidence                                                   */
/* ------------------------------------------------------------------ */

/**
 * Hard cap on one stored evidence file (decoded bytes). localStorage is
 * typically ~5MB per origin and base64 inflates data by ~33%, so 1.5MB
 * decoded ≈ 2MB of storage — already a large share. Images are compressed
 * well below this (see IMAGE_TARGET_BYTES); the cap mainly gates PDFs.
 */
export const MAX_EVIDENCE_BYTES = 1.5 * 1024 * 1024;

/** Images are re-encoded towards this size so several certs can coexist. */
const IMAGE_TARGET_BYTES = 700 * 1024;
const IMAGE_MAX_DIMENSION = 1600;

/** Types safe to store and re-open. SVG/HTML are excluded on purpose (script risk). */
export const EVIDENCE_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
const EVIDENCE_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf',
]);

export class EvidenceError extends Error {}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageEvidence(evidence: CertificateEvidence): boolean {
  return evidence.mimeType.startsWith('image/');
}

/** Drop malformed/oversized evidence from restored or hand-edited data. */
function sanitizeEvidence(raw: unknown): CertificateEvidence | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Partial<CertificateEvidence>;
  if (
    typeof e.name !== 'string' || typeof e.mimeType !== 'string' ||
    typeof e.dataUri !== 'string' || !EVIDENCE_MIME_TYPES.has(e.mimeType) ||
    !e.dataUri.startsWith(`data:${e.mimeType};base64,`)
  ) return undefined;
  // Decoded size ≈ 3/4 of the base64 payload; reject anything over the cap.
  const approxBytes = Math.floor((e.dataUri.length - e.dataUri.indexOf(',') - 1) * 0.75);
  if (approxBytes > MAX_EVIDENCE_BYTES) return undefined;
  return {
    name: e.name,
    mimeType: e.mimeType,
    size: typeof e.size === 'number' && e.size > 0 ? e.size : approxBytes,
    addedAt: typeof e.addedAt === 'string' ? e.addedAt : '',
    dataUri: e.dataUri,
  };
}

function readAsDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new EvidenceError('Could not read that file. Try again.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Downscale + re-encode an image via canvas, stepping quality (then size)
 * down until it fits the target. Returns null when the browser can't decode
 * the image (e.g. HEIC on some browsers) so the caller can fall back.
 */
async function compressImage(file: File): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    let dimension = IMAGE_MAX_DIMENSION;
    for (let attempt = 0; attempt < 4; attempt++) {
      const scale = Math.min(1, dimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      // White backdrop so transparent PNGs don't turn black as JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.68, 0.52]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= IMAGE_TARGET_BYTES) return blob;
        if (blob && attempt === 3 && quality === 0.52) return blob; // smallest we can get
      }
      dimension = Math.round(dimension * 0.7);
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/**
 * Turn a picked photo/file into storable evidence.
 * Images are compressed; other files must already fit the cap.
 * Throws EvidenceError with a user-ready message.
 */
export async function fileToEvidence(file: File): Promise<CertificateEvidence> {
  const mimeType = file.type.toLowerCase();
  if (!EVIDENCE_MIME_TYPES.has(mimeType)) {
    throw new EvidenceError('Attach a photo (JPEG, PNG, WebP or HEIC) or a PDF.');
  }

  let blob: Blob = file;
  let storedMime = mimeType;
  let name = file.name || 'certificate-evidence';

  if (mimeType.startsWith('image/')) {
    const compressed = await compressImage(file).catch(() => null);
    if (compressed && compressed.size < file.size) {
      blob = compressed;
      storedMime = 'image/jpeg';
      name = name.replace(/\.[^.]+$/, '') + '.jpg';
    }
  }

  if (blob.size > MAX_EVIDENCE_BYTES) {
    throw new EvidenceError(
      mimeType.startsWith('image/')
        ? `That photo is still ${formatBytes(blob.size)} after compression (limit ${formatBytes(MAX_EVIDENCE_BYTES)}). Try a closer crop or a lower-resolution photo.`
        : `That file is ${formatBytes(blob.size)} — the limit is ${formatBytes(MAX_EVIDENCE_BYTES)} so it fits on this device. Attach a smaller PDF or a photo of the certificate.`,
    );
  }

  return {
    name,
    mimeType: storedMime,
    size: blob.size,
    addedAt: new Date().toISOString(),
    dataUri: await readAsDataUri(blob),
  };
}

/**
 * Object URL for viewing/downloading evidence. Browsers often block
 * navigating straight to a data: URI, so decode to a Blob first.
 * Caller must URL.revokeObjectURL() when done.
 */
export function evidenceObjectUrl(evidence: CertificateEvidence): string {
  const base64 = evidence.dataUri.slice(evidence.dataUri.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: evidence.mimeType }));
}

/** Total decoded evidence bytes across certificates (for storage warnings). */
export function totalEvidenceBytes(certs: Certificate[]): number {
  return certs.reduce((sum, c) => sum + (c.evidence?.size ?? 0), 0);
}

export function loadCertificates(): Certificate[] {
  const certs = load<Certificate[]>(STORAGE_KEYS.certificates, []);
  if (!Array.isArray(certs)) return [];
  return certs
    .filter((c) => c && c.name && c.expiryDate)
    .map((c) => ({ ...c, evidence: sanitizeEvidence(c.evidence) }));
}

/**
 * Persist certificates. Returns false instead of throwing when the device
 * storage quota is exceeded (evidence is the usual culprit), so callers can
 * roll back their UI state and show a quota-safe message.
 */
export function saveCertificates(certs: Certificate[]): boolean {
  try {
    // save() reports quota failures via its return value (and may also throw).
    return save(STORAGE_KEYS.certificates, certs) !== false;
  } catch {
    return false;
  }
}

export const CERTIFICATE_QUOTA_MESSAGE =
  'Storage on this device is full, so that was not saved. Remove evidence from an old certificate (or back up and clear space), then try again. Your existing certificates are unchanged.';
