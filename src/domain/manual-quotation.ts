import { currencies, currencyDigits, parseDecimal } from "./currency.ts";
import { quotationPdfSettings, type QuotationPdfSettings } from "./quotation-pdf-settings.ts";
import { quotationTerms, type QuotationStatus } from "./formal-quotation.ts";
import type { EstimateDetails } from "./pricing-model.ts";
import type { EnquiryStatus, QuoteEnquiryAnswer } from "./quote-enquiry.ts";
import { maxCents, type Currency, type Line } from "./quote.ts";

export type ManualQuotationItem = { label: string; quantity: number; unitCents: number };
export type ManualQuotationPrice = { items: ManualQuotationItem[]; discountCents: number; taxCents: number };
export type ManualQuotationDraft = ManualQuotationPrice & {
  title: string; customerName: string; customerEmail: string; validUntil: string; terms: string;
  currency: Currency; pdf?: QuotationPdfSettings;
};
export type QuotationEnquiry = {
  reference: string; name: string; email: string | null; phone: string | null; title: string;
  totalCents: number | null; currency: Currency; estimate?: EstimateDetails;
  answers: QuoteEnquiryAnswer[]; lines: Line[]; notes: string | null; status: EnquiryStatus;
};
export type ManualQuotationRecord = {
  draft: ManualQuotationDraft; version: number; enquiry?: QuotationEnquiry;
  base?: { id: string; revision: number };
};
export type ManualQuotationSummary = {
  id: string; title: string; updatedAt: string; issuedAt: string | null; status: QuotationStatus; revision: number;
  reference: string; customer: string; currency: Currency; totalCents: number | null;
};

export const maxManualQuotationItems = 30;

export function parseManualPrice(value: string, currency: Currency = "USD") {
  return value === "" ? 0 : parseDecimal(value, currencyDigits[currency], maxCents);
}

function boundedText(input: unknown, max: number) {
  return typeof input === "string" && input.isWellFormed() && input.length <= max
    && !/[\u0000-\u001f\u007f]/u.test(input) ? input.trim() : null;
}

function boundedInteger(input: unknown, min: number, max: number): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input >= min && input <= max;
}

export function manualQuotationVersion(version: unknown, minimum = 1): version is number {
  return boundedInteger(version, minimum, 2_147_483_646);
}

export function manualQuotationDraft(value: unknown): ManualQuotationDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["title", "customerName", "customerEmail", "validUntil", "terms",
    "currency", "items", "discountCents", "taxCents", "pdf"].includes(key))) return null;

  const title = boundedText(input.title, 120);
  const customerName = boundedText(input.customerName, 120);
  const customerEmail = boundedText(input.customerEmail, 160);
  const { validUntil, terms, currency, items, discountCents, taxCents } = input;
  const normalizedTerms = quotationTerms({ validUntil, terms }, true);
  if (title === null || customerName === null || customerEmail === null
    || (customerEmail !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))
    || !normalizedTerms || typeof validUntil !== "string" || !currencies.some((code) => code === currency)) return null;
  const pdf = input.pdf === undefined ? undefined : quotationPdfSettings(input.pdf);
  if (pdf === null) return null;
  const price = manualQuotationPrice({ items, discountCents, taxCents });
  return price ? { title, customerName, customerEmail, validUntil, terms: normalizedTerms.terms, currency: currency as Currency, ...(pdf && { pdf }), ...price } : null;
}

export function manualQuotationPrice(input: Record<string, unknown>): ManualQuotationPrice | null {
  if (Object.keys(input).some((key) => !["items", "discountCents", "taxCents"].includes(key))) return null;
  const { discountCents, taxCents } = input;
  if (!boundedInteger(discountCents, 0, maxCents) || !boundedInteger(taxCents, 0, maxCents)
    || !Array.isArray(input.items) || input.items.length > maxManualQuotationItems) return null;
  const items: ManualQuotationItem[] = [];
  for (const item of input.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || Object.keys(item).some((key) => !["label", "quantity", "unitCents"].includes(key))) return null;
    const label = boundedText(item.label, 120);
    if (label === null || !boundedInteger(item.quantity, 1, 9999) || !boundedInteger(item.unitCents, 0, maxCents)) return null;
    items.push({ label, quantity: item.quantity, unitCents: item.unitCents });
  }

  return { items, discountCents, taxCents };
}

export function manualQuotationTotal({ items, discountCents, taxCents }: ManualQuotationPrice) {
  return items.reduce((subtotal, { quantity, unitCents }) => subtotal + quantity * unitCents, 0) - discountCents + taxCents;
}

export function manualQuotationReady(draft: ManualQuotationDraft) {
  return Boolean(draft.title && draft.customerName && draft.validUntil && manualQuotationPriceReady(draft));
}

export function manualQuotationPriceReady(price: ManualQuotationPrice) {
  return price.items.length > 0 && price.items.every((item) => item.label)
    && manualQuotationTotal({ ...price, taxCents: 0 }) >= 0;
}

export function manualQuotationDefaults(currency: Currency): ManualQuotationDraft {
  return { title: "", customerName: "", customerEmail: "", validUntil: "", terms: "", currency,
    items: [{ label: "", quantity: 1, unitCents: 0 }], discountCents: 0, taxCents: 0 };
}
