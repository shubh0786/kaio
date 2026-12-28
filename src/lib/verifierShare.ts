import type { VerificationPack } from './verificationPack';
import {
  canonicalJson,
  matchPayloadFingerprint,
  signPayloadText,
  verifyPayloadText,
} from './payloadSign';

/**
 * Verifier share link — a read-only snapshot of a verification pack summary
 * encoded in the URL hash (#/verifier-view?pack=<base64url>), so it works on
 * any phone with no account and no cloud. Only the SUMMARY travels in the
 * link (business, period, per-section counts, missing/closed days,
 * corrective/overdue totals) — never the full record detail tables, which
 * stay in the PDF pack. That keeps links short enough for a scannable QR
 * and avoids putting record-level detail (names, complaints) in a URL.
 *
 * Honesty rules (security audit H7/M7): the snapshot is SELF-REPORTED by
 * the venue — Kaio has not independently verified the numbers, and the UI
 * must say so prominently, above the summary. New links are signed with
 * the venue device's key (wire v2): the signature gives tamper-evidence
 * and same-device continuity via the key fingerprint (compare it with
 * the fingerprint in the verification PDF pack / shown at the venue).
 * A self-signature does NOT prove the numbers are true — anyone can sign
 * a summary with their own key. New signed links (wire v3) carry an
 * expiry (14 days) inside the signed payload; after it the view labels
 * the snapshot expired. Legacy signed links (wire v2, no expiry) and
 * unsigned links (wire v1) still open, labelled legacy/unsigned.
 * Decode is strict: payload size cap before
 * decoding, non-negative integer counts with sane caps, valid dates,
 * from ≤ to, string length caps, counts internally consistent — anything
 * else is rejected (null), never rendered.
 */

export interface VerifierShareSection {
  label: string;
  count: number;
  detail?: string;
}

export interface VerifierSignature {
  signature: string;
  publicKey: string;
  fingerprint: string;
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
  /** ISO expiry of new links; null/absent on legacy links (no expiry). */
  expiresAt?: string | null;
  /** Present only on signed payloads. Absent = unsigned/legacy. */
  signature?: VerifierSignature;
}

export interface DecodedVerifierPayload {
  summary: VerifierShareSummary;
  /** False for legacy unsigned links — anyone could have made/edited them. */
  signed: boolean;
  /** True when the link carries an expiry that has passed. */
  expired: boolean;
  /** True for links issued before expiry existed — label them legacy. */
  legacyNoExpiry: boolean;
}

/** 'expired' = signature valid but past the signed expiry date. */
export type VerifierSignatureStatus = 'valid' | 'invalid' | 'unsigned' | 'expired';

/** New verifier links expire this many days after generation. */
export const VERIFIER_LINK_TTL_DAYS = 14;

export const MAX_MISSING_DAYS_IN_LINK = 31;
/** Hard cap on the encoded payload, checked before any decoding (M7). */
export const MAX_VERIFIER_PAYLOAD_CHARS = 8192;
export const MAX_VERIFIER_COUNT = 1_000_000;
export const MAX_VERIFIER_SECTIONS = 32;
export const MAX_BUSINESS_CHARS = 120;
export const MAX_SECTION_LABEL_CHARS = 80;
export const MAX_SECTION_DETAIL_CHARS = 120;
/** Snapshots older than this get a staleness warning in the verifier view. */
export const STALE_SNAPSHOT_DAYS = 14;
/** Above this the QR is dense — print large or prefer the copyable link. */
export const QR_DENSE_CHARS = 1200;
/** Above this, don't offer a QR at all; the link itself still works. */
export const QR_MAX_CHARS = 2400;

const MAX_RANGE_DAYS = 366 * 5;
const MAX_MISSING_DAY_CHARS = 32;
const FUTURE_SKEW_MS = 48 * 60 * 60 * 1000;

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
    expiresAt: new Date(
      generatedAt.getTime() + VERIFIER_LINK_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString(),
  };
}

/** True when a summary carries an expiry that has passed at `now`. */
export function isExpiredVerifierSummary(
  summary: VerifierShareSummary,
  now: Date = new Date(),
): boolean {
  if (!summary.expiresAt) return false;
  const exp = Date.parse(summary.expiresAt);
  return Number.isFinite(exp) && now.getTime() > exp;
}

/* Compact wire shape (short keys keep the QR scannable).
   v1 = legacy unsigned. v2 = legacy signed, no expiry. v3 = signed with
   expiry: sig/pk/fp over canonicalJson of the wire object WITHOUT
   sig/pk/fp (exp included, so the expiry cannot be extended). */
interface Wire {
  v: 1 | 2 | 3;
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
  exp?: string;
  sig?: string;
  pk?: string;
  fp?: string;
}

