import { inflateSync } from "node:zlib";

export interface InspectedPdfResult {
  header: string;
  hasEof: boolean;
  pageCount: number;
  streamCount: number;
  fontCount: number;
  imageCount: number;
  infoTitle: string | null;
  pagesText: string[];
  fullText: string;
}

function parseToUnicodeCmap(cmapText: string): Map<number, string> {
  const map = new Map<number, string>();
  const decodeUtf16Hex = (hex: string): string => {
    const clean = hex.replace(/\s+/gu, "");
    let out = "";
    for (let i = 0; i + 3 < clean.length; i += 4) {
      out += String.fromCharCode(Number.parseInt(clean.slice(i, i + 4), 16));
    }
    return out;
  };

  for (const block of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/gu)) {
    for (const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/giu)) {
      map.set(Number.parseInt(pair[1], 16), decodeUtf16Hex(pair[2]));
    }
  }
  for (const block of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/gu)) {
    for (const range of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]+)>/giu)) {
      const start = Number.parseInt(range[1], 16);
      const end = Number.parseInt(range[2], 16);
      let dst = Number.parseInt(range[3], 16);
      for (let code = start; code <= end; code += 1) {
        map.set(code, String.fromCharCode(dst));
        dst += 1;
      }
    }
  }
  return map;
}

function decodeHexToken(hex: string, cmap: Map<number, string>): string {
  const clean = hex.replace(/\s+/gu, "");
  // Try 2-byte glyph IDs first (standard PDFKit CID/Identity-H custom TTF encoding)
  if (clean.length % 4 === 0 && cmap.size > 0) {
    let out = "";
    let hits = 0;
    for (let i = 0; i < clean.length; i += 4) {
      const gid = Number.parseInt(clean.slice(i, i + 4), 16);
      const ch = cmap.get(gid);
      if (ch !== undefined) {
        out += ch;
        hits += 1;
      }
    }
    if (hits > 0) return out;
  }
  // Fallback 1-byte code map or ASCII
  let out = "";
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = Number.parseInt(clean.slice(i, i + 2), 16);
    out += cmap.get(code) ?? (code >= 32 && code < 127 ? String.fromCharCode(code) : "");
  }
  return out;
}

function decodeLiteralToken(literal: string): string {
  return literal
    .replaceAll("\\(", "(")
    .replaceAll("\\)", ")")
    .replaceAll("\\\\", "\\")
    .replaceAll("\\r", "\r")
    .replaceAll("\\n", "\n");
}

/**
 * Extracts readable text segments from a decompressed PDF content stream.
 */
function extractContentStreamText(streamText: string, mergedCmap: Map<number, string>): string {
  const parts: string[] = [];
  for (const m of streamText.matchAll(/\(([^()]*)\)\s*Tj|<([0-9a-fA-F]+)>\s*Tj|\[([^\]]*)\]\s*TJ/gu)) {
    if (m[1] !== undefined) {
      parts.push(decodeLiteralToken(m[1]));
    } else if (m[2] !== undefined) {
      parts.push(decodeHexToken(m[2], mergedCmap));
    } else if (m[3] !== undefined) {
      let row = "";
      for (const item of m[3].matchAll(/\(([^()]*)\)|<([0-9a-fA-F]+)>/gu)) {
        if (item[1] !== undefined) row += decodeLiteralToken(item[1]);
        else if (item[2] !== undefined) row += decodeHexToken(item[2], mergedCmap);
      }
      if (row) parts.push(row);
    }
  }
  return parts.join(" ");
}

/**
 * Independently inspects PDF structure, page count, font/image objects,
 * metadata title, and decoded text content using Node built-in zlib.
 */
export function inspectPdfBuffer(buf: Buffer): InspectedPdfResult {
  const latin = buf.toString("latin1");
  const header = latin.slice(0, 8);
  if (!header.startsWith("%PDF-1.")) {
    throw new Error(`Invalid PDF header: "${header}"`);
  }
  const hasEof = latin.trimEnd().endsWith("%%EOF");

  const pageMatches = [...latin.matchAll(/\/Type\s*\/Page\b(?!s)/gu)];
  const fontCount = [...latin.matchAll(/\/Type\s*\/Font\b/gu)].length;
  const imageCount = [...latin.matchAll(/\/Subtype\s*\/Image\b/gu)].length;

  let infoTitle: string | null = null;
  const titleHex = latin.match(/\/Title\s*<([0-9a-fA-F]+)>/u);
  const titleLit = latin.match(/\/Title\s*\(([^)]*)\)/u);
  if (titleHex) {
    const clean = titleHex[1].replace(/^feff/iu, "");
    let s = "";
    for (let i = 0; i + 3 < clean.length; i += 4) {
      s += String.fromCharCode(Number.parseInt(clean.slice(i, i + 4), 16));
    }
    infoTitle = s;
  } else if (titleLit) {
    infoTitle = decodeLiteralToken(titleLit[1]);
  }

  // Decompress all streams cleanly
  const decompressedStreams: string[] = [];
  const mergedCmap = new Map<number, string>();
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)endstream/gu;

  for (const m of latin.matchAll(streamRegex)) {
    const dict = m[1];
    const rawBody = Buffer.from(m[2].replace(/\r?\n$/u, ""), "latin1");
    let text: string;
    if (dict.includes("/FlateDecode")) {
      try {
        text = inflateSync(rawBody).toString("latin1");
      } catch {
        continue;
      }
    } else {
      text = rawBody.toString("latin1");
    }
    decompressedStreams.push(text);
    if (text.includes("begincmap") || text.includes("beginbfchar") || text.includes("beginbfrange")) {
      for (const [k, v] of parseToUnicodeCmap(text)) {
        mergedCmap.set(k, v);
      }
    }
  }

  const contentTexts = decompressedStreams
    .filter((s) => s.includes("BT") && (s.includes("Tj") || s.includes("TJ")))
    .map((s) => extractContentStreamText(s, mergedCmap))
    .filter((s) => s.trim().length > 0);

  return {
    header,
    hasEof,
    pageCount: pageMatches.length,
    streamCount: decompressedStreams.length,
    fontCount,
    imageCount,
    infoTitle,
    pagesText: contentTexts,
    fullText: contentTexts.join("\n"),
  };
}
