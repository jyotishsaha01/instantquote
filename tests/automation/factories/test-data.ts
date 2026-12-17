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

// Default location pairs follow the pinned application's workspace launch-market
// contract. Callers can still supply a specific locale, currency or time zone.
const fixtureMarketDefaults: Record<string, { locale: string; timeZone: string }> = {
  US: { locale: "en-US", timeZone: "America/New_York" },
  GB: { locale: "en-GB", timeZone: "Europe/London" },
  AU: { locale: "en-AU", timeZone: "Australia/Sydney" },
  IN: { locale: "en-IN", timeZone: "Asia/Kolkata" },
  AE: { locale: "en-AE", timeZone: "Asia/Dubai" },
};

export function buildBusinessProfile(
  overrides: Partial<SyntheticBusinessInput> & { contactEmail: string },
): SyntheticBusinessInput {
  const nonce = uniqueNonce("biz");
  const cleanOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  ) as Partial<SyntheticBusinessInput> & { contactEmail: string };

  const countryCode = cleanOverrides.countryCode ?? "GB";
  const location = fixtureMarketDefaults[countryCode] ?? fixtureMarketDefaults.GB;

  return {
    name: `QA Studio ${nonce}`,
    industry: "Home cleaning",
    countryCode,
    website: "https://qa-studio.example.test",
    ...location,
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

export function buildManualQuotationPayload(currency: "USD" | "GBP" | "EUR" | "AUD" | "JPY" = "GBP") {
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

export function buildWebsiteIntegrationPayload(
  formId: string,
  overrides?: Partial<{
    id: string;
    action: "save" | "health" | "remove" | "widget" | "authorize" | "verify" | "detect";
    method: "inline" | "button";
    platform: "wordpress" | "elementor" | "wix" | "shopify" | "squarespace" | "webflow" | "unknown";
    step: "platform" | "install" | "verify";
    website: string;
  }>,
) {
  return {
    form: formId,
    ...(overrides?.id ? { id: overrides.id } : {}),
    action: overrides?.action ?? "save",
    method: overrides?.method ?? "inline",
    platform: overrides?.platform ?? "wordpress",
    step: overrides?.step ?? "platform",
    website: overrides?.website ?? "https://eleanor-lucas-studio.example.com",
  };
}

export function buildBookingRequestInput(overrides?: Partial<{
  token: string;
  date: string;
  time: "morning" | "afternoon" | "evening" | "flexible" | null;
  location: string | null;
  notes: string | null;
}>) {
  return {
    token: overrides?.token ?? "",
    details: {
      date: overrides?.date ?? "2099-08-18",
      time: overrides?.time !== undefined ? overrides.time : "afternoon",
      location: overrides?.location !== undefined ? overrides.location : "Rosewood Gardens",
      notes: overrides?.notes !== undefined ? overrides.notes : "Synthetic Phase 4 booking preference",
    },
  };
}

export function buildSesSnsPayload(overrides?: Partial<{
  type: "Notification" | "SubscriptionConfirmation";
  eventType: "Delivery" | "Bounce" | "Complaint";
  messageId: string;
  recipient: string;
  topicArn: string;
  bounceType: "Permanent" | "Transient";
}>) {
  const messageId = overrides?.messageId ?? `ses-${uniqueNonce("msg")}`;
  const recipient = overrides?.recipient ?? syntheticEmail("bounce");
  const eventType = overrides?.eventType ?? "Bounce";
  const inner = JSON.stringify({
    eventType,
    mail: {
      messageId,
      destination: [recipient],
      timestamp: new Date().toISOString(),
    },
    ...(eventType === "Bounce"
      ? {
          bounce: {
            bounceType: overrides?.bounceType ?? "Permanent",
            bouncedRecipients: [{ emailAddress: recipient }],
          },
        }
      : {}),
    ...(eventType === "Complaint"
      ? {
          complaint: {
            complainedRecipients: [{ emailAddress: recipient }],
          },
        }
      : {}),
  });

  return {
    Type: overrides?.type ?? "Notification",
    MessageId: randomUUID(),
    TopicArn: overrides?.topicArn ?? "arn:aws:sns:us-east-1:000000000000:instantquote-ses-events",
    Timestamp: new Date().toISOString(),
    Message: inner,
  };
}

export function buildWeddingEnquiryContact(overrides?: Partial<{
  name: string;
  email: string;
  phone: string;
  eventDate: string;
  venue: string;
}>) {
  const nonce = uniqueNonce("guest");
  return {
    name: overrides?.name ?? `Alex Morgan ${nonce}`,
    email: overrides?.email ?? syntheticEmail("alex", nonce),
    phone: overrides?.phone ?? "+15550199283",
    eventDate: overrides?.eventDate ?? "2099-09-20",
    venue: overrides?.venue ?? "Rosewood Gardens",
  };
}
