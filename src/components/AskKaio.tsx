import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Mic,
  MicOff,
  QrCode,
  RefreshCw,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import {
  approvedNutrition,
  askMenu,
  decodeMenuLink,
  encodeMenuLink,
  isAllowedMenuPhoto,
  formatNutrition,
  type AskLanguage,
  type DecodedMenuLink,
  type EncodedMenuLink,
  type MenuItem,
  type MenuProvenance,
} from '../lib/menuAssistant';
import {
  ASK_LANGUAGES,
  formatAsk,
  getAskStrings,
  getProvenanceStrings,
  saveAskLanguage,
} from '../lib/askKaioI18n';
import {
  clearResolvedUnanswered,
  loadUnanswered,
  logUnanswered,
  markUnansweredResolved,
  unansweredCounts,
  type UnansweredQuestion,
} from '../lib/askKaioLog';
import {
  QUICK_FILTERS,
  allergenLabels,
  approvedOnly,
  dietaryLabels,
  filterApprovedMenu,
  priceLabel,
  recognitionCtor,
  safeLoadMenu,
  type RecognitionLike,
} from '../lib/askChat';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import { physicalStorageKey } from '../lib/storageNamespace';

/**
 * Ask Kaio — staff/customer menu Q&A over approved menu items only.
 *
 * Staff view: big question box (typed or spoken), quick dietary filter
 * chips, plain-English answer + matching item cards, and a QR / copyable
 * link customers can open on their own phone (#/ask-customer, with the
 * signed menu encoded in the link when it fits).
 *
 * Customer view (CustomerAskView, or AskKaio with customerMode): the same
 * ask UI, read-only and simplified — no QR/manager controls. The menu
 * comes from the link hash when present, otherwise from this device.
 * Link menus are signature-checked (audit H6): verified links show the
 * venue, generated date and fingerprint to compare with the café's printed
 * card; unsigned/legacy links are labelled unverified with no "approved"
 * trust language; a failed signature blocks allergen answers entirely.
 * A valid signature is tamper-evidence, not proof of venue (see
 * payloadSign.ts) — the fingerprint comparison is the anchor.
 *
 * The severe-allergy warning is always on screen: answers are a guide
 * from the approved menu data, never a safety guarantee.
 */



/* ------------------------------------------------------------------ */
/* menuAssistant wrappers (lib is source of truth; approved-only here)  */
/* ------------------------------------------------------------------ */

const SHOW_SIMPLIFIED_HIDDEN = false;

/** Venue/business name for signed links (plain-string storage key). */
function venueName(): string {
  try {
    const raw = (localStorage.getItem(physicalStorageKey('kaio-venue-title')) ?? '').trim();
    return raw.startsWith('"') ? raw.replace(/^"|"$/g, '') : raw;
  } catch {
    return '';
  }
}

function formatMenuDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}


/* ------------------------------------------------------------------ */
/* MenuItem display helpers                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* QR code — small self-contained encoder (byte mode, EC level M)      */
/*                                                                     */
/* No qrcode dependency exists in this project, and the customer link  */
/* can carry the encoded menu, so the QR is generated locally as SVG.  */
/* The menu link is never sent to a third-party QR image service       */
/* (audit M8): links too long for this encoder are copyable-link only. */
/* ------------------------------------------------------------------ */

// QR-ENCODER-START (extracted by tests; keep dependency-free)
const QR_ECC_PER_BLOCK_M = [
  -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26,
  26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];
const QR_NUM_BLOCKS_M = [
  -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
  18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 38, 40, 43, 45, 47, 49, 51,
];
// Verified against a reference encoder for versions 1-33 (byte mode, EC M);
// longer links are copyable-link only (no third-party QR fallback, M8).
const QR_MAX_VERSION = 33;

interface QrMatrix {
  version: number;
  mask: number;
  size: number;
  modules: boolean[][];
}

function qrRawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function qrDataCodewords(version: number): number {
  return (
    Math.floor(qrRawDataModules(version) / 8) -
    QR_ECC_PER_BLOCK_M[version] * QR_NUM_BLOCKS_M[version]
  );
}

function qrAlignmentPositions(version: number, size: number): number[] {
  if (version === 1) return [];
  const num = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (num * 2 - 2)) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < num; pos -= step) result.splice(1, 0, pos);
  return result;
}

function qrRsMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    if (((y >>> i) & 1) !== 0) z ^= x;
  }
  return z & 0xff;
}

function qrRsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = qrRsMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = qrRsMultiply(root, 0x02);
  }
  return result;
}

function qrRsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= qrRsMultiply(coef, factor);
    });
  }
  return result;
}

/** Data + ECC codewords, interleaved across blocks, for a version. */
function qrCodewords(bytes: number[], version: number): number[] {
  const dataCw = qrDataCodewords(version);
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // byte mode
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const capacityBits = dataCw * 8;
  pushBits(0, Math.min(4, capacityBits - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) pushBits(pad, 8);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }

  const numBlocks = QR_NUM_BLOCKS_M[version];
  const eccLen = QR_ECC_PER_BLOCK_M[version];
  const rawCw = Math.floor(qrRawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCw % numBlocks);
  const shortBlockLen = Math.floor(rawCw / numBlocks);
  const divisor = qrRsDivisor(eccLen);

  const blocks: number[][] = [];
  let k = 0;
  for (let i = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - eccLen + (i < numShortBlocks ? 0 : 1);
    const block = data.slice(k, k + datLen);
    k += datLen;
    const ecc = qrRsRemainder(block, divisor);
    // Short blocks get a placeholder byte so ECC aligns when interleaving;
    // the interleave loop below skips that position for short blocks.
    if (i < numShortBlocks) block.push(0);
    blocks.push([...block, ...ecc]);
  }

  const result: number[] = [];
  const maxLen = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    blocks.forEach((block, j) => {
      // Skip the padding position in short blocks' data section.
      if (i !== shortBlockLen - eccLen || j >= numShortBlocks) {
        if (i < block.length) result.push(block[i]);
      }
    });
  }
  return result;
}

function qrMaskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

/** Simple penalty score (runs, 2x2 blocks, balance) for mask choice. */
function qrPenalty(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;
  const runPenalty = (line: boolean[]) => {
    let s = 0;
    let run = 1;
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) s += 3 + (run - 5);
        run = 1;
      }
    }
    return s;
  };
  let dark = 0;
  for (let y = 0; y < size; y++) {
    score += runPenalty(modules[y]);
    score += runPenalty(modules.map((row) => row[y]));
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++;
      if (
        x + 1 < size && y + 1 < size &&
        modules[y][x] === modules[y][x + 1] &&
        modules[y][x] === modules[y + 1][x] &&
        modules[y][x] === modules[y + 1][x + 1]
      ) score += 3;
    }
  }
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

/** Encode text as a QR matrix, or null if it exceeds local capacity. */
function qrEncode(text: string): QrMatrix | null {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 0;
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const needed = 4 + (v <= 9 ? 8 : 16) + bytes.length * 8;
    if (needed <= qrDataCodewords(v) * 8) {
      version = v;
      break;
    }
  }
  if (version === 0) return null;

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const setFn = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && x < size && y >= 0 && y < size) {
      modules[y][x] = dark;
      isFunction[y][x] = true;
    }
  };
  const getBit = (val: number, i: number) => ((val >>> i) & 1) !== 0;

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  // Finder patterns with separators
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);
  // Alignment patterns
  const align = qrAlignmentPositions(version, size);
  align.forEach((ay, i) => {
    align.forEach((ax, j) => {
      const corner =
        (i === 0 && j === 0) || (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0);
      if (corner) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    });
  });
  // Version information (version >= 7)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = getBit(bits, i);
      setFn(size - 11 + (i % 3), Math.floor(i / 3), bit);
      setFn(Math.floor(i / 3), size - 11 + (i % 3), bit);
    }
  }
  const drawFormatBits = (mask: number, target: boolean[][]) => {
    const data = mask; // EC level M format indicator is 00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const set = (x: number, y: number, dark: boolean) => {
      target[y][x] = dark;
      isFunction[y][x] = true;
    };
    for (let i = 0; i <= 5; i++) set(8, i, getBit(bits, i));
    set(8, 7, getBit(bits, 6));
    set(8, 8, getBit(bits, 7));
    set(7, 8, getBit(bits, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, getBit(bits, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, getBit(bits, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, getBit(bits, i));
    set(8, size - 8, true); // dark module
  };
  drawFormatBits(0, modules); // reserve format modules

  // Place data bits in the zigzag, trying every mask
  const codewords = qrCodewords(bytes, version);
  let best: QrMatrix | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const trial = modules.map((row) => [...row]);
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x]) {
            let bit = i < codewords.length * 8 && getBit(codewords[i >>> 3], 7 - (i & 7));
            if (qrMaskBit(mask, y, x)) bit = !bit;
            trial[y][x] = bit;
            i++;
          }
        }
      }
    }
    drawFormatBits(mask, trial);
    const score = qrPenalty(trial);
    if (score < bestScore) {
      bestScore = score;
      best = { version, mask, size, modules: trial };
    }
  }
  return best;
}
// QR-ENCODER-END

/** Inline SVG QR with quiet zone. Returns null if text is too long. */
function QrSvg({ text, label }: { text: string; label: string }) {
  const qr = useMemo(() => qrEncode(text), [text]);
  if (!qr) return null;
  const quiet = 4;
  const dim = qr.size + quiet * 2;
  let path = '';
  qr.modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    });
  });
  return (
    <svg
      viewBox={`0 0 ${dim} ${dim}`}
      role="img"
      aria-label={label}
      className="block h-auto w-full max-w-[240px]"
      style={{ background: '#ffffff', borderRadius: 12 }}
    >
      <rect width={dim} height={dim} fill="#ffffff" />
      <path d={path} fill="#0f172a" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Customer link                                                       */
/* ------------------------------------------------------------------ */

interface CustomerLink {
  url: string;
  /** true when the menu itself is encoded in the link */
  encoded: boolean;
  /** Signed-link details for the owner card (fingerprint/date), if any. */
  menuLink: EncodedMenuLink | null;
}

function buildCustomerLink(menuLink: EncodedMenuLink | null): CustomerLink {
  const base =
    typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`;
  if (!menuLink) return { url: `${base}#/ask-customer`, encoded: false, menuLink: null };
  return {
    url: `${base}#/ask-customer?menu=${encodeURIComponent(menuLink.payload)}`,
    encoded: true,
    menuLink,
  };
}

/** Raw menu payload carried in the current #/ask-customer link, if any. */
function menuPayloadFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  const queryStart = hash.indexOf('?');
  let payload = '';
  if (queryStart >= 0) {
    const params = new URLSearchParams(hash.slice(queryStart + 1));
    payload = params.get('menu') ?? params.get('m') ?? params.get('data') ?? '';
  }
  if (!payload) {
    // Also accept #/ask-customer/<payload>
    const m = hash.match(/ask-customer\/([A-Za-z0-9_-]+={0,2})/);
    if (m) payload = m[1];
  }
  return payload || null;
}


