import "server-only";

import { currencyDigits, minorDecimal } from "../domain/currency";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { create } from "fontkit";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { renderProfessionalQuotationPdf, UnsupportedQuotationGlyphs } from "./professional-quotation-pdf";
import { quotationPdfSettings } from "../domain/quotation-pdf-settings";
import type { FormalQuotation } from "../domain/formal-quotation.ts";
import { readableBrandText, resolveBrandTheme } from "../domain/branding.ts";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps.ts";

const margin = 48;
const border = "#dce5e0";
let font: ReturnType<typeof loadQuotationFont> | undefined;

async function loadQuotationFont() {
  // Geist Sans Regular from the official geist 1.9.2 package, distributed under OFL 1.1.
  const bytes = await readFile(join(process.cwd(), "src/server/assets/geist-regular.ttf"));
  const face = create(bytes);
  if (!("hasGlyphForCodePoint" in face)) throw new Error("Expected an individual quotation font.");
  return { bytes, face };
}

export { UnsupportedQuotationGlyphs };

function localeForPdf(locale: string) {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? "en";
  } catch {
    return "en";
  }
}

export async function renderQuotationPdf(quotation: FormalQuotation, logo?: Buffer, cover?: Buffer, sample = false) {
  if (!sample && quotation.pdf) {
    const settings = quotationPdfSettings(quotation.pdf);
    if (!settings) throw new Error("Unsupported quotation PDF settings.");
    return renderProfessionalQuotationPdf(quotation, settings, logo);
  }
  return renderLegacyQuotationPdf(quotation, logo, cover, sample);
}

