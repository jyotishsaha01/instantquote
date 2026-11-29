import { randomUUID } from "node:crypto";
import sharp from "sharp";

export function uniqueNonce(prefix = "qa"): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export function syntheticEmail(role: string, nonce = uniqueNonce()): string {
  return `${role.toLowerCase()}-${nonce}@example.test`;
}

export function syntheticPassword(): string {
  return `QA-Pass-${randomUUID()}`;
}

export interface SyntheticBusinessInput {
  name: string;
  industry: string;
  countryCode: string;
  website: string;
  contactEmail: string;
  locale: string;
  timeZone: string;
  currency: "USD" | "GBP" | "EUR" | "AUD";
  color: string;
}

export function buildBusinessProfile(
  overrides: Partial<SyntheticBusinessInput> & { contactEmail: string },
): SyntheticBusinessInput {
  const nonce = uniqueNonce("biz");
  const cleanOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  ) as Partial<SyntheticBusinessInput> & { contactEmail: string };

  return {
    name: `QA Studio ${nonce}`,
    industry: "Home cleaning",
    countryCode: "GB",
    website: "https://qa-studio.example.test",
    locale: "en-GB",
    timeZone: "Europe/London",
    currency: "GBP",
    color: "#214e75",
    ...cleanOverrides,
  };
}

export function buildBrandingTheme() {
  return {
    primary: "#14532d",
    secondary: "#d9f99d",
    background: "#ffffff",
    text: "#17251d",
    font: "serif" as const,
    button: "pill" as const,
    cta: "Get instant estimate",
  };
}

export function buildQuotationDraftConfig(title = `QA Quote ${uniqueNonce("form")}`) {
  return {
    schemaVersion: 1,
    industry: "cleaning",
    title,
    currencyOverride: null,
    fields: [
      { id: "rooms", label: "Rooms", kind: "quantity" as const, required: true, rate: 2500, options: [] },
      {
        id: "service",
        label: "Service level",
        kind: "select" as const,
        required: true,
        rate: 0,
        options: [
          { id: "regular", label: "Regular", cents: 0 },
          { id: "deep", label: "Deep clean", cents: 4000 },
        ],
      },
    ],
    pricing: { base: 5000, minimum: 5000, surcharge: 0, discount: 0 },
  };
}

export function buildManualQuotationPayload(currency: "USD" | "GBP" | "EUR" | "AUD" = "GBP") {
  const nonce = uniqueNonce("mq");
  return {
    title: `Manual Quote ${nonce}`,
    customerName: `Alex ${nonce}`,
    customerEmail: syntheticEmail("customer", nonce),
    currency,
    validUntil: "2099-12-31",
    terms: "Payment due within 14 days of acceptance.",
    discountCents: 500,
    taxCents: 1000,
    items: [
      { label: "Consultation", quantity: 1, unitCents: 10_000 },
      { label: "Follow-up visit", quantity: 2, unitCents: 2500 },
    ],
  };
}

export async function syntheticPngBuffer(color = "#214e75", width = 64, height = 64): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: color },
  })
    .png()
    .toBuffer();
}