const WIRE_KEYS = new Set([
  'v', 'b', 'f', 't', 'g', 'tot', 'cor', 'ovd', 'aud',
  'sec', 'miss', 'missTot', 'closed', 'exp', 'sig', 'pk', 'fp',
]);

function summaryToWire(summary: VerifierShareSummary, version: 1 | 2 | 3): Wire {
  return {
    v: version,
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
    ...(summary.expiresAt ? { exp: summary.expiresAt } : {}),
  };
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

function encodeWire(wire: Wire): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(wire)));
}

/**
 * Legacy unsigned encode, kept for compatibility with existing callers.
 * New share links must use encodeSignedVerifierSummary — an unsigned
 * summary can be created or edited by anyone holding the link format.
 */
export function encodeVerifierSummary(summary: VerifierShareSummary): string {
  return encodeWire(summaryToWire(summary, 1));
}

/**
 * Signed encode (wire v3). The signature covers the canonical JSON of
 * the whole summary including generatedAt and expiresAt, so any later
 * edit to the numbers, business, dates, timestamp or expiry invalidates
 * it. A summary without an expiry gets the standard TTL from its
 * generatedAt, so every new signed link expires. Throws if the summary
 * itself would fail decode validation, rather than issuing a link the
 * verifier view would reject.
 */
export async function encodeSignedVerifierSummary(
  summary: VerifierShareSummary,
): Promise<string> {
  const withExpiry: VerifierShareSummary = summary.expiresAt
    ? summary
    : {
        ...summary,
        expiresAt: new Date(
          Date.parse(summary.generatedAt) +
            VERIFIER_LINK_TTL_DAYS * 24 * 60 * 60 * 1000,
        ).toISOString(),
      };
  const wire = summaryToWire(withExpiry, 3);
  if (!validateWire(wire, false)) {
    throw new Error('Verifier summary failed validation and was not signed.');
  }
  const { signature, publicKey, fingerprint } = await signPayloadText(
    canonicalJson(wire),
  );
  return encodeWire({ ...wire, sig: signature, pk: publicKey, fp: fingerprint });
}

/* ------------------------------------------------------------------ */
/* Strict validation                                                   */
/* ------------------------------------------------------------------ */

const isStr = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= 0 &&
  v <= MAX_VERIFIER_COUNT;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Strict yyyy-MM-dd real calendar date → UTC ms, or null. */
function parseDay(value: unknown): number | null {
  if (!isStr(value)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 2000 || year > 2100) return null;
  const ms = Date.UTC(year, Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== Number(m[2]) - 1 ||
    d.getUTCDate() !== Number(m[3])
  ) {
    return null;
  }
  return ms;
}

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

/** Missing-day display strings are 'd MMM yyyy' (see verificationPack). */
function parseDisplayDay(value: unknown): number | null {
  if (!isStr(value) || value.length > MAX_MISSING_DAY_CHARS) return null;
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(value);
  if (!m || !(m[2] in MONTHS)) return null;
  const year = Number(m[3]);
  if (year < 2000 || year > 2100) return null;
  const ms = Date.UTC(year, MONTHS[m[2]], Number(m[1]));
  const d = new Date(ms);
  if (d.getUTCMonth() !== MONTHS[m[2]] || d.getUTCDate() !== Number(m[1])) {
    return null;
  }
  return ms;
}

function isBoundedText(v: unknown, max: number): v is string {
  return isStr(v) && v.trim().length > 0 && v.length <= max;
}

const isSignatureField = (v: unknown, max: number): v is string =>
  isStr(v) && v.length >= 16 && v.length <= max && /^[A-Za-z0-9+/=_-]+$/.test(v);

const isFingerprintField = (v: unknown): v is string =>
  isStr(v) &&
  v.length >= 8 &&
  v.length <= 128 &&
  /^[A-Za-z0-9:_.\- ]+$/.test(v);

/**
 * Validate an untrusted wire object. Returns it typed, or null.
 * `signatureRequired=false` is only for the pre-signing check in
 * encodeSignedVerifierSummary, where sig/pk/fp do not exist yet.
 */
