"use client";

/**
 * Pure TypeScript, zero-dependency encoders for:
 *  1. ISO/IEC 18004 QR Code (Byte mode, Error Correction Level L, Versions 1-15)
 *  2. GS1 / ISO Code-128 Barcode (Set B + automatic Set C numeric compression)
 */

// ---------------------------------------------------------------------------
// 1. GF(256) Reed-Solomon & ISO 18004 QR Matrix Encoder
// ---------------------------------------------------------------------------
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

interface QrVersionSpec {
  version: number;
  totalData: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  ecPerBlock: number;
  align: number[];
}

// EC Level L table for Versions 1..15 (capacities up to 520 bytes)
const QR_SPECS_L: QrVersionSpec[] = [
  { version: 1, totalData: 19, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0, ecPerBlock: 7, align: [] },
  { version: 2, totalData: 34, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0, ecPerBlock: 10, align: [6, 18] },
  { version: 3, totalData: 55, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0, ecPerBlock: 15, align: [6, 22] },
  { version: 4, totalData: 80, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0, ecPerBlock: 20, align: [6, 26] },
  { version: 5, totalData: 108, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0, ecPerBlock: 26, align: [6, 30] },
  { version: 6, totalData: 136, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0, ecPerBlock: 18, align: [6, 34] },
  { version: 7, totalData: 156, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0, ecPerBlock: 20, align: [6, 22, 38] },
  { version: 8, totalData: 194, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0, ecPerBlock: 24, align: [6, 24, 42] },
  { version: 9, totalData: 232, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0, ecPerBlock: 30, align: [6, 26, 46] },
  { version: 10, totalData: 274, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69, ecPerBlock: 18, align: [6, 28, 50] },
  { version: 11, totalData: 324, g1Blocks: 4, g1Data: 81, g2Blocks: 0, g2Data: 0, ecPerBlock: 20, align: [6, 30, 54] },
  { version: 12, totalData: 370, g1Blocks: 2, g1Data: 92, g2Blocks: 2, g2Data: 93, ecPerBlock: 24, align: [6, 32, 58] },
  { version: 13, totalData: 428, g1Blocks: 4, g1Data: 107, g2Blocks: 0, g2Data: 0, ecPerBlock: 26, align: [6, 34, 62] },
  { version: 14, totalData: 461, g1Blocks: 3, g1Data: 115, g2Blocks: 1, g2Data: 116, ecPerBlock: 30, align: [6, 26, 46, 66] },
  { version: 15, totalData: 523, g1Blocks: 5, g1Data: 87, g2Blocks: 1, g2Data: 88, ecPerBlock: 22, align: [6, 26, 48, 70] },
];

function encodeBchFormat(maskPattern: number): number {
  // EC level L = 01 (bits: 01xxx -> 5 bits)
  const data = (1 << 3) | (maskPattern & 7);
  let d = data << 10;
  const g = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) {
      d ^= g << (i - 10);
    }
  }
  return ((data << 10) | d) ^ 0x5412;
}

function encodeBchVersion(version: number): number {
  let d = version << 12;
  const g = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((d >> i) & 1) {
      d ^= g << (i - 12);
    }
  }
  return (version << 12) | d;
}

