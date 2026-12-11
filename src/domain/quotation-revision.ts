import { quotationTerms, type FormalQuotation, type QuotationStatus } from "./formal-quotation.ts";
import { manualQuotationPrice, manualQuotationPriceReady, type ManualQuotationPrice } from "./manual-quotation.ts";

export type QuotationRevisionChange = { terms: string; validUntil: string; pricing: ManualQuotationPrice | null };
export type QuotationRevisionEntry = {
  revision: number; issuedAt: string; acceptedAt: string | null; totalCents: number; currency: FormalQuotation["currency"]; status: QuotationStatus;
};

export function validQuotationRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 2_147_483_647;
}

export function requestedQuotationRevision(raw: string | null) {
  if (raw === null) return undefined;
  const number = Number(raw);
  return /^[1-9]\d{0,9}$/.test(raw) && validQuotationRevision(number) ? number : null;
}

export function quotationRevisionChange(input: Record<string, unknown> | null): QuotationRevisionChange | null {
  if (!input || Object.keys(input).some((key) => !["terms", "validUntil", "pricing"].includes(key))) return null;
  const terms = quotationTerms({ terms: input.terms, validUntil: input.validUntil });
  if (!terms) return null;
  if (input.pricing === null) return { ...terms, pricing: null };
  if (!input.pricing || typeof input.pricing !== "object" || Array.isArray(input.pricing)) return null;
  const pricing = manualQuotationPrice(input.pricing as Record<string, unknown>);
  return pricing && manualQuotationPriceReady(pricing) ? { ...terms, pricing } : null;
}

export function quotationRevisionPricing(quotation: Pick<FormalQuotation, "lines" | "sourceVersion">): ManualQuotationPrice {
  let taxCents = 0;
  let discountCents = 0;
  const items: ManualQuotationPrice["items"] = [];
  for (const line of quotation.lines) {
    if (line.cents < 0) {
      discountCents -= line.cents;
    } else if (line.kind === "tax" || (!line.quantity && line.label === "Tax" && quotation.sourceVersion === null)) {
      taxCents += line.cents;
    } else {
      const { itemLabel, quantity, unitCents } = line;
      if (quantity && unitCents !== undefined) {
        const suffix = ` × ${quantity}`;
        const label = itemLabel ?? (quantity > 1 && line.label.endsWith(suffix) ? line.label.slice(0, -suffix.length) : line.label);
        items.push({ label, quantity, unitCents });
      } else {
        items.push({ label: line.label, quantity: 1, unitCents: line.cents });
      }
    }
  }
  return { items, discountCents, taxCents };
}
