/**
 * Device-key signing for shareable Kaio payloads (customer menu links,
 * verifier snapshots) — audit H6/H7.
 *
 * A per-device ECDSA P-256 keypair is generated once with WebCrypto; the
 * private key JWK is kept in localStorage under DEVICE_SIGNING_KEY. Payloads
 * carry the signature, the public key (base64url SPKI) and a short
 * fingerprint of that public key.
 *
 * Honest limits (read before claiming "verified" anywhere):
 * - The public key travels inside the same link as the payload, so a valid
 *   signature only proves the payload was not altered after whoever made
 *   the link signed it. An attacker can generate their own keypair and sign
 *   a completely false menu/summary that verifies perfectly.
 * - The protection is therefore tamper-evidence PLUS the fingerprint: the
 *   café prints the fingerprint on the physical QR card / verifier PDF, and
 *   the customer/verifier checks the code shown on screen matches the
 *   printed one. A swapped QR sticker signed with a different key shows a
 *   different fingerprint.
 * - It is NOT proof of venue identity. The real fix is a hosted payload
 *   (planned Cloudflare menu/verifier link) where provenance comes from
 *   the server, not from data inside the link.
 *
 * Backup exclusion: DEVICE_SIGNING_KEY holds a PRIVATE key. It must be
 * excluded from backup export and ignored on restore, exactly like the PIN
 * keys (audit H1) — a backup file must never carry it, or anyone with the
 * file could sign payloads as this café. (Coordinator: backup agent to
 * confirm this key is on the exclusion list.)
 *
 * WebCrypto unavailable (non-secure context, very old browser):
 * signPayloadText / payloadFingerprint throw PayloadSigningUnavailableError
 * and verifyPayloadText returns false. Callers must fall back to an
 * unsigned payload labelled unverified — never claim verification.
 */

export const DEVICE_SIGNING_KEY = 'kaio-device-signing-key-v1';

export class PayloadSigningUnavailableError extends Error {
  constructor(message = 'WebCrypto (crypto.subtle) is unavailable in this context') {
    super(message);
    this.name = 'PayloadSigningUnavailableError';
  }
}

const ECDSA_PARAMS: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_PARAMS: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

function subtle(): SubtleCrypto {
  const cryptoObj = (globalThis as { crypto?: Crypto }).crypto;
  if (!cryptoObj?.subtle) throw new PayloadSigningUnavailableError();
  return cryptoObj.subtle;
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
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(text)) return null;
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

/**
 * Deterministic JSON stringify for signing: object keys sorted recursively,
 * array order preserved, JSON semantics for undefined (dropped in objects,
 * null in arrays) and non-finite numbers (null). Throws TypeError on
 * circular structures and BigInt, like JSON.stringify.
 */
export function canonicalJson(value: unknown): string {
  const seen = new Set<object>();
  const encode = (v: unknown): string | undefined => {
    if (v === null) return 'null';
    switch (typeof v) {
      case 'string':
        return JSON.stringify(v);
      case 'number':
        return Number.isFinite(v) ? JSON.stringify(v) : 'null';
      case 'boolean':
        return v ? 'true' : 'false';
      case 'bigint':
        throw new TypeError('canonicalJson: BigInt is not JSON-serialisable');
      case 'undefined':
      case 'function':
      case 'symbol':
        return undefined;
      case 'object': {
        if (seen.has(v)) throw new TypeError('canonicalJson: circular structure');
        seen.add(v);
        try {
          if (Array.isArray(v)) {
            return `[${v.map((entry) => encode(entry) ?? 'null').join(',')}]`;
          }
          const record = v as Record<string, unknown>;
          const parts: string[] = [];
          for (const key of Object.keys(record).sort()) {
            const encoded = encode(record[key]);
            if (encoded !== undefined) parts.push(`${JSON.stringify(key)}:${encoded}`);
          }
          return `{${parts.join(',')}}`;
        } finally {
          seen.delete(v);
        }
      }
      default:
        return undefined;
    }
  };
  return encode(value) ?? 'null';
}

/**
 * Human-checkable code for a public key: first 16 hex chars (64 bits) of
 * its SHA-256, grouped XXXX-XXXX-XXXX-XXXX. Printed on the café's
 * physical card so a customer/verifier can compare it with the code a
 * link shows. 64 bits makes matching a chosen fingerprint by generating
 * keys infeasible; it is a comparison aid, not a credential.
 * Throws PayloadSigningUnavailableError without WebCrypto.
 */
export async function payloadFingerprint(publicKey: string): Promise<string> {
  const hex = await fingerprintHex(publicKey, 8);
  return [0, 4, 8, 12].map((i) => hex.slice(i, i + 4)).join('-');
}

/**
 * Legacy 32-bit fingerprint (XXXX-XXXX) carried by links issued before
 * the 64-bit lengthening. Only for recognising those links — new links
 * always carry the 64-bit form.
 */
