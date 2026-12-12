import type { BookingSettings } from "./booking";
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
  booking?: BookingSettings;
  expiresAt: string | null;
  acceptedAt: string | null;
  options: QuotationCustomerOptions;
};
export type SharedQuotationStatus = "active" | "accepted" | "expired" | "superseded";

export type CustomerQuotation = Pick<FormalQuotation, "id" | "revision" | "title" | "businessName"
  | "brandColor" | "customerName" | "issuedAt" | "validUntil" | "terms" | "currency" | "lines" | "totalCents"
  | "locale" | "timeZone" | "industry" | "estimateDetails" | "hasLogo" | "hasCover" | "branding" | "businessDetails">;

export type SharedQuotationDocument = {
  quotation: CustomerQuotation;
  expiresAt: string;
  viewUntil: string;
  serverTime: number;
  status: SharedQuotationStatus;
  acceptedAt: string | null;
  introduction: string;
  options: QuotationCustomerOptions;
};

export function quotationMailto(email: string, subject?: string, message?: string) {
  const address = email.split("@").map(encodeURIComponent).join("@");
  return subject === undefined ? `mailto:${address}`
    : `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent((message ?? "").toWellFormed())}`;
}
