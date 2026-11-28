import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { create } from "fontkit";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import type { FormalQuotation } from "../domain/formal-quotation.ts";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps.ts";

const margin = 48;
const ink = "#172521";
const muted = "#4c6159";
const border = "#dce5e0";
let font: ReturnType<typeof loadQuotationFont> | undefined;

async function loadQuotationFont() {
  // Geist Sans Regular from the official geist 1.9.2 package, distributed under OFL 1.1.
  const bytes = await readFile(join(process.cwd(), "src/server/assets/geist-regular.ttf"));
  const face = create(bytes);
  if (!("hasGlyphForCodePoint" in face)) throw new Error("Expected an individual quotation font.");
  return { bytes, face };
}

export class UnsupportedQuotationGlyphs extends Error {}

function decimalAmount(cents: number): `${number}` {
  const amount = BigInt(cents);
  const absolute = amount < 0n ? -amount : amount;
  const fraction = String(absolute % 100n).padStart(2, "0");
  return `${amount < 0n ? "-" : ""}${absolute / 100n}.${fraction}` as `${number}`;
}

function localeForPdf(locale: string) {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? "en";
  } catch {
    return "en";
  }
}

export async function renderQuotationPdf(quotation: FormalQuotation, logo?: Buffer) {
  const [{ bytes: typeface, face }, image] = await Promise.all([
    font ??= loadQuotationFont(),
    logo && sharp(logo, { limitInputPixels: 4_000_000 })
      .resize(168, 168, { fit: "inside", withoutEnlargement: true }).png().toBuffer(),
  ]);
  const locale = localeForPdf(quotation.locale);
  const currency = new Intl.NumberFormat(locale, {
    style: "currency", currency: quotation.currency, currencyDisplay: "code", numberingSystem: "latn",
  });
  const canRender = (value: string) => Array.from(value).every((character) =>
    /[\n\r\t\p{Default_Ignorable_Code_Point}]/u.test(character) || face.hasGlyphForCodePoint(character.codePointAt(0)!));
  const lines = quotation.lines.map(({ label, cents }) => ({ label, amount: currency.format(decimalAmount(cents)) }));
  const total = currency.format(decimalAmount(quotation.totalCents));
  if (![quotation.title, quotation.businessName, quotation.businessEmail, quotation.customerName, quotation.customerEmail,
    quotation.terms, total, ...lines.flatMap(({ label, amount }) => [label, amount])].every(canRender)) {
    throw new UnsupportedQuotationGlyphs();
  }
  const formatValidity = (language: string) => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(quotation.validUntil));
  const formatIssued = (language: string) => formatWorkspaceTimestamp(quotation.issuedAt, { locale: language, timeZone: quotation.timeZone });
  const localizedValidity = formatValidity(locale);
  const localizedIssued = formatIssued(locale);
  const validThrough = canRender(localizedValidity) ? localizedValidity : formatValidity("en-GB");
  const issued = canRender(localizedIssued) ? localizedIssued : formatIssued("en-GB");
  const accent = /^#[\da-f]{6}$/i.test(quotation.brandColor) ? quotation.brandColor : "#225642";
  const pdf = new PDFDocument({ size: "A4", margin, info: { Title: "Quotation", CreationDate: new Date(quotation.issuedAt) } });
  pdf.font(typeface).fillColor(ink);
  const width = pdf.page.width - 2 * margin;
  const amountWidth = 134;

  function ensureSpace(height: number) {
    if (pdf.y + height <= pdf.page.height - margin) return false;
    pdf.addPage();
    return true;
  }

  function caption(label: string, x = margin, y = pdf.y) {
    pdf.fillColor(muted).fontSize(9).text(label, x, y);
    pdf.fillColor(ink).fontSize(11);
  }

  function row(title: string, amount: string, isHeading = false) {
    const titleWidth = width - amountWidth - 24;
    pdf.fontSize(isHeading ? 9 : 11);
    const height = Math.max(30, pdf.heightOfString(title, { width: titleWidth }) + 14);
    if (!isHeading && ensureSpace(height)) row("Description", "Amount", true);
    const y = pdf.y;
    if (isHeading) pdf.rect(margin, y, width, height).fill("#ecf3ef");
    else pdf.moveTo(margin, y + height).lineTo(margin + width, y + height).strokeColor(border).stroke();
    pdf.fontSize(isHeading ? 9 : 11).fillColor(isHeading ? muted : ink);
    pdf.text(title, margin + 10, y + 7, { width: titleWidth });
    pdf.text(amount, margin + width - amountWidth - 10, y + 7, { width: amountWidth, align: "right" });
    pdf.y = y + height;
  }

  pdf.rect(margin, margin, width, 4).fill(accent);
  if (image) pdf.image(image, margin + width - 56, margin + 20, { fit: [56, 56], align: "right", valign: "center" });
  caption("QUOTATION", margin, margin + 20);
  pdf.fontSize(26).text(quotation.title, margin, pdf.y + 6, { width: image ? width - 76 : width });
  pdf.fontSize(13).text(quotation.businessName, margin, pdf.y + 3, { width: image ? width - 76 : width });
  if (quotation.businessEmail) pdf.fontSize(10).fillColor(muted).text(quotation.businessEmail, margin, pdf.y + 4, { width: image ? width - 76 : width });
  pdf.y = Math.max(pdf.y + 18, margin + 85);
  pdf.moveTo(margin, pdf.y).lineTo(margin + width, pdf.y).strokeColor(border).stroke();
  pdf.y += 14;

  const detailY = pdf.y;
  const detailWidth = width / 2 - 12;
  caption("PREPARED FOR", margin, detailY);
  pdf.text(quotation.customerName, margin, pdf.y + 4, { width: detailWidth });
  pdf.fillColor(muted).fontSize(10).text(quotation.customerEmail, margin, pdf.y + 3, { width: detailWidth });
  const contactEnd = pdf.y;

  const detailX = margin + width / 2 + 12;
  caption("ISSUED", detailX, detailY);
  pdf.text(issued, detailX, pdf.y + 4, { width: detailWidth });
  caption("VALID THROUGH", detailX, pdf.y + 8);
  pdf.text(validThrough, detailX, pdf.y + 4, { width: detailWidth });
  pdf.fontSize(9).fillColor(muted).text(
    `Reference ${quotation.id}  ·  Revision ${quotation.revision}`, margin, Math.max(contactEnd, pdf.y) + 16, { width },
  );
  pdf.y += 13;

  row("Description", "Amount", true);
  for (const line of lines) row(line.label, line.amount);
  ensureSpace(62);
  const totalY = pdf.y + 15;
  pdf.rect(margin, totalY, width, 2).fill(accent);
  pdf.fillColor(ink).fontSize(14).text("Total", margin + 10, totalY + 10, { width: 130 });
  pdf.text(total, margin + width - 210, totalY + 10, { width: 200, align: "right" });
  pdf.y = totalY + 44;

  if (quotation.terms) {
    ensureSpace(46);
    caption("TERMS");
    pdf.text(quotation.terms, margin, pdf.y + 6, { width, lineGap: 4 });
    pdf.y += 12;
  }
  ensureSpace(28);
  pdf.fillColor(muted).fontSize(9).text("Booking requires confirmation from the business.", margin, pdf.y, { width });

  const bytes = buffer(pdf);
  pdf.end();
  return bytes;
}
