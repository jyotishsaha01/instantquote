import sharp from "sharp";

export interface DecodedQrResult {
  text: string;
  size: number;
  version: number;
  maskPattern: number;
  quietZoneModules: number;
  contrastRatio?: number;
}

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/**
 * Verifies Reed-Solomon error-free codeword integrity (zero syndrome check) or
 * identifies corrupted blocks when image noise/damage is present.
 */
function verifyRsZeroSyndrome(block: Uint8Array, ecCount: number): boolean {
  // Build generator polynomial for ecCount roots alpha^0 .. alpha^(ecCount-1)
  let gen = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
    }
    gen = next;
  }
  const rem = new Uint8Array(block);
  const dataLen = block.length - ecCount;
  for (let i = 0; i < dataLen; i += 1) {
    const factor = rem[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      rem[i + j] ^= gfMul(factor, gen[j]);
    }
  }
  for (let i = dataLen; i < rem.length; i += 1) {
    if (rem[i] !== 0) return false;
  }
  return true;
}

// ISO 18004 EC Level M block geometry by Version 1..8: [totalCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2]
const VERSION_M_PARAMS: Record<number, [number, number, number, number, number, number]> = {
  1: [26, 10, 1, 16, 0, 0],
  2: [44, 16, 1, 28, 0, 0],
  3: [70, 26, 1, 44, 0, 0],
  4: [100, 18, 2, 32, 0, 0],
  5: [134, 24, 2, 43, 0, 0],
  6: [172, 16, 4, 27, 0, 0],
  7: [196, 18, 4, 31, 0, 0],
  8: [242, 22, 2, 38, 2, 39],
};

// EC Level L fallback table [totalCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2]
const VERSION_L_PARAMS: Record<number, [number, number, number, number, number, number]> = {
  1: [26, 7, 1, 19, 0, 0],
  2: [44, 10, 1, 34, 0, 0],
  3: [70, 15, 1, 55, 0, 0],
  4: [100, 20, 1, 80, 0, 0],
  5: [134, 26, 1, 108, 0, 0],
  6: [172, 18, 2, 68, 0, 0],
  7: [196, 20, 2, 78, 0, 0],
  8: [242, 24, 2, 97, 0, 0],
};

const ALIGNMENT_CENTERS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
};

function isFunctionModule(r: number, c: number, size: number, version: number): boolean {
  if (r <= 8 && c <= 8) return true;
  if (r <= 8 && c >= size - 8) return true;
  if (r >= size - 8 && c <= 8) return true;
  if (r === 6 || c === 6) return true;
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  for (const ar of centers) {
    for (const ac of centers) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      if (Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2) return true;
    }
  }
  if (version >= 7) {
    if (r >= size - 11 && r <= size - 9 && c <= 5) return true;
    if (c >= size - 11 && c <= size - 9 && r <= 5) return true;
  }
  return false;
}