/* ------------------------------------------------------------------ */
/* Voice input (same one-shot pattern as VoiceTempButton, en-NZ)       */
/* ------------------------------------------------------------------ */


/* ------------------------------------------------------------------ */
/* Item card                                                           */
/* ------------------------------------------------------------------ */

function Tag({ children, tone }: { children: string; tone: 'dietary' | 'allergen' | 'may' | 'muted' }) {
  const styles: Record<typeof tone, React.CSSProperties> = {
    dietary: { background: 'var(--kaio-primary-soft)', color: 'var(--kaio-primary-text)' },
    allergen: { background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' },
    may: { background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' },
    muted: { background: 'var(--kaio-surface-muted)', color: 'var(--kaio-text-muted)' },
  };
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold"
      style={styles[tone]}
    >
      {children}
    </span>
  );
}

function MenuItemCard({ item, language }: { item: MenuItem; language: AskLanguage }) {
  const [photoOk, setPhotoOk] = useState(true);
  const s = getAskStrings(language);
  const allergens = allergenLabels(item.allergens, language);
  const mayContain = allergenLabels(item.mayContain, language);
  // Nutrition only ever shows when the owner approved the values.
  const nutrition = approvedNutrition(item);
  const removable = item.removableIngredients ?? [];
  const modifications = item.modifications ?? [];
  const price = priceLabel(item);
  return (
    <Card className="min-w-0 overflow-hidden" padded={false}>
      {isAllowedMenuPhoto(item.photo) && photoOk && (
        <img
          src={item.photo}
          alt={item.name}
          loading="lazy"
          className="h-36 w-full object-cover"
          onError={() => setPhotoOk(false)}
        />
      )}
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <h3
            className="min-w-0 text-base font-bold leading-snug [overflow-wrap:anywhere]"
            style={{ color: 'var(--kaio-text)' }}
          >
            {item.name}
          </h3>
          {price && (
            <span
              className="shrink-0 text-base font-bold"
              style={{ color: 'var(--kaio-primary-text)' }}
            >
              {price}
            </span>
          )}
        </div>
        {item.category && (
          <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--kaio-text-muted)' }}>
            {item.category}
          </p>
        )}
        {item.description && (
          <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--kaio-text-secondary, var(--kaio-text-muted))' }}>
            {item.description}
          </p>
        )}
        {item.ingredients.length > 0 && (
          <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
            {s.ingredients}: {item.ingredients.join(', ')}
          </p>
        )}
        {SHOW_SIMPLIFIED_HIDDEN && nutrition && (
          <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
            {s.nutritionApprox}: {formatNutrition(nutrition, language)}
            <span className="block opacity-80">{s.nutritionEstimateNote}</span>
          </p>
        )}
        {removable.length > 0 && (
          <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
            {s.canMakeWithout}: {removable.join(', ')}
          </p>
        )}
        {modifications.length > 0 && (
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
            {s.modifications}: {modifications.join('; ')}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {dietaryLabels(item, language).map((t) => (
            <Tag key={`d-${t}`} tone="dietary">{t}</Tag>
          ))}
          {allergens.map((a) => (
            <Tag key={`a-${a}`} tone="allergen">{`${s.contains} ${a}`}</Tag>
          ))}
          {mayContain.map((a) => (
            <Tag key={`m-${a}`} tone="may">{`${s.mayContain} ${a}`}</Tag>
          ))}
          {allergens.length === 0 && mayContain.length === 0 && (
            <Tag tone="muted">{s.noAllergensListed}</Tag>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* QR / share section (staff & manager view only)                      */
/* ------------------------------------------------------------------ */

function CustomerQrSection({ items }: { items: MenuItem[] }) {
  const [menuLink, setMenuLink] = useState<EncodedMenuLink | null>(null);
  const [linkReady, setLinkReady] = useState(false);
  const businessName = venueName();

  // Signing is async (WebCrypto). Regenerate when the menu changes so the
  // generated date in the payload is the print date customers will see.
  useEffect(() => {
    let cancelled = false;
    setLinkReady(false);
    encodeMenuLink(approvedOnly(items), { businessName })
      .then((encoded) => {
        if (!cancelled) {
          setMenuLink(encoded);
          setLinkReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMenuLink(null);
          setLinkReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // businessName is read from storage at render; items drive regeneration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const link = useMemo(() => buildCustomerLink(menuLink), [menuLink]);
  const [copiedUrl, setCopiedUrl] = useState('');
  const copied = copiedUrl === link.url;
  const localQr = useMemo(() => qrEncode(link.url), [link.url]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopiedUrl(link.url);
    } catch {
      // Clipboard API unavailable (older browser / permissions): select-copy.
      const ta = document.createElement('textarea');
      ta.value = link.url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedUrl(link.url);
      } catch {
        setCopiedUrl('');
      }
      document.body.removeChild(ta);
    }
    window.setTimeout(() => setCopiedUrl(''), 2500);
  };

  return (
    <Card size="lg" className="mt-6">
      <div className="flex items-center gap-2">
        <QrCode size={20} style={{ color: 'var(--kaio-primary-text)' }} aria-hidden />
        <h2 className="text-base font-bold" style={{ color: 'var(--kaio-text)' }}>
          Customer QR code
        </h2>
      </div>
      <p className="mt-1 text-sm" style={{ color: 'var(--kaio-text-muted)' }}>
        Customers scan this to ask about the menu on their own phone — no app, no login.
      </p>
      <p
        className="mt-3 rounded-xl p-3 text-xs font-semibold leading-relaxed"
        role="alert"
        style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
      >
        Don’t hand customers your unlocked café tablet or phone to use this view — it
        isn’t locked, and anyone holding the device could navigate back into manager
        screens and your records. Let customers scan the QR with their own phone. If
        you must show it on this device, stay with them and lock the device afterwards.
      </p>

      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="w-full max-w-[240px] shrink-0">
          {!linkReady ? (
            <div
              className="flex min-h-[120px] items-center justify-center rounded-xl p-4 text-center text-sm"
              style={{ background: 'var(--kaio-surface-muted)', color: 'var(--kaio-text-muted)' }}
            >
              Preparing signed menu link…
            </div>
          ) : localQr ? (
            <QrSvg text={link.url} label="QR code linking to the customer menu assistant" />
          ) : (
            <div
              className="flex min-h-[120px] items-center justify-center rounded-xl p-4 text-center text-sm"
              style={{ background: 'var(--kaio-surface-muted)', color: 'var(--kaio-text-muted)' }}
            >
              This menu link is too long for a locally generated QR code. Copy the link to
              share it instead — it still opens the full menu on any phone. (Kaio never sends
              your menu link to a third-party QR service.)
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <SectionTitle>Customer link</SectionTitle>
          <p
            className="mt-1 break-all rounded-xl p-3 text-xs leading-relaxed"
            style={{ background: 'var(--kaio-surface-muted)', color: 'var(--kaio-text)' }}
          >
            {link.url}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="md" icon={copied ? Check : Copy} onClick={copyLink}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="kbtn kbtn-secondary"
              style={{ minHeight: 48 }}
            >
              <ExternalLink size={18} aria-hidden />
              Open customer view
            </a>
          </div>
          <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
            {link.encoded
              ? 'The approved menu is encoded in this link, so it works on any phone. Print the QR for tables or the counter — reprint it when the approved menu changes. Photos are not carried in the link.'
              : 'This menu is too large to encode in a link, so the QR/link only works on this device (same-device menu). Customers opening it elsewhere will not see this menu.'}
          </p>
          {link.menuLink?.signed && link.menuLink.fingerprint && (
            <div
              className="mt-3 rounded-xl p-3 text-xs leading-relaxed"
              style={{ background: 'var(--kaio-surface-muted)', color: 'var(--kaio-text)' }}
            >
              <p className="text-sm font-bold">
                Menu code: {link.menuLink.fingerprint}
              </p>
              <p className="mt-1" style={{ color: 'var(--kaio-text-muted)' }}>
                Signed menu for {link.menuLink.businessName || 'your café'}, generated{' '}
                {formatMenuDate(link.menuLink.generatedAt)}. Print this menu code on the
                physical QR card next to the QR — customers check the code on their phone
                matches the printed card, which is how they spot a swapped QR sticker.
                Reprint the QR and code when the menu changes; customers are warned when a
                menu link is over 30 days old, and this link expires{' '}
                {formatMenuDate(link.menuLink.expiresAt)} — reprint before then.
              </p>
            </div>
          )}
          {link.menuLink && !link.menuLink.signed && (
            <p
              className="mt-3 rounded-xl p-3 text-xs font-semibold leading-relaxed"
              role="alert"
              style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
            >
              This link could not be signed on this device/browser, so customers will see it
              labelled “not verified”. Open Kaio over HTTPS in a current browser to generate a
              signed link with a menu code.
            </p>
          )}
          {link.encoded && !businessName && (
            <p className="mt-2 text-xs font-semibold" style={{ color: 'var(--kaio-warning-text)' }}>
              No venue name is set, so the signed menu will not show your café name. Set it in
              Settings, then reprint the QR.
            </p>
          )}
          {localQr && localQr.version >= 16 && (
            <p className="mt-2 text-xs" style={{ color: 'var(--kaio-text-muted)' }}>
              This is a dense QR code — print it large, or share the copyable link instead.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Unanswered questions (owner view, staff screen only, this device)   */
/* ------------------------------------------------------------------ */

function UnansweredPanel({
  entries,
  onChange,
}: {
  entries: UnansweredQuestion[];
  onChange: (next: UnansweredQuestion[]) => void;
}) {
  const counts = unansweredCounts(entries);
  return (
    <Card size="lg" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold" style={{ color: 'var(--kaio-text)' }}>
          Unanswered questions
        </h2>
        <span className="text-xs font-semibold" style={{ color: 'var(--kaio-text-muted)' }}>
          {counts.open} open · {counts.resolved} resolved · {counts.totalAsks} asks
        </span>
      </div>
      <p className="mt-1 text-sm" style={{ color: 'var(--kaio-text-muted)' }}>
        Questions Ask Kaio could not match, logged on this device only. Fix the
        menu data (or add the item), then mark each one resolved.
      </p>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm" style={{ color: 'var(--kaio-text-muted)' }}>
          Nothing unanswered yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {entries.slice(0, 50).map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center gap-2 rounded-xl p-3"
              style={{ background: 'var(--kaio-surface-muted)' }}
            >
              <div className="min-w-0 flex-1">
                <p
                  className="text-sm font-semibold [overflow-wrap:anywhere]"
                  style={{
                    color: 'var(--kaio-text)',
                    textDecoration: entry.resolved ? 'line-through' : undefined,
                    opacity: entry.resolved ? 0.65 : 1,
                  }}
                >
                  {entry.question}
                </p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--kaio-text-muted)' }}>
                  Asked {entry.count}× · last{' '}
                  {new Date(entry.lastAskedAt).toLocaleDateString('en-NZ', {
                    day: 'numeric', month: 'short', year: 'numeric',
                  })}
                  {entry.resolved ? ' · resolved' : ' · open'}
                </p>
              </div>
              <Button
                size="md"
                variant="secondary"
                icon={Check}
                onClick={() => onChange(markUnansweredResolved(entry.id, !entry.resolved))}
                aria-label={entry.resolved ? `Reopen: ${entry.question}` : `Mark resolved: ${entry.question}`}
              >
                {entry.resolved ? 'Reopen' : 'Mark resolved'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {counts.resolved > 0 && (
        <div className="mt-3">
          <Button size="md" variant="secondary" onClick={() => onChange(clearResolvedUnanswered())}>
            Clear resolved ({counts.resolved})
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Ask screen                                                          */
/* ------------------------------------------------------------------ */

function AskScreen({
  items,
  customerMode,
  link,
  verifyingLink,
  onRefreshMenu,
}: {
  items: MenuItem[];
  customerMode: boolean;
  /** Decoded customer-link menu + verification state, when from a link. */
  link: DecodedMenuLink | null;
  /** True while a link payload's signature is being checked. */
  verifyingLink: boolean;
  onRefreshMenu: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerWarning, setAnswerWarning] = useState('');
  const [askedMatches, setAskedMatches] = useState<MenuItem[] | null>(null);
  const [language, setLanguage] = useState<AskLanguage>('en');
  const [unanswered, setUnanswered] = useState<UnansweredQuestion[]>(() => loadUnanswered());
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const voiceSupported = useMemo(() => recognitionCtor() !== null, []);

  useEffect(
    () => () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* already stopped */
      }
    },
    [],
  );

  const provenance: MenuProvenance =
    customerMode && link
      ? link.verification === 'verified'
        ? 'verified'
        : 'unverified'
      : 'device';
  const s = getProvenanceStrings(language, provenance);
  const linkFailed = customerMode && link?.verification === 'failed';
  const approved = useMemo(() => approvedOnly(items), [items]);
  const activeFilters = useMemo(
    () => QUICK_FILTERS.filter((f) => activeIds.includes(f.id)),
    [activeIds],
  );
  const filtered = useMemo(
    () => filterApprovedMenu(approved, activeFilters),
    [approved, activeFilters],
  );
  const displayItems = useMemo(() => {
    if (askedMatches === null) return filtered;
    const allowed = new Set(filtered.map((i) => i.id));
    return askedMatches.filter((i) => allowed.has(i.id));
  }, [askedMatches, filtered]);

  const ask = (rawQuestion: string) => {
    // Tampered/unchecked link menus never answer allergen questions (H6).
    if (linkFailed || verifyingLink) return;
    const q = rawQuestion.trim();
    const chipLabels = activeFilters.map((f) => s.filters[f.id] ?? f.id);
    if (!q && chipLabels.length === 0) return;
    if (activeFilters.length > 0 && filtered.length === 0) {
      setAnswer(formatAsk(s.noMatchAnswer, { wanted: ` (${chipLabels.join(' + ')})` }));
      setAnswerWarning(s.warning);
      setAskedMatches([]);
      // Log typed/spoken questions with no match for the owner (this device).
      if (q) setUnanswered(logUnanswered(q));
      return;
    }
    // Chips already narrow the items askMenu sees; the chip ids are added
    // to the question too as English parser keywords (except "no-caffeine",
    // which the filtered list already applies), whatever the UI language.
    const chipWords = activeFilters
      .filter((f) => !f.excludeCaffeine)
      .map((f) => f.id);
    const fullQuestion = q
      ? chipWords.length
        ? `${q} (must be ${chipWords.join(' and ')})`
        : q
      : `What ${chipWords.length ? `${chipWords.join(' and ')} ` : ''}options do you have?`;
    const result = askMenu(filtered, fullQuestion, { language, provenance });
    setAnswer(result.answer);
    setAnswerWarning(result.warning);
    setAskedMatches(result.matches);
    if (q && result.unanswered) setUnanswered(logUnanswered(q));
  };

  const changeLanguage = (next: AskLanguage) => {
    setLanguage(next);
    saveAskLanguage(next);
    // Clear the previous answer so languages never mix on screen.
    setAnswer(null);
    setAnswerWarning('');
    setAskedMatches(null);
  };

  const toggleFilter = (id: string) =>
    setActiveIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const clearAll = () => {
    setQuestion('');
    setActiveIds([]);
    setAnswer(null);
    setAnswerWarning('');
    setAskedMatches(null);
    setVoiceError('');
  };

  const refreshMenu = () => {
    onRefreshMenu();
    setUnanswered(loadUnanswered());
    setAnswer(null);
    setAnswerWarning('');
    setAskedMatches(null);
  };

  const startListening = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setVoiceError('Voice questions need Chrome/Android — type your question instead.');
      return;
    }
    setVoiceError('');
    const rec = new Ctor();
    rec.lang = ASK_LANGUAGES.find((l) => l.id === language)?.voiceLang ?? 'en-NZ';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalTranscript = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const text = e.results[i][0]?.transcript ?? '';
        if (e.results[i].isFinal) finalTranscript += text;
        else interim += text;
      }
      setQuestion((finalTranscript + interim).trim());
    };
    rec.onerror = (e) => {
      setListening(false);
      setVoiceError(
        e.error === 'not-allowed'
          ? 'Microphone access was blocked. Allow mic access, or type your question instead.'
          : e.error === 'no-speech'
            ? "Didn't hear anything — tap the mic and try again, e.g. “What's gluten-free?”"
            : "Didn't catch that — try again, e.g. “What's gluten-free?”",
      );
    };
    rec.onend = () => {
      setListening(false);
      const spoken = finalTranscript.trim();
      if (spoken) {
        setQuestion(spoken);
        ask(spoken);
      }
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setVoiceError('Voice questions could not start — type your question instead.');
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      /* already stopped */
    }
    setListening(false);
  };

  return (
    <div className="kv-page mx-auto w-full min-w-0 max-w-2xl px-3 pb-2 pt-5 min-[400px]:px-4 sm:px-6 sm:pt-6 md:pb-10">
      <header className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {customerMode && (
              <h1
                className="flex items-center gap-2 text-[22px] font-bold leading-tight tracking-tight min-[430px]:text-2xl"
                style={{ color: 'var(--kaio-text)' }}
              >
                <Sparkles size={24} style={{ color: 'var(--kaio-primary-text)' }} aria-hidden />
                {link?.businessName
                  ? formatAsk(s.venueMenuHeading, { venue: link.businessName })
                  : s.greeting}
              </h1>
            )}
            <p className="mt-1 text-sm" style={{ color: 'var(--kaio-text-muted)' }}>
              {customerMode ? s.subtitleCustomer : s.subtitleStaff}
            </p>
          </div>
          {!customerMode && (
            <Button
              size="md"
              variant="secondary"
              icon={RefreshCw}
              onClick={refreshMenu}
              aria-label="Refresh menu from this device"
              className="shrink-0"
            >
              {s.refresh}
            </Button>
          )}
        </div>
        {customerMode && !link && !verifyingLink && (
          <p className="mt-2 text-xs" style={{ color: 'var(--kaio-text-muted)' }}>
            {s.menuFromDevice}
          </p>
        )}
        {customerMode && verifyingLink && (
          <p className="mt-2 text-sm font-semibold" aria-live="polite" style={{ color: 'var(--kaio-text-muted)' }}>
            Checking this menu link…
          </p>
        )}
        {customerMode && link && link.verification === 'verified' && (
          <div
            className="mt-3 rounded-2xl border p-3.5"
            style={{
              background: 'var(--kaio-primary-soft)',
              borderColor: 'var(--kaio-primary)',
              color: 'var(--kaio-text)',
            }}
          >
            <p className="text-sm font-bold">
              {formatAsk(s.menuSignedLine, {
                venue: link.businessName || 'this café',
                date: link.generatedAt ? formatMenuDate(link.generatedAt) : '',
              })}
            </p>
            {link.fingerprint && (
              <p className="mt-1 text-sm">
                {formatAsk(s.fingerprintHint, { fingerprint: link.fingerprint })}
              </p>
            )}
          </div>
        )}
        {customerMode && link && link.verification === 'unverified' && (
          <div
            role="alert"
            className="mt-3 rounded-2xl border p-3.5"
            style={{
              background: 'var(--kaio-warning-bg)',
              borderColor: 'var(--kaio-warning-text)',
              color: 'var(--kaio-warning-text)',
            }}
          >
            <p className="text-sm font-bold">{s.menuUnverifiedLine}</p>
            {link.businessName && (
              <p className="mt-1 text-xs">
                {formatAsk(s.venueMenuHeading, { venue: link.businessName })}
                {link.generatedAt
                  ? ` · ${formatAsk(s.generatedOnLine, { date: formatMenuDate(link.generatedAt) })}`
                  : ''}
              </p>
            )}
          </div>
        )}
        {customerMode && link?.ageUnknown && link.verification !== 'failed' && (
          <p
            role="alert"
            className="mt-3 rounded-2xl border p-3.5 text-sm font-semibold"
            style={{
              background: 'var(--kaio-warning-bg)',
              borderColor: 'var(--kaio-warning-text)',
              color: 'var(--kaio-warning-text)',
            }}
          >
            This menu link has no date, so its age is unknown — recipes and allergens
            may have changed since it was made. Confirm allergens with staff before
            ordering.
          </p>
        )}
        {customerMode && link?.stale && link.generatedAt && link.verification !== 'failed' && (
          <p
            role="alert"
            className="mt-3 rounded-2xl border p-3.5 text-sm font-semibold"
            style={{
              background: 'var(--kaio-warning-bg)',
              borderColor: 'var(--kaio-warning-text)',
              color: 'var(--kaio-warning-text)',
            }}
          >
            {formatAsk(s.menuStaleLine, { date: formatMenuDate(link.generatedAt) })}
          </p>
        )}
        {customerMode && link?.expired && link.verification !== 'failed' && (
          <p
            role="alert"
            className="mt-3 rounded-2xl border p-3.5 text-sm font-semibold"
            style={{
              background: 'var(--kaio-warning-bg)',
              borderColor: 'var(--kaio-warning-text)',
              color: 'var(--kaio-warning-text)',
            }}
          >
            This menu link has expired
            {link.expiresAt ? ` (${formatMenuDate(link.expiresAt)})` : ''} — recipes and
            allergens may have changed since it was made. Confirm allergens with staff
            before ordering, and ask the café for a fresh QR code.
          </p>
        )}
        {customerMode && link?.legacyNoExpiry && !link.ageUnknown &&
          link.verification !== 'failed' && (
          <p
            role="alert"
            className="mt-3 rounded-2xl border p-3.5 text-sm font-semibold"
            style={{
              background: 'var(--kaio-warning-bg)',
              borderColor: 'var(--kaio-warning-text)',
              color: 'var(--kaio-warning-text)',
            }}
          >
            This is a legacy menu link with no expiry date
            {link.fingerprintLegacy ? ' and a short legacy menu code' : ''} — confirm
            allergens with staff before ordering.
          </p>
        )}
        {linkFailed && (
          <div
            role="alert"
            className="mt-3 rounded-2xl border p-4"
            style={{
              background: 'var(--kaio-danger-bg)',
              borderColor: 'var(--kaio-danger-text)',
              color: 'var(--kaio-danger-text)',
            }}
          >
            <p className="flex items-center gap-2 text-base font-bold">
              <AlertTriangle size={20} aria-hidden />
              {s.menuFailedTitle}
            </p>
            <p className="mt-1 text-sm leading-relaxed">{s.menuFailedBody}</p>
          </div>
        )}
      </header>

      {/* Language toggle hidden in simplification */}{SHOW_SIMPLIFIED_HIDDEN && (
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Language / Reo / Idioma / भाषा">
        <span className="text-xs font-semibold" style={{ color: 'var(--kaio-text-muted)' }}>
          Language
        </span>
        {ASK_LANGUAGES.map((option) => {
          const active = language === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              aria-label={option.label}
              onClick={() => changeLanguage(option.id)}
              className="inline-flex items-center rounded-full border px-4 text-sm font-semibold"
              style={{
                minHeight: 44,
                background: active ? 'var(--kaio-primary)' : 'var(--kaio-surface)',
                color: active ? '#ffffff' : 'var(--kaio-text)',
                borderColor: active ? 'var(--kaio-primary)' : 'var(--kaio-border)',
              }}
            >
              {option.short}
            </button>
          );
        })}
      </div>

      )}
      {/* Persistent severe-allergy warning */}
      <div
        role="alert"
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px)+0.5rem)] md:top-2 z-20 mt-4 flex items-start gap-3 rounded-2xl border p-3.5 shadow-sm"
        style={{
          background: 'var(--kaio-warning-bg)',
          color: 'var(--kaio-warning-text)',
          borderColor: 'var(--kaio-warning-text)',
        }}
      >
        <AlertTriangle size={22} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-[15px] font-bold leading-snug">{s.warningShort}</p>
          <p className="mt-0.5 text-xs leading-relaxed opacity-90">
            {customerMode ? s.warningSubCustomer : s.warningSubStaff}
          </p>
        </div>
      </div>

      {!linkFailed && !verifyingLink && (
        <>
      {/* Question box */}
      <Card size="lg" className="mt-4">
        <label htmlFor="ask-kaio-question" className="kfield-label">
          {customerMode ? s.yourQuestion : s.customerQuestion}
        </label>
        <div className="flex items-start gap-2">
          <textarea
            id="ask-kaio-question"
            className="kinput min-w-0 flex-1 resize-none"
            style={{ minHeight: 56, fontSize: 16 }}
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                ask(question);
              }
            }}
            placeholder={s.placeholder}
            aria-label="Ask a question about the menu"
          />
          <button
            type="button"
            onClick={listening ? stopListening : startListening}
            aria-label={listening ? 'Stop listening' : 'Ask by voice'}
            aria-pressed={listening}
            className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border"
            style={{
              minWidth: 52,
              minHeight: 52,
              background: listening ? 'var(--kaio-red)' : 'var(--kaio-primary-soft)',
              color: listening ? '#ffffff' : 'var(--kaio-primary-text)',
              borderColor: 'var(--kaio-border)',
            }}
          >
            {listening ? <MicOff size={22} aria-hidden /> : <Mic size={22} aria-hidden />}
          </button>
        </div>
        {listening && (
          <p className="mt-2 text-sm font-semibold" style={{ color: 'var(--kaio-red)' }} aria-live="polite">
            {s.listening}
          </p>
        )}
        {!voiceSupported && (
          <p className="mt-2 text-xs" style={{ color: 'var(--kaio-text-muted)' }}>
            Voice questions need Chrome/Android — they aren't supported in this browser (e.g.
            iPhone Safari). Typing still works.
          </p>
        )}
        {voiceError && (
          <p className="mt-2 text-sm" role="alert" style={{ color: 'var(--kaio-red)' }}>
            {voiceError}
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Quick filters">
          {QUICK_FILTERS.map((f) => {
            const active = activeIds.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleFilter(f.id)}
                className="inline-flex items-center rounded-full border px-4 text-sm font-semibold"
                style={{
                  minHeight: 44,
                  background: active ? 'var(--kaio-primary)' : 'var(--kaio-surface)',
                  color: active ? '#ffffff' : 'var(--kaio-text)',
                  borderColor: active ? 'var(--kaio-primary)' : 'var(--kaio-border)',
                }}
              >
                {s.filters[f.id] ?? f.id}
              </button>
            );
          })}
        </div>

        <div
          className="mt-4 flex gap-2 max-md:sticky max-md:z-30 max-md:rounded-2xl max-md:p-2"
          style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', background: 'var(--kaio-surface)' }}
        >
          <Button
            size="lg"
            block
            icon={Sparkles}
            disabled={!question.trim() && activeIds.length === 0}
            onClick={() => ask(question)}
          >
            {s.ask}
          </Button>
          {(question || activeIds.length > 0 || answer) && (
            <Button size="lg" variant="secondary" onClick={clearAll}>
              {s.clear}
            </Button>
          )}
        </div>

        {!answer && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--kaio-text-muted)' }}>
              {s.tryLabel}
            </span>
            {s.examples.map((example) => (
              <button
                key={example}
                type="button"
                className="inline-flex items-center rounded-full px-3 text-xs font-semibold"
                style={{
                  minHeight: 44,
                  background: 'var(--kaio-surface-muted)',
                  color: 'var(--kaio-primary-text)',
                }}
                onClick={() => {
                  setQuestion(example);
                  ask(example);
                }}
              >
                {example}
              </button>
            ))}
          </div>
        )}
      </Card>

      {/* Answer */}
      {answer && (
        <div
          aria-live="polite"
          className="mt-4 rounded-2xl border-l-4 p-4"
          style={{
            background: 'var(--kaio-primary-soft)',
            borderLeftColor: 'var(--kaio-primary)',
          }}
        >
          <p className="text-[15px] leading-relaxed" style={{ color: 'var(--kaio-text)' }}>
            {answer}
          </p>
          {answerWarning && (
            <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
              {answerWarning}
            </p>
          )}
        </div>
      )}

      {/* Matching / browsing items */}
      <section className="mt-6" aria-label="Menu items">
        <div className="flex items-center justify-between gap-3">
          <h2
            className="flex items-center gap-2 text-base font-bold"
            style={{ color: 'var(--kaio-text)' }}
          >
            <UtensilsCrossed size={18} style={{ color: 'var(--kaio-primary-text)' }} aria-hidden />
            {askedMatches !== null ? s.matchingItems : s.approvedMenu}
          </h2>
          <span className="text-xs font-semibold" style={{ color: 'var(--kaio-text-muted)' }}>
            {formatAsk(s.approvedCount, { shown: displayItems.length, total: approved.length })}
          </span>
        </div>

        {approved.length === 0 ? (
          <Card className="mt-3">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
              {customerMode ? s.noApprovedCustomer : s.noApprovedStaff}
            </p>
          </Card>
        ) : displayItems.length === 0 ? (
          <Card className="mt-3">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--kaio-text-muted)' }}>
              {s.noMatchCard}
            </p>
          </Card>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 min-[520px]:grid-cols-2">
            {displayItems.map((item) => (
              <MenuItemCard key={item.id} item={item} language={language} />
            ))}
          </div>
        )}
      </section>

        </>
      )}

      {!customerMode && (
        <UnansweredPanel entries={unanswered} onChange={setUnanswered} />
      )}

      {!customerMode && <CustomerQrSection items={items} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Exports                                                             */
/* ------------------------------------------------------------------ */

/**
 * Staff Ask Kaio screen (with customer QR section), or the simplified
 * customer screen when customerMode is set.
 */
export function AskKaio({ customerMode = false }: { customerMode?: boolean }) {
  const [state, setState] = useState<{
    items: MenuItem[];
    link: DecodedMenuLink | null;
    verifyingLink: boolean;
  }>(() => {
    if (!customerMode) return { items: safeLoadMenu(), link: null, verifyingLink: false };
    // A link payload must be signature-checked before any item is shown;
    // never flash this device's menu in its place.
    return menuPayloadFromHash()
      ? { items: [], link: null, verifyingLink: true }
      : { items: safeLoadMenu(), link: null, verifyingLink: false };
  });

  // Decode + verify the link menu on mount and whenever a fresh QR link is
  // opened while this view is mounted. A payload that does not decode at
  // all (garbage/oversized) is shown as a verification failure, not
  // silently replaced with this device's menu.
  useEffect(() => {
    if (!customerMode) return;
    let cancelled = false;
    const loadFromHash = () => {
      const payload = menuPayloadFromHash();
      if (!payload) return;
      setState({ items: [], link: null, verifyingLink: true });
      decodeMenuLink(payload)
        .then((decoded) => {
          if (cancelled) return;
          const link: DecodedMenuLink = decoded ?? {
            items: [],
            businessName: '',
            generatedAt: null,
            verification: 'failed',
            fingerprint: null,
            stale: false,
            ageUnknown: false,
            expiresAt: null,
            expired: false,
            legacyNoExpiry: false,
            fingerprintLegacy: false,
          };
          setState({ items: link.items, link, verifyingLink: false });
        })
        .catch(() => {
          if (!cancelled) {
            setState({
              items: [],
              link: {
                items: [],
                businessName: '',
                generatedAt: null,
                verification: 'failed',
                fingerprint: null,
                stale: false,
                ageUnknown: false,
                expiresAt: null,
                expired: false,
                legacyNoExpiry: false,
                fingerprintLegacy: false,
              },
              verifyingLink: false,
            });
          }
        });
    };
    loadFromHash();
    window.addEventListener('hashchange', loadFromHash);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', loadFromHash);
    };
  }, [customerMode]);

  return (
    <AskScreen
      items={state.items}
      customerMode={customerMode}
      link={state.link}
      verifyingLink={state.verifyingLink}
      onRefreshMenu={() =>
        setState({ items: safeLoadMenu(), link: null, verifyingLink: false })
      }
    />
  );
}

/** Read-only customer view for the #/ask-customer route. */
export function CustomerAskView() {
  return <AskKaio customerMode />;
}
