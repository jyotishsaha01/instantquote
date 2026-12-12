import type { QuotationPdfSettings } from "./quotation-pdf-settings.ts";
import type { EstimateDetails } from "./pricing-model.ts";
import type { Currency, Line } from "./quote.ts";
import type { BrandOverrides } from "./branding.ts";
import type { BusinessDocumentDetails } from "./business-profile.ts";

export type QuotationSnapshot = {
  title: string;
  customerName: string;
  customerEmail: string;
  businessName: string;
  industry?: string;
  pdf?: QuotationPdfSettings;
  businessEmail: string;
  brandColor: string;
  branding?: BrandOverrides;
  businessDetails?: Partial<BusinessDocumentDetails>;
  locale: string;
  timeZone: string;
  sourceVersion: number | null;
  pricingEngineVersion: number;
  estimateDetails?: EstimateDetails;
  lines: (Line & { itemLabel?: string; quantity?: number; unitCents?: number })[];
};

export type FormalQuotation = QuotationSnapshot & {
  id: string;
  revision: number;
  issuedAt: string;
  validUntil: string;
  terms: string;
  totalCents: number;
  currency: Currency;
  hasLogo: boolean;
  hasCover?: boolean;
};

export type QuotationUsage = { used: number; allowance: number; resetsAt: string };

export function quotationTerms(input: Record<string, unknown> | null, allowEmptyDate = false) {
  if (!input || Object.keys(input).some((key) => key !== "validUntil" && key !== "terms")) return null;
  const { validUntil, terms } = input;
  if (typeof validUntil !== "string" || !(allowEmptyDate && validUntil === "") && !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(validUntil)
    || typeof terms !== "string" || terms.length > 2000 || !terms.isWellFormed()
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(terms)) return null;
  const parsed = new Date(validUntil + "T00:00:00Z");
  if (validUntil && (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== validUntil)) return null;
  return { validUntil, terms: terms.replaceAll("\r\n", "\n").trim() };
}

export const quotationStatuses = ["draft", "issued", "sent", "accepted", "expired", "superseded"] as const;
export type QuotationStatus = typeof quotationStatuses[number];
export const quotationStatusLabels: Record<QuotationStatus, string> = {
  draft: "Draft", issued: "Issued", sent: "Sent", accepted: "Accepted", expired: "Expired", superseded: "Superseded",
};

export function issuedQuotationStatus({ acceptedAt, latest, validUntil, timeZone }: {
  acceptedAt: string | null; latest: boolean; validUntil: string; timeZone: string;
}, now = new Date()): QuotationStatus {
  if (acceptedAt) return "accepted";
  if (!latest) return "superseded";
  const local = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);
  return validUntil < local ? "expired" : "issued";
}
