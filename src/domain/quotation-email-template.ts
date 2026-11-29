import type { FormalQuotation } from "./formal-quotation.ts";
import type { Currency } from "./quote.ts";
import { brandPresentation, type BrandTheme } from "./branding.ts";

export const quotationEmailPlaceholders = ["customer_name", "business_name", "quotation_title", "quotation_total", "valid_until", "quotation_link"] as const;
type Placeholder = typeof quotationEmailPlaceholders[number];
export type QuotationEmailTemplate = { subject: string; body: string };
export type QuotationEmailValues = Record<Placeholder, string>;
export type QuotationEmailSettings = QuotationEmailTemplate & { version: number; email: string };
export const defaultQuotationEmailTemplate: QuotationEmailTemplate = {
  subject: "Your quotation from {{business_name}}",
  body: "Hi {{customer_name}},\n\nYour quotation for {{quotation_title}} is ready. Total: {{quotation_total}}. Valid until {{valid_until}}.\n\nView your quotation: {{quotation_link}}\n\nThank you,\n{{business_name}}",
};

const controls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const bodyControls = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/u;
const token = /\{\{([a-z_]+)\}\}/g;
function validText(text: unknown, max: number, subject: boolean): text is string {
  if (typeof text !== "string" || !text.trim() || text.length > max || !text.isWellFormed()
    || (subject ? controls : bodyControls).test(text)) return false;
  const remaining = text.replace(token, (_, key: string) =>
    quotationEmailPlaceholders.some((name) => name === key) && !(subject && key === "quotation_link") ? "" : "{");
  return !/[{}]/u.test(remaining);
}

export function quotationEmailTemplate(input: unknown): QuotationEmailTemplate | null {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 2
    || !Object.hasOwn(input, "subject") || !Object.hasOwn(input, "body")) return null;
  const { subject, body } = input as Record<string, unknown>;
  if (!validText(subject, 200, true) || !validText(body, 4000, false) || !body.includes("{{quotation_link}}")) return null;
  return { subject: subject.trim(), body: body.trim() };
}

// Render plain text only. Values must come from the issued quotation and a server-created share link, not client totals.
export function renderQuotationEmail(input: unknown, values: QuotationEmailValues): QuotationEmailTemplate | null {
  const template = quotationEmailTemplate(input);
  if (!template) return null;
  for (const key of quotationEmailPlaceholders) {
    const value = values[key];
    if (typeof value !== "string" || !value.trim() || value.length > 2048 || !value.isWellFormed() || controls.test(value)) return null;
  }
  try {
    const link = new URL(values.quotation_link);
    if ((link.protocol !== "https:" && !(link.protocol === "http:" && link.hostname === "127.0.0.1"))
      || link.username || link.password || link.pathname !== "/quotation" || link.search || !/^#[A-Za-z0-9_-]{43}$/.test(link.hash)) return null;
  } catch { return null; }
  const substitute = (text: string) => text.replace(token, (_, key: Placeholder) => values[key]);
  const subject = substitute(template.subject);
  const body = substitute(template.body);
  if (subject.length > 200 || body.length > 12000) return null;
  return { subject, body };
}

function formattedTotal(cents: number, currency: Currency, locale: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);
}

export function sampleQuotationEmailValues(businessName: string, currency: Currency, locale: string, origin = "https://example.test"): QuotationEmailValues {
  return {
    customer_name: "Alex Taylor", business_name: businessName, quotation_title: "Example service",
    quotation_total: formattedTotal(12500, currency, locale), valid_until: "December 15, 2026",
    quotation_link: origin + "/quotation#" + "A".repeat(43),
  };
}

export function issuedQuotationEmailValues(quotation: FormalQuotation, url: string): QuotationEmailValues {
  const { customerName, businessName, title, totalCents, currency, locale, validUntil } = quotation;
  return {
    customer_name: customerName, business_name: businessName, quotation_title: title,
    quotation_total: formattedTotal(totalCents, currency, locale),
    valid_until: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(validUntil)),
    quotation_link: url,
  };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]!);

export function brandedQuotationEmail(business: string, text: string, theme: BrandTheme) {
  const style = brandPresentation(theme);
  return `<div style="max-width:600px;margin:auto;padding:24px;background:${style["--brand-background"]};color:${style["--brand-text"]};font-family:${escapeHtml(style["--brand-font"])};border-top:4px solid ${style["--brand-color"]}">
<p style="padding:12px;background:${style["--brand-secondary"]};color:${style["--brand-secondary-ink"]}"><strong>${escapeHtml(business)}</strong></p>
<p style="line-height:1.6">${escapeHtml(text).replaceAll("\n", "<br>")}</p></div>`;
}
