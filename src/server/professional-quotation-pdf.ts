import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { create, type Font, type GlyphRun } from "fontkit";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { readableBrandText } from "../domain/branding.ts";
import { currencyDigits, minorDecimal } from "../domain/currency.ts";
import type { FormalQuotation } from "../domain/formal-quotation";
import { quotationMonogram } from "../domain/quotation-popup.ts";
import { quotationPdfAppearance, type QuotationPdfSettings } from "../domain/quotation-pdf-settings.ts";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps.ts";

export class UnsupportedQuotationGlyphs extends Error {}

const paperWidth = 595.28;
const paperHeight = 841.89;
const margin = 43;
const contentWidth = paperWidth - 2 * margin;
const bottom = 777;
const fonts = {
  sans: "geist-regular.ttf",
  serif: "source-serif-4-regular.ttf",
  italic: "source-serif-4-italic.ttf",
  japanese: "quotation-japanese.ttf",
} as const;
type Typeface = keyof typeof fonts;
type Face = { key: Typeface; data: Buffer; face: Font };
const faceCache = new Map<Typeface, Promise<Face>>();
async function loadFace(key: Typeface): Promise<Face> {
  const data = await readFile(join(process.cwd(), "src/server/assets", fonts[key]));
  const face = create(data);
  if (!("hasGlyphForCodePoint" in face)) throw new Error("Expected a single quotation font.");
  return { key, data, face };
}
function font(key: Typeface) {
  const cached = faceCache.get(key);
  if (cached) return cached;
  const loaded = loadFace(key);
  faceCache.set(key, loaded);
  return loaded;
}

type TextRun = { value: string; font: Face; layout: GlyphRun };
type Mark =
  | { kind: "rect"; x: number; y: number; width: number; height: number; color: string }
  | { kind: "ring"; x: number; y: number; radius: number; color: string }
  | { kind: "text"; x: number; y: number; size: number; color: string; runs: TextRun[] }
  | { kind: "logo"; x: number; y: number; width: number; height: number };
type Logo = { data: Buffer; width: number; height: number };
type PagePlan = { pages: Mark[][]; logo?: Logo };

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });
const ignorable = /[\p{Default_Ignorable_Code_Point}]/gu;