export async function legacyPayloadFingerprint(publicKey: string): Promise<string> {
  const hex = await fingerprintHex(publicKey, 4);
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

async function fingerprintHex(publicKey: string, byteCount: number): Promise<string> {
  const keyBytes = base64UrlToBytes(publicKey);
  if (!keyBytes) throw new PayloadSigningUnavailableError('Malformed public key');
  const digest = new Uint8Array(await subtle().digest('SHA-256', keyBytes as BufferSource));
  return [...digest.slice(0, byteCount)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export type FingerprintMatch = 'current' | 'legacy' | 'mismatch';

/**
 * Does a fingerprint carried in a link belong to its public key?
 * 'current' = 64-bit form new links carry; 'legacy' = 32-bit form from
 * older links (still genuine, but the UI should label it legacy and the
 * venue should reprint with the longer code); 'mismatch' = neither.
 */
export async function matchPayloadFingerprint(
  carried: string,
  publicKey: string,
): Promise<FingerprintMatch> {
  if (carried === (await payloadFingerprint(publicKey))) return 'current';
  if (carried === (await legacyPayloadFingerprint(publicKey))) return 'legacy';
  return 'mismatch';
}

interface StoredDeviceKey {
  privateJwk: JsonWebKey;
  publicKey: string; // base64url SPKI
}

let deviceKeyPromise: Promise<{ privateKey: CryptoKey; publicKey: string }> | null = null;

async function loadOrCreateDeviceKey(): Promise<{ privateKey: CryptoKey; publicKey: string }> {
  const cryptoSubtle = subtle();
  try {
    const raw = localStorage.getItem(DEVICE_SIGNING_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as StoredDeviceKey;
      if (stored?.privateJwk && typeof stored.publicKey === 'string') {
        const privateKey = await cryptoSubtle.importKey(
          'jwk',
          stored.privateJwk,
          ECDSA_PARAMS,
          false,
          ['sign'],
        );
        return { privateKey, publicKey: stored.publicKey };
      }
    }
  } catch {
    // Corrupt/unreadable stored key: fall through and generate a fresh one.
    // Old printed QRs keep verifying (their public key travels in the link);
    // only the fingerprint changes, so the café must reprint its card.
  }
  const pair = await cryptoSubtle.generateKey(ECDSA_PARAMS, true, ['sign', 'verify']);
  const privateJwk = await cryptoSubtle.exportKey('jwk', pair.privateKey);
  const spki = new Uint8Array(await cryptoSubtle.exportKey('spki', pair.publicKey));
  const publicKey = bytesToBase64Url(spki);
  try {
    // Private key at rest in localStorage: same trust level as the PIN
    // hashes already there, and it must stay out of backups (see header).
    localStorage.setItem(
      DEVICE_SIGNING_KEY,
      JSON.stringify({ privateJwk, publicKey } satisfies StoredDeviceKey),
    );
  } catch {
    // Storage full/blocked: sign with the in-memory key for this session.
    // The fingerprint will differ next session — caller surfaces it, so the
    // mismatch is visible rather than silent.
  }
  return { privateKey: pair.privateKey, publicKey };
}

function deviceKey(): Promise<{ privateKey: CryptoKey; publicKey: string }> {
  if (!deviceKeyPromise) {
    deviceKeyPromise = loadOrCreateDeviceKey().catch((error: unknown) => {
      deviceKeyPromise = null; // allow retry (e.g. transient storage error)
      throw error;
    });
  }
  return deviceKeyPromise;
}

/**
 * Sign text with this device's key. Returns the base64url signature, the
 * base64url SPKI public key to carry alongside it, and the fingerprint to
 * print/compare. Throws PayloadSigningUnavailableError when WebCrypto is
 * unavailable — callers must then send an unsigned, unverified-labelled
 * payload, never a "verified" claim.
 */
export async function signPayloadText(
  text: string,
): Promise<{ signature: string; publicKey: string; fingerprint: string }> {
  const { privateKey, publicKey } = await deviceKey();
  const signature = new Uint8Array(
    await subtle().sign(SIGN_PARAMS, privateKey, new TextEncoder().encode(text)),
  );
  return {
    signature: bytesToBase64Url(signature),
    publicKey,
    fingerprint: await payloadFingerprint(publicKey),
  };
}

/**
 * Verify a signature produced by signPayloadText. Returns false for any
 * mismatch, malformed key/signature, or unavailable WebCrypto — a false
 * here must be shown as a verification failure, not silently downgraded.
 */
export async function verifyPayloadText(
  text: string,
  signature: string,
  publicKey: string,
): Promise<boolean> {
  try {
    const keyBytes = base64UrlToBytes(publicKey);
    const signatureBytes = base64UrlToBytes(signature);
    if (!keyBytes || !signatureBytes) return false;
    const key = await subtle().importKey('spki', keyBytes as BufferSource, ECDSA_PARAMS, false, [
      'verify',
    ]);
    return await subtle().verify(
      SIGN_PARAMS,
      key,
      signatureBytes as BufferSource,
      new TextEncoder().encode(text),
    );
  } catch {
    return false;
  }
}