function applyMaskRule(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(grid: Uint8Array, size: number): number {
  let penalty = 0;

  // N1: 5+ consecutive same color in row/col
  for (let r = 0; r < size; r++) {
    let runColor = grid[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = grid[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = grid[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = grid[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r * size + c];
      if (
        grid[r * size + c + 1] === v &&
        grid[(r + 1) * size + c] === v &&
        grid[(r + 1) * size + c + 1] === v
      ) {
        penalty += 3;
      }
    }
  }

  // N3: 1011101 with 4 light either side
  const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let matchA = true;
      let matchB = true;
      for (let k = 0; k < 11; k++) {
        const v = grid[r * size + c + k];
        if (v !== patA[k]) matchA = false;
        if (v !== patB[k]) matchB = false;
      }
      if (matchA || matchB) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      let matchA = true;
      let matchB = true;
      for (let k = 0; k < 11; k++) {
        const v = grid[(r + k) * size + c];
        if (v !== patA[k]) matchA = false;
        if (v !== patB[k]) matchB = false;
      }
      if (matchA || matchB) penalty += 40;
    }
  }

  // N4: dark ratio balance
  let dark = 0;
  const total = size * size;
  for (let i = 0; i < total; i++) {
    if (grid[i] === 1) dark++;
  }
  const pct = (dark * 100) / total;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export interface QrMatrix {
  size: number;
  modules: Uint8Array; // 1 = dark, 0 = light (row-major size*size)
}

export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = QR_SPECS_L.find((s) => {
    const ccBits = s.version <= 9 ? 8 : 16;
    const neededBits = 4 + ccBits + bytes.length * 8;
    return neededBits <= s.totalData * 8;
  }) || QR_SPECS_L[QR_SPECS_L.length - 1];

  const version = spec.version;
  const size = version * 4 + 17;
  const ccBits = version <= 9 ? 8 : 16;

  // Build data bit stream
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  const maxBytes = Math.min(bytes.length, spec.totalData - Math.ceil((4 + ccBits) / 8));
  pushBits(maxBytes, ccBits);
  for (let i = 0; i < maxBytes; i++) {
    pushBits(bytes[i], 8);
  }

  const maxBits = spec.totalData * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(spec.totalData);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataBytes[i] = b;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  for (let i = bits.length / 8; i < spec.totalData; i++) {
    dataBytes[i] = padBytes[padIdx % 2];
    padIdx++;
  }

  // Split into RS blocks & interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i++) {
    const blk = dataBytes.subarray(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const blk = dataBytes.subarray(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, spec.ecPerBlock));
  }

  const finalCodewords: number[] = [];
  const maxBlockData = Math.max(spec.g1Data, spec.g2Data);
  for (let i = 0; i < maxBlockData; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalCodewords.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      finalCodewords.push(ec[i]);
    }
  }

  // Place fixed function patterns & build reserved mask
  const baseGrid = new Uint8Array(size * size);
  const reserved = new Uint8Array(size * size);

  const setFixed = (r: number, c: number, val: number) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    baseGrid[r * size + c] = val;
    reserved[r * size + c] = 1;
  };

  const placeFinder = (topR: number, leftC: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = topR + r;
        const cc = leftC + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFixed(rr, cc, inOuter || inInner ? 1 : 0);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    setFixed(6, i, bit);
    setFixed(i, 6, bit);
  }

  // Alignment patterns (skip only the 3 finder corners; timing row/col 6 overlaps are valid)
  const alignCoords = spec.align;
  for (const ar of alignCoords) {
    for (const ac of alignCoords) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 9) ||
        (ar >= size - 9 && ac <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1 ? 1 : 0;
          setFixed(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Dark module
  setFixed(4 * version + 9, 8, 1);

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserved[8 * size + i] = 1;
      reserved[i * size + 8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8 * size + (size - 1 - i)] = 1;
    if (i < 7) reserved[(size - 1 - i) * size + 8] = 1;
  }

  // Version info (V >= 7)
  if (version >= 7) {
    const verBits = encodeBchVersion(version);
    for (let i = 0; i < 18; i++) {
      const bit = (verBits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFixed(r, c, bit);
      setFixed(c, r, bit);
    }
  }

  // Zigzag module bit stream placement order
  const dataPositions: number[] = [];
  let dirUp = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5; // skip vertical timing col
    for (let step = 0; step < size; step++) {
      const r = dirUp ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!reserved[r * size + c]) {
          dataPositions.push(r * size + c);
        }
      }
    }
    dirUp = !dirUp;
  }

  const streamBits: number[] = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i--) streamBits.push((cw >> i) & 1);
  }

  // Evaluate masks 0..7
  let bestGrid = baseGrid;
  let bestPenalty = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(baseGrid);
    for (let idx = 0; idx < dataPositions.length; idx++) {
      const cell = dataPositions[idx];
      const r = Math.floor(cell / size);
      const c = cell % size;
      const bit = idx < streamBits.length ? streamBits[idx] : 0;
      candidate[cell] = bit ^ (applyMaskRule(mask, r, c) ? 1 : 0);
    }

    // Write format info
    const fmt = encodeBchFormat(mask);
    for (let i = 0; i <= 5; i++) {
      candidate[8 * size + i] = (fmt >> (14 - i)) & 1;
    }
    candidate[8 * size + 7] = (fmt >> 8) & 1;
    candidate[8 * size + 8] = (fmt >> 7) & 1;
    candidate[7 * size + 8] = (fmt >> 6) & 1;
    for (let i = 0; i <= 5; i++) {
      candidate[(5 - i) * size + 8] = (fmt >> (5 - i)) & 1;
    }

    for (let i = 0; i <= 6; i++) {
      candidate[(size - 1 - i) * size + 8] = (fmt >> (14 - i)) & 1;
    }
    for (let i = 0; i <= 7; i++) {
      candidate[8 * size + (size - 8 + i)] = (fmt >> (7 - i)) & 1;
    }

    const penalty = computePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestGrid = candidate;
    }
  }

  return { size, modules: bestGrid };
}

// ---------------------------------------------------------------------------
// 2. ISO/IEC 15417 Code-128 Barcode Encoder (Set B + Set C Auto)
// ---------------------------------------------------------------------------
const CODE128_PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232",
];
const CODE128_STOP = "2331112";

export interface BarcodeBars {
  totalModules: number;
  bars: Array<{ x: number; width: number }>;
}

export function encodeCode128(text: string): BarcodeBars {
  const safeText = text.replace(/[^\x20-\x7e]/g, " ") || "ROBOBEE-ID";
  const codes: number[] = [];

  // Use Set C for leading/contiguous digit pairs >= 4 digits, else Set B
  let idx = 0;
  let mode: "B" | "C" = /^\d{4,}/.test(safeText) ? "C" : "B";
  codes.push(mode === "C" ? 105 : 104); // Start C or Start B

  while (idx < safeText.length) {
    if (mode === "C") {
      if (/^\d{2}/.test(safeText.slice(idx))) {
        codes.push(parseInt(safeText.slice(idx, idx + 2), 10));
        idx += 2;
      } else {
        mode = "B";
        codes.push(100); // Switch to Code B
      }
    } else {
      const digitRun = safeText.slice(idx).match(/^\d{4,}/);
      if (digitRun && digitRun[0].length >= 4) {
        const usablePairs = Math.floor(digitRun[0].length / 2) * 2;
        if (usablePairs >= 4) {
          mode = "C";
          codes.push(99); // Switch to Code C
          continue;
        }
      }
      codes.push(safeText.charCodeAt(idx) - 32);
      idx += 1;
    }
  }

  let check = codes[0];
  for (let i = 1; i < codes.length; i++) {
    check += codes[i] * i;
  }
  codes.push(check % 103);

  const widthString = codes.map((c) => CODE128_PATTERNS[c]).join("") + CODE128_STOP;
  const bars: Array<{ x: number; width: number }> = [];
  let cursor = 0;
  for (let i = 0; i < widthString.length; i++) {
    const w = Number(widthString[i]);
    if (i % 2 === 0) {
      bars.push({ x: cursor, width: w });
    }
    cursor += w;
  }
  return { totalModules: cursor, bars };
}
