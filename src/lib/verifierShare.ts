import type { VerificationPack } from './verificationPack';

/**
 * Verifier share link — a read-only snapshot of a verification pack summary
 * encoded in the URL hash (#/verifier-view?pack=<base64url>), so it works on
 * any phone with no account and no cloud. Only the SUMMARY travels in the
 * link (business, period, per-section counts, missing/closed days,
 * corrective/overdue totals) — never the full record detail tables, which
 * stay in the PDF pack. That keeps links short enough for a scannable QR
 * and avoids putting record-level detail (names, complaints) in a URL.
 *
 * Honesty rules: the snapshot is frozen at generation time (not live), and
 * anyone holding the link can read it — the UI must say both. Oversized
 * payloads are reported via assessShareLink, never silently truncated
 * (missing-day list is capped, with the true total carried separately).
 */

export interface VerifierShareSection {
  label: string;
  count: number;
  detail?: string;
}

export interface VerifierShareSummary {
  version: 1;
  business: string;
  from: string; // yyyy-MM-dd
  to: string; // yyyy-MM-dd
  generatedAt: string; // ISO datetime
  totalRecords: number;
  correctiveActions: number;
  reviewsOverdue: number;
  auditEntries: number;
  sections: VerifierShareSection[];
  /** Capped list for display; missingDaysTotal is the true count. */
  missingDays: string[];
  missingDaysTotal: number;
  closedDaysTotal: number;
}

export const MAX_MISSING_DAYS_IN_LINK = 31;
/** Above this the QR is dense — print large or prefer the copyable link. */
export const QR_DENSE_CHARS = 1200;
/** Above this, don't offer a QR at all; the link itself still works. */
export const QR_MAX_CHARS = 2400;

export function summarisePack(
  pack: VerificationPack,
  generatedAt: Date = new Date(),
): VerifierShareSummary {
  return {
    version: 1,
    business: pack.business,
    from: pack.from,
    to: pack.to,
    generatedAt: generatedAt.toISOString(),
    totalRecords: pack.totalRecords,
    correctiveActions: pack.correctiveActions,
    reviewsOverdue: pack.reviewsOverdue,
    auditEntries: pack.auditEntries.length,
    sections: pack.sections.map((s) => ({
      label: s.label,
      count: s.count,
      ...(s.detail ? { detail: s.detail } : {}),
    })),
    missingDays: pack.missingDays.slice(0, MAX_MISSING_DAYS_IN_LINK),
    missingDaysTotal: pack.missingDays.length,
    closedDaysTotal: pack.closedDays.length,
  };
}

/* Compact wire shape (short keys keep the QR scannable). */
interface Wire {
  v: 1;
  b: string;
  f: string;
  t: string;
  g: string;
  tot: number;
  cor: number;
  ovd: number;
  aud: number;
  sec: [string, number, string?][];
  miss: string[];
  missTot: number;
  closed: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array | null {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function encodeVerifierSummary(summary: VerifierShareSummary): string {
  const wire: Wire = {
    v: 1,
    b: summary.business,
    f: summary.from,
    t: summary.to,
    g: summary.generatedAt,
    tot: summary.totalRecords,
    cor: summary.correctiveActions,
    ovd: summary.reviewsOverdue,
    aud: summary.auditEntries,
    sec: summary.sections.map((s) =>
      s.detail ? [s.label, s.count, s.detail] : [s.label, s.count],
    ),
    miss: summary.missingDays.slice(0, MAX_MISSING_DAYS_IN_LINK),
    missTot: summary.missingDaysTotal,
    closed: summary.closedDaysTotal,
  };
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(wire)));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Decode a payload from a share link. Returns null on anything malformed. */
export function decodeVerifierSummary(payload: string): VerifierShareSummary | null {
  if (!isStr(payload)) return null;
  let text = payload.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  if (!text || !/^[A-Za-z0-9_-]+={0,2}$/.test(text)) return null;
  const bytes = base64UrlToBytes(text);
  if (!bytes) return null;
  let wire: unknown;
  try {
    wire = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!wire || typeof wire !== 'object') return null;
  const w = wire as Partial<Wire>;
  if (w.v !== 1 || !isStr(w.b) || !isStr(w.f) || !isStr(w.t) || !isStr(w.g)) return null;
  if (![w.tot, w.cor, w.ovd, w.aud, w.missTot, w.closed].every(isNum)) return null;
  if (!Array.isArray(w.sec) || !Array.isArray(w.miss)) return null;
  const sections: VerifierShareSection[] = [];
  for (const row of w.sec) {
    if (!Array.isArray(row) || !isStr(row[0]) || !isNum(row[1])) return null;
    sections.push({
      label: row[0],
      count: row[1],
      ...(isStr(row[2]) && row[2] ? { detail: row[2] } : {}),
    });
  }
  if (!w.miss.every(isStr)) return null;
  return {
    version: 1,
    business: w.b,
    from: w.f,
    to: w.t,
    generatedAt: w.g,
    totalRecords: w.tot as number,
    correctiveActions: w.cor as number,
    reviewsOverdue: w.ovd as number,
    auditEntries: w.aud as number,
    sections,
    missingDays: w.miss,
    missingDaysTotal: w.missTot as number,
    closedDaysTotal: w.closed as number,
  };
}

/** Full shareable URL for a summary, based on the current page origin/path. */
export function buildVerifierShareUrl(
  summary: VerifierShareSummary,
  base?: string,
): string {
  const root =
    base ??
    (typeof window === 'undefined'
      ? ''
      : `${window.location.origin}${window.location.pathname}`);
  return `${root}#/verifier-view?pack=${encodeVerifierSummary(summary)}`;
}

/** Summary carried in a #/verifier-view hash, or null. */
export function verifierSummaryFromHash(hash: string): VerifierShareSummary | null {
  const queryStart = hash.indexOf('?');
  let payload = '';
  if (queryStart >= 0) {
    const params = new URLSearchParams(hash.slice(queryStart + 1));
    payload = params.get('pack') ?? params.get('p') ?? '';
  }
  if (!payload) {
    const m = hash.match(/verifier-view\/([A-Za-z0-9_-]+={0,2})/);
    if (m) payload = m[1];
  }
  return payload ? decodeVerifierSummary(payload) : null;
}

export interface ShareLinkAssessment {
  chars: number;
  /** 'ok' scannable, 'dense' print large, 'too-long' link-only. */
  qr: 'ok' | 'dense' | 'too-long';
  caveat: string;
}

export function assessShareLink(url: string): ShareLinkAssessment {
  const chars = url.length;
  if (chars > QR_MAX_CHARS) {
    return {
      chars,
      qr: 'too-long',
      caveat:
        'This link is too long for a reliable QR code, so no QR is shown. Copy the link and send it to your verifier instead — it opens the same read-only summary. For full record detail, generate the Verification Pack PDF.',
    };
  }
  if (chars > QR_DENSE_CHARS) {
    return {
      chars,
      qr: 'dense',
      caveat:
        'This is a dense QR code — print it large and test-scan it, or share the copyable link instead.',
    };
  }
  return { chars, qr: 'ok', caveat: '' };
}