function validateWire(wire: unknown, signatureRequired = true): Wire | null {
  if (!wire || typeof wire !== 'object' || Array.isArray(wire)) return null;
  for (const key of Object.keys(wire)) {
    if (!WIRE_KEYS.has(key)) return null;
  }
  const w = wire as Partial<Wire>;
  if (w.v !== 1 && w.v !== 2 && w.v !== 3) return null;
  // Signature fields belong to signed versions only — a v1 payload
  // carrying them, or a signed payload missing any of them, is ambiguous
  // and rejected outright. Expiry belongs to v3 (and unsigned fallback
  // links, which carry it unsigned); legacy v2 must not carry one, so a
  // v2 signature can never be reinterpreted as covering an expiry.
  if (w.v === 1 && (w.sig !== undefined || w.pk !== undefined || w.fp !== undefined)) {
    return null;
  }
  if (w.v === 2 && w.exp !== undefined) return null;
  if (w.v === 3 && w.exp === undefined) return null;
  if ((w.v === 2 || w.v === 3) && signatureRequired) {
    if (
      !isSignatureField(w.sig, 512) ||
      !isSignatureField(w.pk, 1024) ||
      !isFingerprintField(w.fp)
    ) {
      return null;
    }
  }
  if (
    (w.v === 2 || w.v === 3) &&
    !signatureRequired &&
    (w.sig !== undefined || w.pk !== undefined || w.fp !== undefined)
  ) {
    return null;
  }
  if (!isBoundedText(w.b, MAX_BUSINESS_CHARS)) return null;

  const fromMs = parseDay(w.f);
  const toMs = parseDay(w.t);
  if (fromMs === null || toMs === null || fromMs > toMs) return null;
  const rangeDays = Math.round((toMs - fromMs) / DAY_MS) + 1;
  if (rangeDays > MAX_RANGE_DAYS) return null;

  if (!isStr(w.g) || w.g.length > 40) return null;
  const generatedMs = Date.parse(w.g);
  if (!Number.isFinite(generatedMs)) return null;
  const generatedYear = new Date(generatedMs).getUTCFullYear();
  if (generatedYear < 2020 || generatedYear > 2100) return null;
  // Not absurdly in the future (small clock-skew allowance), and a
  // snapshot cannot predate the period it claims to summarise or end
  // long after it was generated.
  if (generatedMs > Date.now() + FUTURE_SKEW_MS) return null;
  if (generatedMs < fromMs - DAY_MS) return null;
  if (toMs > generatedMs + 366 * DAY_MS) return null;
  if (w.exp !== undefined) {
    if (!isStr(w.exp) || w.exp.length > 40) return null;
    const expMs = Date.parse(w.exp);
    if (!Number.isFinite(expMs)) return null;
    // Expiry must be after generation and within a year of it — a link
    // claiming a decade of validity is not one Kaio issued.
    if (expMs <= generatedMs || expMs > generatedMs + 366 * DAY_MS) return null;
  }

  if (![w.tot, w.cor, w.ovd, w.aud, w.missTot, w.closed].every(isCount)) {
    return null;
  }
  if (!Array.isArray(w.sec) || w.sec.length === 0 || w.sec.length > MAX_VERIFIER_SECTIONS) {
    return null;
  }
  const labels = new Set<string>();
  let sectionTotal = 0;
  for (const row of w.sec) {
    if (!Array.isArray(row) || row.length < 2 || row.length > 3) return null;
    if (!isBoundedText(row[0], MAX_SECTION_LABEL_CHARS)) return null;
    if (!isCount(row[1])) return null;
    if (row.length === 3 && !isBoundedText(row[2], MAX_SECTION_DETAIL_CHARS)) {
      return null;
    }
    if (labels.has(row[0])) return null;
    labels.add(row[0]);
    sectionTotal += row[1];
  }
  // totalRecords is the sum of section counts in a genuine pack summary.
  if (sectionTotal !== w.tot) return null;

  if (!Array.isArray(w.miss) || w.miss.length > MAX_MISSING_DAYS_IN_LINK) {
    return null;
  }
  if ((w.missTot as number) < w.miss.length) return null;
  if ((w.missTot as number) <= MAX_MISSING_DAYS_IN_LINK && w.missTot !== w.miss.length) {
    return null;
  }
  // Missing days exclude closed days, and both lie inside the period.
  if ((w.missTot as number) + (w.closed as number) > rangeDays) return null;
  const seenMissing = new Set<string>();
  for (const day of w.miss) {
    const ms = parseDisplayDay(day);
    if (ms === null || ms < fromMs || ms > toMs) return null;
    if (seenMissing.has(day as string)) return null;
    seenMissing.add(day as string);
  }
  return w as Wire;
}

function wireToSummary(w: Wire): VerifierShareSummary {
  return {
    version: 1,
    business: w.b,
    from: w.f,
    to: w.t,
    generatedAt: w.g,
    totalRecords: w.tot,
    correctiveActions: w.cor,
    reviewsOverdue: w.ovd,
    auditEntries: w.aud,
    sections: w.sec.map((row) => ({
      label: row[0],
      count: row[1],
      ...(row[2] ? { detail: row[2] } : {}),
    })),
    missingDays: [...w.miss],
    missingDaysTotal: w.missTot,
    closedDaysTotal: w.closed,
    ...(w.exp ? { expiresAt: w.exp } : {}),
    ...(w.v === 2 || w.v === 3
      ? {
          signature: {
            signature: w.sig as string,
            publicKey: w.pk as string,
            fingerprint: w.fp as string,
          },
        }
      : {}),
  };
}

