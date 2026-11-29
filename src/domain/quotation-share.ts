import type { FormalQuotation } from "./formal-quotation";

export const quotationShareToken = /^[A-Za-z0-9_-]{43}$/;

export type QuotationCustomerOptions = {
  acceptanceEnabled: boolean;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
};

export type QuotationShare = {
  generation: string | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  options: QuotationCustomerOptions;
};
export type CustomerQuotation = Pick<FormalQuotation, "id" | "revision" | "title" | "businessName"
  | "brandColor" | "customerName" | "issuedAt" | "validUntil" | "terms" | "currency" | "lines" | "totalCents"
  | "locale" | "timeZone" | "estimateDetails" | "hasLogo" | "hasCover" | "branding" | "businessDetails">;
