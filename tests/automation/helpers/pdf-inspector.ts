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
    for (const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f\s]+)>/giu)) {
      map.set(Number.parseInt(pair[1], 16), decodeUtf16Hex(pair[2]));
    }
  }
  for (const block of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/gu)) {
    for (const range of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f\s]+)>|\[([^\]]*)\])/giu)) {
      const start = Number.parseInt(range[1], 16);
      const end = Number.parseInt(range[2], 16);
      if (start > 0xffff || end > 0xffff) continue;
      if (range[4] !== undefined) {
        const glyphs = [...range[4].matchAll(/<([0-9a-f\s]+)>/giu)];
        for (let offset = 0; offset < glyphs.length && start + offset <= end; offset += 1) {
          map.set(start + offset, decodeUtf16Hex(glyphs[offset][1]));
        }
      } else {
        const destination = range[3].replace(/\s+/gu, "");
        const initial = BigInt("0x" + destination);
        for (let code = start; code <= end; code += 1) {
          const target = (initial + BigInt(code - start)).toString(16).padStart(destination.length, "0");
          map.set(code, decodeUtf16Hex(target));
        }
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
      out += ch ?? "\uFFFD";
      if (ch !== undefined) hits += 1;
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
function extractContentStreamText(streamText: string, cmaps: Map<string, Map<number, string>>): string {
  const parts: string[] = [];
  let cmap = new Map<number, string>();
  const operators = /\/([\w.-]+)\s+[-\d.]+\s+Tf|\(([^()]*)\)\s*Tj|<([0-9a-fA-F]+)>\s*Tj|\[([^\]]*)\]\s*TJ/gu;
  for (const m of streamText.matchAll(operators)) {
    if (m[1] !== undefined) cmap = cmaps.get(m[1]) ?? new Map();
    else if (m[2] !== undefined) parts.push(decodeLiteralToken(m[2]));
    else if (m[3] !== undefined) parts.push(decodeHexToken(m[3], cmap));
    else if (m[4] !== undefined) {
      let row = "";
      for (const item of m[4].matchAll(/\(([^()]*)\)|<([0-9a-fA-F]+)>/gu)) {
        row += item[1] !== undefined ? decodeLiteralToken(item[1]) : decodeHexToken(item[2], cmap);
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

  const objects = new Map<string, string>();
  const streams = new Map<string, string>();
  const pages: string[] = [];
  for (const [, id, body] of latin.matchAll(/(?:^|\n)(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj\b/gu)) {
    const match = /^(.*?)\r?\nstream\r?\n([\s\S]*)\r?\nendstream$/su.exec(body);
    const dict = match?.[1] ?? body;
    objects.set(id, dict);
    if (/\/Type\s*\/Page\b/u.test(dict)) pages.push(dict);
    if (!match) continue;
    const bytes = Buffer.from(match[2], "latin1");
    streams.set(id, /\/FlateDecode\b/u.test(dict)
      ? inflateSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }).toString("latin1")
      : match[2]);
  }

  // PDFKit stores values from the document Info dictionary as indirect string objects.
  const infoId = latin.match(/\/Info\s+(\d+) 0 R\b/u)?.[1];
  const info = infoId ? objects.get(infoId) ?? "" : latin;
  const titleId = info.match(/\/Title\s+(\d+) 0 R\b/u)?.[1];
  const titleSource = titleId ? objects.get(titleId) ?? "" : info;
  const title = titleId
    ? /^\s*(\((?:\\.|[^\\)])*\)|<[0-9a-fA-F]+>)\s*$/u.exec(titleSource)?.[1]
    : /\/Title\s*(\((?:\\.|[^\\)])*\)|<[0-9a-fA-F]+>)/u.exec(titleSource)?.[1];
  let infoTitle: string | null = null;
  if (title?.startsWith("(")) {
    infoTitle = decodeLiteralToken(title.slice(1, -1));
  } else if (title) {
    const bytes = Buffer.from(title.slice(1, -1), "hex");
    infoTitle = bytes[0] === 0xfe && bytes[1] === 0xff
      ? bytes.subarray(2).swap16().toString("utf16le")
      : bytes.toString("latin1");
  }

  const contentTexts = pages.map((page) => {
    const contents = page.match(/\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/u)?.[1] ?? "";
    const resourceId = page.match(/\/Resources\s+(\d+) 0 R/u)?.[1];
    const resources = resourceId ? objects.get(resourceId) ?? "" : page;
    const fontTable = resources.match(/\/Font\s*<<([\s\S]*?)>>/u)?.[1] ?? "";
    const cmaps = new Map<string, Map<number, string>>();
    for (const [, name, fontId] of fontTable.matchAll(/\/([\w.-]+)\s+(\d+) 0 R/gu)) {
      const cmapId = objects.get(fontId)?.match(/\/ToUnicode\s+(\d+) 0 R/u)?.[1];
      const cmapText = cmapId ? streams.get(cmapId) : undefined;
      if (cmapText) cmaps.set(name, parseToUnicodeCmap(cmapText));
    }
    return [...contents.matchAll(/(\d+) 0 R/gu)]
      .map(([, ref]) => extractContentStreamText(streams.get(ref) ?? "", cmaps)).join(" ");
  });

  return {
    header,
    hasEof,
    pageCount: pageMatches.length,
    streamCount: streams.size,
    fontCount,
    imageCount,
    infoTitle,
    pagesText: contentTexts,
    fullText: contentTexts.join("\n"),
  };
}