/**
 * Decode a payload from a share link. Returns null on anything malformed,
 * oversized or out of range — rejected payloads are never rendered.
 * Note: decoding a signed payload does NOT verify it; call
 * verifyVerifierSummary before presenting its numbers as signed.
 */
export function decodeVerifierPayload(
  payload: string,
  now: Date = new Date(),
): DecodedVerifierPayload | null {
  if (!isStr(payload) || payload.length > MAX_VERIFIER_PAYLOAD_CHARS) {
    return null;
  }
  let text = payload.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  if (
    !text ||
    text.length > MAX_VERIFIER_PAYLOAD_CHARS ||
    !/^[A-Za-z0-9_-]+={0,2}$/.test(text)
  ) {
    return null;
  }
  const bytes = base64UrlToBytes(text);
  if (!bytes) return null;
  let wire: unknown;
  try {
    wire = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const valid = validateWire(wire);
  if (!valid) return null;
  const summary = wireToSummary(valid);
  return {
    summary,
    signed: valid.v === 2 || valid.v === 3,
    expired: isExpiredVerifierSummary(summary, now),
    legacyNoExpiry: !summary.expiresAt,
  };
}

/** Decode a payload from a share link. Returns null on anything invalid. */
export function decodeVerifierSummary(payload: string): VerifierShareSummary | null {
  return decodeVerifierPayload(payload)?.summary ?? null;
}

/**
 * Verify a decoded summary's signature.
 * - 'unsigned': legacy link, no signature to check.
 * - 'valid': signature matches the summary AND the carried fingerprint
 *   matches the carried public key (64-bit current or 32-bit legacy
 *   form). Proves tamper-evidence and that the signer holds that device
 *   key — NOT that the numbers are true.
 * - 'expired': signature valid, but past the signed expiry date.
 * - 'invalid': signature/fingerprint mismatch — do not trust the numbers.
 */
export async function verifyVerifierSummary(
  summary: VerifierShareSummary,
  now: Date = new Date(),
): Promise<VerifierSignatureStatus> {
  const sig = summary.signature;
  if (!sig) return 'unsigned';
  try {
    const wire = summaryToWire(summary, summary.expiresAt ? 3 : 2);
    if (!validateWire({ ...wire, sig: sig.signature, pk: sig.publicKey, fp: sig.fingerprint })) {
      return 'invalid';
    }
    const [signatureOk, fingerprintMatch] = await Promise.all([
      verifyPayloadText(canonicalJson(wire), sig.signature, sig.publicKey),
      matchPayloadFingerprint(sig.fingerprint, sig.publicKey),
    ]);
    if (!signatureOk || fingerprintMatch === 'mismatch') return 'invalid';
    return isExpiredVerifierSummary(summary, now) ? 'expired' : 'valid';
  } catch {
    return 'invalid';
  }
}

/** Whole days since the snapshot was generated (negative if future-dated). */
export function verifierSnapshotAgeDays(
  summary: VerifierShareSummary,
  now: Date = new Date(),
): number {
  return Math.floor((now.getTime() - Date.parse(summary.generatedAt)) / DAY_MS);
}

export function isStaleVerifierSnapshot(
  summary: VerifierShareSummary,
  now: Date = new Date(),
): boolean {
  return verifierSnapshotAgeDays(summary, now) > STALE_SNAPSHOT_DAYS;
}

function shareRoot(base?: string): string {
  return (
    base ??
    (typeof window === 'undefined'
      ? ''
      : `${window.location.origin}${window.location.pathname}`)
  );
}

/**
 * Full shareable URL for a summary, based on the current page origin/path.
 * Legacy unsigned variant kept for compatibility — new links must use
 * buildSignedVerifierShareUrl.
 */
export function buildVerifierShareUrl(
  summary: VerifierShareSummary,
  base?: string,
): string {
  return `${shareRoot(base)}#/verifier-view?pack=${encodeVerifierSummary(summary)}`;
}

/** Signed shareable URL — the variant the share UI generates. */
export async function buildSignedVerifierShareUrl(
  summary: VerifierShareSummary,
  base?: string,
): Promise<string> {
  const payload = await encodeSignedVerifierSummary(summary);
  return `${shareRoot(base)}#/verifier-view?pack=${payload}`;
}

/** Decoded payload carried in a #/verifier-view hash, or null. */
export function verifierPayloadFromHash(hash: string): DecodedVerifierPayload | null {
  if (!isStr(hash) || hash.length > MAX_VERIFIER_PAYLOAD_CHARS + 1024) return null;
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
  return payload ? decodeVerifierPayload(payload) : null;
}

/** Summary carried in a #/verifier-view hash, or null. */
export function verifierSummaryFromHash(hash: string): VerifierShareSummary | null {
  return verifierPayloadFromHash(hash)?.summary ?? null;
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
