import { quotationTerms } from "./formal-quotation.ts";
import { maxCents } from "./quote.ts";

export type AutomaticQuotationSettings = {
  validityDays: number;
  maxTotalCents: number | null;
  terms: string;
  acceptanceEnabled: boolean;
};

export function automaticQuotationSettings(value: unknown): value is AutomaticQuotationSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const { validityDays, maxTotalCents, terms, acceptanceEnabled } = input;
  return Object.keys(input).every((key) => ["validityDays", "maxTotalCents", "terms", "acceptanceEnabled"].includes(key))
    && typeof validityDays === "number" && Number.isInteger(validityDays) && validityDays >= 1 && validityDays <= 90
    && (maxTotalCents === null || (typeof maxTotalCents === "number" && Number.isInteger(maxTotalCents)
      && maxTotalCents >= 0 && maxTotalCents <= maxCents))
    && Boolean(quotationTerms({ validUntil: "", terms }, true)) && typeof acceptanceEnabled === "boolean";
}
