import type { FormalQuotation } from "./formal-quotation";

export const quotationShareToken = /^[A-Za-z0-9_-]{43}$/;

export type QuotationShare = { generation: string | null; expiresAt: string | null };
export type CustomerQuotation = Pick<FormalQuotation, "id" | "revision" | "title" | "businessName" | "businessEmail"
  | "brandColor" | "customerName" | "issuedAt" | "validUntil" | "terms" | "currency" | "lines" | "totalCents"
  | "locale" | "timeZone" | "hasLogo">;
