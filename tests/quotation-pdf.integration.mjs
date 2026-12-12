import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { quotationPdfAppearance, quotationPdfSettings } from "../src/domain/quotation-pdf-settings.ts";

test("PDF09 · appearance inputs are normalized and exclude untrusted fonts, images and markup options", () => {
  assert.deepEqual(quotationPdfSettings({ version: 1, style: "modern", color: "#0D9488", thankYou: "  Thank you!  " }),
    { version: 1, style: "modern", color: "#0d9488", thankYou: "Thank you!" });
  assert.equal(quotationPdfSettings({ version: 1, logoUrl: "https://example.test/logo.png" }), null);
  assert.equal(quotationPdfSettings({ version: 1, style: "invoice" }), null);
  assert.equal(quotationPdfSettings({ version: 1, color: "url(https://example.test)" }), null);
  assert.equal(quotationPdfSettings({ version: 1, thankYou: "a".repeat(241) }), null);
  assert.equal(quotationPdfSettings({ version: 1, showLogo: "false" }), null);
  assert.equal(quotationPdfAppearance({ brandColor: "#806344", branding: {
    primary: "#806344", background: "#faf6ef", font: "serif",
  }, title: "Wedding photography" }).color, "#927450");
});

test("PDF04–12/17 · 50 printable lines, exact totals, uploaded logo and multipage preview", async () => {
  const { renderProfessionalQuotationPdf, renderQuotationPdfPage } = await import("../src/server/professional-quotation-pdf.ts");
  const quotation = {
    id: "73449c3e-38c0-4e1f-9b55-36ccacdb69cd", revision: 2, title: "Production and event coverage", industry: "Photography",
    businessName: "Lumière Studio", businessEmail: "studio@example.test", brandColor: "#0d9488",
    customerName: "田中 愛 · Isabelle Dvořák", customerEmail: "client@example.test", issuedAt: "2026-12-11T10:30:00Z",
    validUntil: "2027-01-10", locale: "en-US", timeZone: "America/New_York", hasLogo: true,
    currency: "USD", totalCents: 256111, pricingEngineVersion: 1, sourceVersion: null,
    terms: "The studio will confirm availability and agreed coverage with the customer. ".repeat(24),
    lines: [
      ...Array.from({ length: 50 }, (_, index) => ({
        label: `Service ${index + 1} · Outdoor coverage at the rehearsal and reception · 写真撮影`,
        quantity: 2, unitCents: 2450, cents: 4900,
      })),
      { label: "Discount", cents: -12345, kind: "discount" }, { label: "Tax", cents: 23456, kind: "tax" },
    ],
  };
  const logo = await sharp({ create: { width: 114, height: 54, channels: 3, background: "#172554" } }).png().toBuffer();
  const settings = { version: 1, style: "modern", color: "#172554" };
  const pdf = await renderProfessionalQuotationPdf(quotation, settings, logo, true);
  const text = pdf.toString("latin1");
  const pages = [...text.matchAll(/\/Type \/Page\b/g)].length;
  assert.match(text, /^%PDF-/);
  assert.ok(pages >= 3);
  assert.match(text, /\/Subtype \/Image/);
  assert.ok(pdf.length < 300_000, "The fallback font must embed a PDF subset.");
  assert.equal(quotation.lines.reduce((sum, item) => sum + item.cents, 0), 256111);
  const preview = await renderQuotationPdfPage(quotation, settings, 99, logo, true);
  assert.equal(preview.page, pages);
  assert.equal(preview.count, pages);
  const metadata = await sharp(preview.image).metadata();
  assert.equal(metadata.width, 840);
  assert.equal(metadata.height, 1188);
});