async function normalizeLogo(logo?: Buffer): Promise<Logo | undefined> {
  if (!logo) return;
  const { data, info } = await sharp(logo, { limitInputPixels: 4_000_000 }).resize(168, 168, {
    fit: "inside", withoutEnlargement: true,
  }).png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function planQuotation(quotation: FormalQuotation, settings: QuotationPdfSettings, isDraft: boolean, sourceLogo?: Buffer): Promise<PagePlan> {
  const appearance = quotationPdfAppearance(quotation, settings);
  const elegant = appearance.style === "elegant";
  const background = elegant ? "#fcf9f3" : "#ffffff";
  const ink = elegant ? "#40352c" : "#172521";
  const muted = elegant ? "#655d53" : "#475569";
  const color = appearance.color;
  const onColor = readableBrandText(color);
  const ruleColor = elegant ? "#e1d7ca" : "#dce5e0";
  const japaneseText = [quotation.title, quotation.businessName, quotation.businessEmail, quotation.customerName, quotation.customerEmail,
    quotation.terms, appearance.industry, appearance.introduction, appearance.thankYou, ...Object.values(quotation.businessDetails ?? {}),
    ...quotation.lines.flatMap(({ label, itemLabel }) => [label, itemLabel]), quotation.locale].some((value) =>
      value && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u30ff\uff00-\uffef]|^ja(?:-|$)/iu.test(value));
  const [preferred, sans, farewell, logo, japanese] = await Promise.all([
    font(elegant ? "serif" : "sans"), font("sans"), font(elegant ? "italic" : "sans"), normalizeLogo(appearance.initials ? sourceLogo : undefined),
    japaneseText ? font("japanese") : undefined,
  ]);
  const locale = quotation.locale;
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: quotation.currency, numberingSystem: "latn" });
  const amount = (units: number | bigint) => currency.format(minorDecimal(units, currencyDigits[quotation.currency]));
  const validity = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(quotation.validUntil));
  const pages: Mark[][] = [];
  let active: Mark[];
  let y = margin;

  function shape(input: string, primary = preferred): TextRun[] {
    const text = input.normalize("NFC").replace(ignorable, "").replaceAll("\t", " ");
    if (!text) return [];
    const chunks: { value: string; font: Face }[] = [];
    for (const { segment } of graphemes.segment(text)) {
      const supports = ({ face }: Face) => Array.from(segment).every((character) => face.hasGlyphForCodePoint(character.codePointAt(0)!));
      const chosen = supports(primary) ? primary : supports(sans) ? sans : japanese && supports(japanese) ? japanese : null;
      if (!chosen) throw new UnsupportedQuotationGlyphs();
      const prior = chunks.at(-1);
      if (prior?.font === chosen) prior.value += segment;
      else chunks.push({ value: segment, font: chosen });
    }
    return chunks.map((entry) => ({ ...entry, layout: entry.font.face.layout(entry.value) }));
  }

  function advance(runs: TextRun[], size: number) {
    return runs.reduce((width, run) => width + run.layout.advanceWidth * size / run.font.face.unitsPerEm, 0);
  }

  function line(value: string, left: number, top: number, width: number, size: number, textColor = ink,
    align: "left" | "center" | "right" = "left", face = preferred) {
    const runs = shape(value, face);
    const remainder = width - advance(runs, size);
    const x = left + (align === "center" ? remainder / 2 : align === "right" ? remainder : 0);
    active.push({ kind: "text", x, y: top + size, color: textColor, size, runs });
  }

  function wrap(text: string, width: number, size: number, face = preferred) {
    const lines: string[] = [];
    const fits = (value: string) => advance(shape(value, face), size) <= width;
    for (const part of text.split(/\r?\n/u)) {
      let current = "";
      for (const word of part.trim().split(/\s+/u)) {
        const joined = current ? current + " " + word : word;
        if (fits(joined)) { current = joined; continue; }
        if (current) lines.push(current);
        current = "";
        for (const { segment } of graphemes.segment(word)) {
          if (current && !fits(current + segment)) { lines.push(current); current = ""; }
          current += segment;
        }
      }
      lines.push(current);
    }
    return lines;
  }

  function rect(x: number, top: number, width: number, height: number, fill: string) {
    active.push({ kind: "rect", x, y: top, width, height, color: fill });
  }

  function page() {
    active = [];
    pages.push(active);
    y = margin;
    rect(0, 0, paperWidth, paperHeight, background);
    rect(0, 0, paperWidth, 6, color);
    if (isDraft) {
      line("DRAFT", margin, 353, contentWidth, 102, elegant ? "#f2ece1" : "#eff3f2", "center", sans);
      line("DRAFT · NOT ISSUED", margin, 17, contentWidth, 9, muted, "right", sans);
    }
    if (pages.length > 1) {
      line(quotation.businessName, margin, y, contentWidth, 12);
      y += 25;
    }
  }

  function ensure(height: number) {
    if (y + height <= bottom) return false;
    page();
    return true;
  }

  function paragraph(value: string, size = 11, textColor = ink, align: "left" | "center" = "left", face = preferred) {
    for (const text of wrap(value, contentWidth, size, face)) {
      ensure(size + 6);
      line(text, margin, y, contentWidth, size, textColor, align, face);
      y += size + 5;
    }
  }

  page();
  const headerAlign = elegant ? "center" : "left";
  if (appearance.initials) {
    const size = 45;
    const x = elegant ? (paperWidth - size) / 2 : margin;
    if (logo) {
      const scale = size / Math.max(logo.width, logo.height);
      const width = logo.width * scale;
      const height = logo.height * scale;
      active!.push({ kind: "logo", x: x + (size - width) / 2, y: y + (size - height) / 2, width, height });
    } else {
      for (const radius of [22, 19]) active!.push({ kind: "ring", x: x + 22.5, y: y + 22.5, radius, color });
      line(quotationMonogram(quotation.businessName), x, y + 14, size, 13, ink, "center");
    }
    y += 52;
  }
  paragraph(quotation.businessName, 28, ink, headerAlign);
  if (appearance.industry) paragraph(appearance.industry.toLocaleUpperCase(locale), 9, muted, headerAlign);
  for (const detail of [quotation.businessEmail, quotation.businessDetails?.address, quotation.businessDetails?.website,
    quotation.businessDetails?.taxRegistration && "Tax registration " + quotation.businessDetails.taxRegistration]) {
    if (detail) paragraph(detail, 9.5, muted, headerAlign);
  }
  y += 8;
  rect(margin, y, contentWidth, 1, color);
  y += 16;

  const sideWidth = contentWidth / 2 - 12;
  const right = margin + contentWidth - sideWidth;
  const detailsY = y;
  line("PREPARED FOR", margin, y, sideWidth, 8.7, muted, "left", sans);
  y += 14;
  for (const [value, size] of [[quotation.customerName, 13], [quotation.customerEmail, 10]] as const) {
    if (value) {
      for (const wrapped of wrap(value, sideWidth, size)) {
        line(wrapped, margin, y, sideWidth, size);
        y += size + 4;
      }
    }
  }
  const customerEnd = y;
  y = detailsY;
  line(`QUOTATION · VERSION ${quotation.revision}`, right, y, sideWidth, 8.7, muted, "right", sans);
  y += 14;
  line(quotation.id, right, y, sideWidth, 8.1, ink, "right", sans);
  y += 14;
  if (!isDraft) {
    const date = formatWorkspaceTimestamp(quotation.issuedAt, quotation);
    for (const wrapped of wrap(`Issued ${date}`, sideWidth, 9.5)) {
      line(wrapped, right, y, sideWidth, 9.5, muted, "right");
      y += 14;
    }
  }
  for (const wrapped of wrap(`Valid through ${validity}`, sideWidth, 9.5)) {
    line(wrapped, right, y, sideWidth, 9.5, muted, "right");
    y += 14;
  }
  y = Math.max(customerEnd, y) + 13;
  paragraph(quotation.title, 19);
  if (appearance.introduction) {
    y += 4;
    paragraph(appearance.introductionHeading, 13);
    paragraph(appearance.introduction, 10.5, muted);
  }
  y += 10;

  const amountWidth = 142;
  const descriptionWidth = contentWidth - amountWidth - 24;
  const rowHeader = () => {
    rect(margin, y, contentWidth, 25, color);
    line("DESCRIPTION", margin + 11, y + 7, descriptionWidth, 8.8, onColor, "left", sans);
    line("AMOUNT", margin + contentWidth - amountWidth - 11, y + 7, amountWidth, 8.8, onColor, "right", sans);
    y += 25;
  };
  const priced = quotation.lines.filter(({ kind, cents }) => kind !== "tax" && kind !== "discount" && kind !== "tip" && !(cents < 0 && !kind));
  const sums = { subtotal: 0n, discount: 0n, tax: 0n, tip: 0n };
  for (const item of quotation.lines) {
    if (item.kind === "tax") sums.tax += BigInt(item.cents);
    else if (item.kind === "tip") sums.tip += BigInt(item.cents);
    else if (item.kind === "discount" || (item.cents < 0 && !item.kind)) sums.discount += BigInt(item.cents);
    else sums.subtotal += BigInt(item.cents);
  }

  ensure(66);
  rowHeader();
  for (const item of priced) {
    const text = wrap(item.itemLabel ?? item.label, descriptionWidth, 10.5);
    const height = text.length * 15 + (item.quantity && item.unitCents !== undefined ? 12 : 0) + 12;
    if (ensure(height)) rowHeader();
    const top = y + 6;
    for (const [index, wrapped] of text.entries()) line(wrapped, margin + 11, top + index * 15, descriptionWidth, 10.5);
    if (item.quantity && item.unitCents !== undefined) {
      line(`Qty ${item.quantity} × ${amount(item.unitCents)}`, margin + 11, top + text.length * 15, descriptionWidth, 8.5, muted, "left", sans);
    }
    line(amount(item.cents), margin + contentWidth - amountWidth - 11, top, amountWidth, 10.5, ink, "right");
    y += height;
    rect(margin, y, contentWidth, .55, ruleColor);
  }
  const totals: [string, bigint][] = [["Subtotal", sums.subtotal], ["Discount", sums.discount], ["Tax", sums.tax]];
  if (sums.tip) totals.push(["Voluntary tip", sums.tip]);
  ensure(totals.length * 16 + 58);
  y += 10;
  for (const [label, units] of totals) {
    line(label, margin + contentWidth / 2, y, contentWidth / 2 - amountWidth, 10, muted);
    line(amount(units), margin + contentWidth - amountWidth - 11, y, amountWidth, 10, ink, "right");
    y += 16;
  }
  y += 5;
  rect(margin, y, contentWidth, 36, color);
  line("TOTAL QUOTATION", margin + 11, y + 5, 185, 10, onColor, "left", sans);
  line(`Currency: ${quotation.currency}`, margin + 11, y + 20, 185, 8.5, onColor, "left", sans);
  line(amount(quotation.totalCents), margin + contentWidth - 260, y + 6, 249, 19, onColor, "right");
  y += 48;
  if (quotation.estimateDetails?.depositCents !== undefined) {
    paragraph(`Indicative deposit (included in total): ${amount(quotation.estimateDetails.depositCents)}`, 9.5, muted);
    y += 8;
  }
  const closingHeight = appearance.thankYou ? 10 + wrap(appearance.thankYou, contentWidth, 12, farewell).length * 17
    + (appearance.tagline ? wrap(appearance.tagline, contentWidth, 9.5, farewell).length * 14.5 : 0) : 0;
  if (quotation.terms) {
    const termsHeight = 19 + wrap(quotation.terms, contentWidth, 10.5).length * 15.5;
    const sectionHeight = termsHeight + closingHeight;
    ensure(sectionHeight <= bottom - margin - 25 ? sectionHeight : 43);
    paragraph("Terms & conditions", 13);
    paragraph(quotation.terms, 10.5);
    y += 10;
  }
  if (appearance.thankYou) {
    ensure(closingHeight);
    paragraph(appearance.thankYou, 12, ink, headerAlign, farewell);
    if (appearance.tagline) paragraph(appearance.tagline, 9.5, muted, headerAlign, farewell);
  }

  const count = pages.length;
  for (const [index, marks] of pages.entries()) {
    active = marks;
    rect(margin, 799, contentWidth, .6, ruleColor);
    line(`${quotation.id} · V${quotation.revision}`, margin, 809, contentWidth - 105, 8, muted, "left", sans);
    line(`Page ${index + 1} of ${count}`, margin + contentWidth - 104, 809, 104, 8, muted, "right", sans);
  }
  return { pages, logo };
}