async function renderLegacyQuotationPdf(quotation: FormalQuotation, logo?: Buffer, cover?: Buffer, sample = false) {
  const [{ bytes: typeface, face }, image, banner] = await Promise.all([
    font ??= loadQuotationFont(),
    logo && sharp(logo, { limitInputPixels: 4_000_000 })
      .resize(168, 168, { fit: "inside", withoutEnlargement: true }).png().toBuffer(),
    cover && sharp(cover, { limitInputPixels: 2_000_000 }).resize(1200, 296, { fit: "cover" }).jpeg({ quality: 85 }).toBuffer(),
  ]);
  const locale = localeForPdf(quotation.locale);
  const currency = new Intl.NumberFormat(locale, {
    style: "currency", currency: quotation.currency, currencyDisplay: "code", numberingSystem: "latn",
  });
  const canRender = (value: string) => Array.from(value).every((character) =>
    /[\n\r\t\p{Default_Ignorable_Code_Point}]/u.test(character) || face.hasGlyphForCodePoint(character.codePointAt(0)!));
  const lines = quotation.lines.map(({ label, cents }) => ({ label, amount: currency.format(minorDecimal(cents, currencyDigits[quotation.currency])) }));
  const formatAmount = (amount: number) => currency.format(minorDecimal(amount, currencyDigits[quotation.currency]));
  const sampleOutcome = sample ? quotation.estimateDetails?.outcome : undefined;
  const total = sampleOutcome === "manual" ? "Review required" : sampleOutcome === "range" && quotation.estimateDetails?.upperCents !== undefined
    ? `${formatAmount(quotation.totalCents)} to ${formatAmount(quotation.estimateDetails.upperCents)}`
    : formatAmount(quotation.totalCents);
  const deposit = quotation.estimateDetails?.depositCents === undefined ? undefined
    : currency.format(minorDecimal(quotation.estimateDetails.depositCents, currencyDigits[quotation.currency]));
  const businessDetails = quotation.businessDetails;
  const documentText = [quotation.title, quotation.businessName, quotation.businessEmail, quotation.customerName, quotation.customerEmail,
    quotation.terms, total, deposit ?? "", ...Object.values(businessDetails ?? {}), ...lines.flatMap(({ label, amount }) => [label, amount])];
  if (!documentText.every(canRender)) {
    throw new UnsupportedQuotationGlyphs();
  }
  const formatValidity = (language: string) => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(quotation.validUntil));
  const formatIssued = (language: string) => formatWorkspaceTimestamp(quotation.issuedAt, { locale: language, timeZone: quotation.timeZone });
  const localizedValidity = formatValidity(locale);
  const localizedIssued = formatIssued(locale);
  const validThrough = canRender(localizedValidity) ? localizedValidity : formatValidity("en-GB");
  const issued = canRender(localizedIssued) ? localizedIssued : formatIssued("en-GB");
  const theme = resolveBrandTheme(quotation.brandColor, quotation.branding);
  const ink = readableBrandText(theme.background, theme.text);
  const muted = readableBrandText(theme.background, quotation.branding ? theme.text : "#4c6159");
  const tableInk = readableBrandText(theme.secondary, theme.text);
  const documentFont = theme.font !== "sans" && [...documentText, issued, validThrough].every((text) => /^[\x09-\x0d\x20-\xff]*$/u.test(text))
    ? theme.font === "serif" ? "Times-Roman" : "Courier" : typeface;
  const pdf = new PDFDocument({ size: "A4", margin, info: { Title: sample ? "Sample quotation preview" : "Quotation", CreationDate: new Date(quotation.issuedAt) } });
  function paintBackground() {
    if (theme.background !== "#ffffff") pdf.save().rect(0, 0, pdf.page.width, pdf.page.height).fill(theme.background).restore();
  }
  paintBackground();
  pdf.on("pageAdded", () => {
    paintBackground();
    if (!sample) return;
    pdf.save().font(documentFont).fontSize(9).fillColor(muted).text("SAMPLE • NOT ISSUED", margin, 26, { lineBreak: false });
    pdf.restore();
    pdf.x = margin;
    pdf.y = margin;
    pdf.fontSize(11).fillColor(ink);
  });
  pdf.font(documentFont).fillColor(ink);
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
    if (isHeading) pdf.rect(margin, y, width, height).fill(quotation.branding ? theme.secondary : "#ecf3ef");
    else pdf.moveTo(margin, y + height).lineTo(margin + width, y + height).strokeColor(border).stroke();
    pdf.fontSize(isHeading ? 9 : 11).fillColor(isHeading ? tableInk : ink);
    pdf.text(title, margin + 10, y + 7, { width: titleWidth });
    pdf.text(amount, margin + width - amountWidth - 10, y + 7, { width: amountWidth, align: "right" });
    pdf.y = y + height;
  }

  pdf.rect(margin, margin, width, 4).fill(theme.primary);
  if (banner) pdf.image(banner, margin, margin + 10, { width, height: 100 });
  const headingY = margin + (banner ? 127 : 20);
  if (image) pdf.image(image, margin + width - 56, headingY, { fit: [56, 56], align: "right", valign: "center" });
  caption(sample ? "SAMPLE QUOTATION • NOT ISSUED" : "QUOTATION", margin, headingY);
  pdf.fontSize(26).text(quotation.title, margin, pdf.y + 6, { width: image ? width - 76 : width });
  pdf.fontSize(13).text(quotation.businessName, margin, pdf.y + 3, { width: image ? width - 76 : width });
  if (quotation.businessEmail) pdf.fontSize(10).fillColor(muted).text(quotation.businessEmail, margin, pdf.y + 4, { width: image ? width - 76 : width });
  if (businessDetails) {
    for (const value of [businessDetails.address, businessDetails.website,
      businessDetails.taxRegistration && "Tax registration " + businessDetails.taxRegistration]) {
      if (value) pdf.fontSize(10).fillColor(muted).text(value, margin, pdf.y + 3, { width: image ? width - 76 : width });
    }
  }
  pdf.y = Math.max(pdf.y + 18, headingY + 65);
  pdf.moveTo(margin, pdf.y).lineTo(margin + width, pdf.y).strokeColor(border).stroke();
  pdf.y += 14;

  const detailY = pdf.y;
  const detailWidth = width / 2 - 12;
  caption("PREPARED FOR", margin, detailY);
  pdf.text(quotation.customerName, margin, pdf.y + 4, { width: detailWidth });
  pdf.fillColor(muted).fontSize(10).text(quotation.customerEmail, margin, pdf.y + 3, { width: detailWidth });
  const contactEnd = pdf.y;

  const detailX = margin + width / 2 + 12;
  caption(sample ? "PREVIEWED" : "ISSUED", detailX, detailY);
  pdf.text(issued, detailX, pdf.y + 4, { width: detailWidth });
  if (!sample || sampleOutcome === "exact" || !sampleOutcome) {
    caption(sample ? "SAMPLE VALIDITY" : "VALID THROUGH", detailX, pdf.y + 8);
    pdf.text(validThrough, detailX, pdf.y + 4, { width: detailWidth });
  }
  pdf.fontSize(9).fillColor(muted).text(
    sample ? "For testing only. No customer quote or booking was created." : `Reference ${quotation.id}  ·  Revision ${quotation.revision}`, margin, Math.max(contactEnd, pdf.y) + 16, { width },
  );
  pdf.y += 13;

  if (sampleOutcome !== "manual") {
    row("Description", "Amount", true);
    for (const line of lines) row(line.label, line.amount);
  }
  ensureSpace(62);
  const totalY = pdf.y + 15;
  pdf.rect(margin, totalY, width, 2).fill(theme.primary);
  const totalLabel = sampleOutcome === "range" ? "Estimated range" : sampleOutcome === "manual" ? "Estimate outcome" : sample ? "Estimated total" : "Total";
  pdf.fillColor(ink).fontSize(14).text(totalLabel, margin + 10, totalY + 10, { width: 145 });
  const totalWidth = sampleOutcome === "range" ? width - 165 : 200;
  pdf.text(total, margin + width - totalWidth - 10, totalY + 10, { width: totalWidth, align: "right" });
  pdf.y = Math.max(pdf.y + 12, totalY + 44);

  if (deposit !== undefined) {
    ensureSpace(40);
    pdf.fillColor(ink).fontSize(10).text("Indicative deposit (included in total): " + deposit, margin, pdf.y + 8, { width });
  }
  if (quotation.terms) {
    ensureSpace(46);
    caption("TERMS");
    pdf.text(quotation.terms, margin, pdf.y + 6, { width, lineGap: 4 });
    pdf.y += 12;
  }
  ensureSpace(28);
  pdf.fillColor(muted).fontSize(9).text(sample ? "Illustrative preview. This document cannot be accepted or used to book a service."
    : "Booking requires confirmation from the business.", margin, pdf.y, { width });

  const bytes = buffer(pdf);
  pdf.end();
  return bytes;
}