function maskBit(mask: number, r: number, c: number): boolean {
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

export function decodeQrMatrix(matrix: boolean[][], quietZoneModules = 4, contrastRatio?: number): DecodedQrResult {
  const size = matrix.length;
  const version = (size - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 8) {
    throw new Error(`Unsupported QR matrix dimension ${size}x${size} (version=${version})`);
  }

  // Read top-left format bits (row 8 cols 0..8 skip 6, col 8 rows 7..0 skip 6)
  let rawFmt = 0;
  for (let c = 0; c <= 5; c += 1) rawFmt = (rawFmt << 1) | (matrix[8][c] ? 1 : 0);
  rawFmt = (rawFmt << 1) | (matrix[8][7] ? 1 : 0);
  rawFmt = (rawFmt << 1) | (matrix[8][8] ? 1 : 0);
  rawFmt = (rawFmt << 1) | (matrix[7][8] ? 1 : 0);
  for (let r = 5; r >= 0; r -= 1) rawFmt = (rawFmt << 1) | (matrix[r][8] ? 1 : 0);
  const fmt = rawFmt ^ 0x5412;
  const ecLevelBits = (fmt >> 13) & 0x3; // 1=L, 0=M, 3=Q, 2=H
  const maskPattern = (fmt >> 10) & 0x7;

  const paramTable = ecLevelBits === 0 ? VERSION_M_PARAMS : ecLevelBits === 1 ? VERSION_L_PARAMS : null;
  if (!paramTable || !paramTable[version]) {
    throw new Error(`Unsupported QR EC bits=${ecLevelBits} or version=${version}`);
  }
  const [totalCw, ecPerBlock, b1, d1, b2, d2] = paramTable[version];

  // Traverse zig-zag columns right-to-left skipping vertical timing col 6
  const codewords: number[] = [];
  let currentByte = 0;
  let bitIdx = 0;
  let upward = true;
  for (let rightCol = size - 1; rightCol > 0; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = rightCol - dc;
        if (isFunctionModule(r, c, size, version)) continue;
        const dark = matrix[r][c] !== maskBit(maskPattern, r, c);
        currentByte = (currentByte << 1) | (dark ? 1 : 0);
        bitIdx += 1;
        if (bitIdx === 8) {
          codewords.push(currentByte);
          currentByte = 0;
          bitIdx = 0;
        }
      }
    }
    upward = !upward;
  }

  // De-interleave blocks & verify Reed-Solomon zero syndrome on every block
  const blocks: Uint8Array[] = [];
  for (let i = 0; i < b1; i += 1) blocks.push(new Uint8Array(d1 + ecPerBlock));
  for (let i = 0; i < b2; i += 1) blocks.push(new Uint8Array(d2 + ecPerBlock));

  let cwPtr = 0;
  const maxDataLen = Math.max(d1, d2);
  for (let k = 0; k < maxDataLen; k += 1) {
    for (let bi = 0; bi < blocks.length; bi += 1) {
      const dataLen = bi < b1 ? d1 : d2;
      if (k < dataLen) blocks[bi][k] = codewords[cwPtr++];
    }
  }
  for (let k = 0; k < ecPerBlock; k += 1) {
    for (let bi = 0; bi < blocks.length; bi += 1) {
      const dataLen = bi < b1 ? d1 : d2;
      blocks[bi][dataLen + k] = codewords[cwPtr++];
    }
  }

  const dataStream: number[] = [];
  for (let bi = 0; bi < blocks.length; bi += 1) {
    if (!verifyRsZeroSyndrome(blocks[bi], ecPerBlock)) {
      throw new Error(`QR RS parity verification failed for block ${bi} (totalCw=${totalCw}).`);
    }
    const dataLen = bi < b1 ? d1 : d2;
    for (let k = 0; k < dataLen; k += 1) dataStream.push(blocks[bi][k]);
  }

  // Parse bit stream (supports Mode 4 Byte segment)
  let bitPos = 0;
  const readBits = (n: number): number => {
    let val = 0;
    for (let i = 0; i < n; i += 1) {
      const byte = dataStream[Math.floor(bitPos / 8)] ?? 0;
      const bit = (byte >> (7 - (bitPos % 8))) & 1;
      val = (val << 1) | bit;
      bitPos += 1;
    }
    return val;
  };

  const outBytes: number[] = [];
  while (bitPos + 4 <= dataStream.length * 8) {
    const mode = readBits(4);
    if (mode === 0) break;
    if (mode !== 4) throw new Error(`Unsupported QR segment mode ${mode} (expected byte mode 4).`);
    const count = readBits(8);
    for (let i = 0; i < count; i += 1) outBytes.push(readBits(8));
  }

  return {
    text: Buffer.from(outBytes).toString("utf8"),
    size,
    version,
    maskPattern,
    quietZoneModules,
    ...(contrastRatio !== undefined ? { contrastRatio } : {}),
  };
}

/**
 * Decodes PNG QR image data URL or buffer using sharp grayscale sampling + ISO 18004 decoder.
 */