function scale(run: TextRun, size: number) {
  return size / run.font.face.unitsPerEm;
}

export async function renderProfessionalQuotationPdf(quotation: FormalQuotation, settings: QuotationPdfSettings, logo?: Buffer, isDraft = false) {
  const plan = await planQuotation(quotation, settings, isDraft, logo);
  const pdf = new PDFDocument({ autoFirstPage: false, size: "A4", margin: 0, info: {
    Title: isDraft ? "Draft quotation" : "Quotation",
    CreationDate: new Date(isDraft ? quotation.validUntil + "T00:00:00Z" : quotation.issuedAt),
  } });
  const reading = buffer(pdf);
  const registered = new Set<Typeface>();
  for (const page of plan.pages) {
    pdf.addPage();
    for (const mark of page) {
      if (mark.kind === "rect") pdf.rect(mark.x, mark.y, mark.width, mark.height).fill(mark.color);
      else if (mark.kind === "ring") pdf.circle(mark.x, mark.y, mark.radius).lineWidth(.7).stroke(mark.color);
      else if (mark.kind === "logo" && plan.logo) pdf.image(plan.logo.data, mark.x, mark.y, { width: mark.width, height: mark.height });
      else if (mark.kind === "text") {
        let x = mark.x;
        for (const run of mark.runs) {
          if (!registered.has(run.font.key)) {
            pdf.registerFont(run.font.key, run.font.data);
            registered.add(run.font.key);
          }
          pdf.font(run.font.key).fontSize(mark.size).fillColor(mark.color)
            .text(run.value, x, mark.y, { baseline: "alphabetic", lineBreak: false });
          x += run.layout.advanceWidth * scale(run, mark.size);
        }
      }
    }
  }
  pdf.end();
  return reading;
}

