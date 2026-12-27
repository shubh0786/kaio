/**
 * Offline QR encoder (byte mode, EC level M) — no dependency, no network.
 * Extracted copy of the encoder embedded in AskKaio.tsx (customer menu QR)
 * so the verifier share link can generate its QR in-app too; AskKaio keeps
 * its own copy for now to avoid touching that screen. Coordinator may
 * dedupe by pointing AskKaio at this module.
 * qrEncode returns null when the text exceeds local capacity
 * (version 33, EC M) — callers must show a copy-link fallback, never send
 * the payload to a third-party QR service (verifier links carry business
 * record summaries).
 */
const QR_ECC_PER_BLOCK_M = [
  -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26,
  26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];
const QR_NUM_BLOCKS_M = [
  -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
  18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 38, 40, 43, 45, 47, 49, 51,
];
// Verified against a reference encoder for versions 1-33 (byte mode, EC M);
// longer links are copyable-link only — never a third-party QR image (M8).
const QR_MAX_VERSION = 33;

export interface QrMatrix {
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
export function qrEncode(text: string): QrMatrix | null {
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