export async function decodePngQr(dataUrlOrBuffer: string | Buffer): Promise<DecodedQrResult> {
  const buf =
    typeof dataUrlOrBuffer === "string"
      ? Buffer.from(dataUrlOrBuffer.replace(/^data:image\/png;base64,/iu, ""), "base64")
      : dataUrlOrBuffer;

  const { data, info } = await sharp(buf).grayscale().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  if (w !== h || w < 40) throw new Error(`Invalid PNG QR dimensions: ${w}x${h}`);

  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < data.length; i += 1) {
    if (data[i] < minLum) minLum = data[i];
    if (data[i] > maxLum) maxLum = data[i];
  }
  const threshold = (minLum + maxLum) / 2;
  const contrastRatio = Number((((maxLum / 255 + 0.05) / (minLum / 255 + 0.05))).toFixed(2));

  // Find bounding box of dark modules
  let minX = w;
  let minY = h;
  let maxX = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (data[y * w + x] < threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
      }
    }
  }
  if (maxX <= minX) throw new Error("PNG QR contains no dark modules.");

  // Top-left finder dark bar is exactly 7 modules wide
  let finderRun = 0;
  for (let x = minX; x <= maxX && data[minY * w + x] < threshold; x += 1) finderRun += 1;
  const modulePx = finderRun / 7;
  const symbolSpan = maxX - minX + 1;
  const rawCount = Math.round(symbolSpan / modulePx);
  // Snap to valid QR size 4*V + 17
  const size = Math.round((rawCount - 17) / 4) * 4 + 17;
  const exactModulePx = symbolSpan / size;
  const quietZoneModules = Number((minX / exactModulePx).toFixed(1));

  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    const py = Math.min(h - 1, Math.floor(minY + (r + 0.5) * exactModulePx));
    for (let c = 0; c < size; c += 1) {
      const px = Math.min(w - 1, Math.floor(minX + (c + 0.5) * exactModulePx));
      row.push(data[py * w + px] < threshold);
    }
    matrix.push(row);
  }
  return decodeQrMatrix(matrix, quietZoneModules, contrastRatio);
}

/**
 * Decodes an SVG QR string or data URI (`data:image/svg+xml,...`) independently into its payload.
 */
export function decodeSvgQr(svgDataUriOrXml: string): DecodedQrResult {
  let xml = svgDataUriOrXml.trim();
  if (xml.startsWith("data:image/svg+xml")) {
    const comma = xml.indexOf(",");
    const payload = xml.slice(comma + 1);
    xml = xml.slice(0, comma).includes("base64")
      ? Buffer.from(payload, "base64").toString("utf8")
      : decodeURIComponent(payload);
  }

  const vbMatch = xml.match(/viewBox="0 0 (\d+) (\d+)"/u);
  if (!vbMatch) throw new Error("SVG QR missing integer viewBox.");
  let totalDim = Number(vbMatch[1]);

  // Parse path or rect dark coordinates
  const coords: Array<[number, number]> = [];
  const pathMatch = xml.match(/<path[^>]*d="([^"]+)"/u);
  let moduleSize = 1;
  if (pathMatch) {
    for (const m of pathMatch[1].matchAll(/M(\d+)[,](\d+)h(\d+)v(\d+)h-\d+z/giu)) {
      moduleSize = Number(m[3]);
      coords.push([Number(m[1]) / moduleSize, Number(m[2]) / moduleSize]);
    }
  }
  for (const rect of xml.matchAll(/<rect\b[^>]*>/giu)) {
    const tag = rect[0];
    const xMatch = tag.match(/\bx="(\d+)"/u);
    const yMatch = tag.match(/\by="(\d+)"/u);
    const fillMatch = tag.match(/\bfill="([^"]+)"/u);
    const fill = fillMatch?.[1].toLowerCase();
    if (xMatch && yMatch && (!fill || ["#000", "black", "#000000"].includes(fill))) {
      coords.push([Number(xMatch[1]), Number(yMatch[1])]);
    }
  }
  if (moduleSize > 1) totalDim /= moduleSize;
  if (!coords.length) throw new Error("SVG QR contains no recognizable dark modules.");

  const minCoord = Math.min(...coords.map(([x, y]) => Math.min(x, y)));
  const maxCoord = Math.max(...coords.map(([x, y]) => Math.max(x, y)));
  const size = maxCoord - minCoord + 1;
  const quietZone = Math.min(minCoord, totalDim - 1 - maxCoord);

  const matrix: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const [x, y] of coords) {
    const c = x - minCoord;
    const r = y - minCoord;
    if (r >= 0 && r < size && c >= 0 && c < size) matrix[r][c] = true;
  }
  return decodeQrMatrix(matrix, quietZone);
}