export async function renderQuotationPdfPage(quotation: FormalQuotation, settings: QuotationPdfSettings, page: number, logo?: Buffer, isDraft = false) {
  const plan = await planQuotation(quotation, settings, isDraft, logo);
  const current = Math.min(plan.pages.length, page);
  const definitions = new Map<string, string>();
  const marks: string[] = [];
  for (const mark of plan.pages[current - 1]) {
    if (mark.kind === "rect") marks.push(`<rect x="${mark.x}" y="${mark.y}" width="${mark.width}" height="${mark.height}" fill="${mark.color}"/>`);
    else if (mark.kind === "ring") marks.push(`<circle cx="${mark.x}" cy="${mark.y}" r="${mark.radius}" fill="none" stroke="${mark.color}" stroke-width=".7"/>`);
    else if (mark.kind === "logo" && plan.logo) marks.push(`<image x="${mark.x}" y="${mark.y}" width="${mark.width}" height="${mark.height}" xlink:href="data:image/png;base64,${plan.logo.data.toString("base64")}"/>`);
    else if (mark.kind === "text") {
      let x = mark.x;
      for (const run of mark.runs) {
        const ratio = scale(run, mark.size);
        for (const [index, glyph] of run.layout.glyphs.entries()) {
          const position = run.layout.positions[index];
          const id = run.font.key + glyph.id;
          if (!definitions.has(id)) definitions.set(id, `<path id="${id}" d="${glyph.path.toSVG()}"/>`);
          marks.push(`<use xlink:href="#${id}" fill="${mark.color}" transform="translate(${x + position.xOffset * ratio} ${mark.y - position.yOffset * ratio}) scale(${ratio} ${-ratio})"/>`);
          x += position.xAdvance * ratio;
        }
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="840" height="1188" viewBox="0 0 ${paperWidth} ${paperHeight}"><defs>${[...definitions.values()].join("")}</defs>${marks.join("")}</svg>`;
  return { image: await sharp(Buffer.from(svg)).png().toBuffer(), page: current, count: plan.pages.length };
}
