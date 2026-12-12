import type { EmailStatusSummary } from "./transactional-email.ts";
import type { CustomerExperience } from "./quote-experience.ts";
import { groupPrefix, groupSummary } from "./pricing-library.ts";
import { activeTip, tipAnswer, type EstimateDetails } from "./pricing-model.ts";
import { validateFieldAnswer } from "./field-library.ts";
import { quoteFieldRegion } from "./markets.ts";
import { resolveQuoteConditions, type ConditionResolution } from "./quote-conditions.ts";
import { priceEstimate } from "./quote.ts";
import type { Answers, Currency, Line, Quote } from "./quote.ts";

export type QuoteEnquirySubmission = {
  version: number; submissionKey: string; name: string; email?: string; phone?: string; notes?: string;
  source?: EnquirySource; attribution?: string; answers: Answers; consent: true; website?: string; marketingConsent?: true;
};
export const enquirySources = ["hosted", "inline", "popup"] as const;
export type EnquirySource = typeof enquirySources[number];
export const enquiryLeadSources = [...enquirySources, "unknown"] as const;
export type EnquiryLeadSource = typeof enquiryLeadSources[number];
export const enquirySourceLabels: Record<EnquiryLeadSource, string> = {
  hosted: "Hosted link", inline: "Website inline", popup: "Website popup", unknown: "Unknown source",
};

export function isEnquiryLeadSource(value: unknown): value is EnquiryLeadSource {
  return enquiryLeadSources.some((source) => source === value);
}

export function isEnquiryDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export type EnquiryContactField = "name" | "email" | "phone" | "notes" | "consent";
export const enquiryNotesLimit = 500;

export function enquiryContactSettings(experience?: CustomerExperience, fields: Quote["fields"] = []) {
  const method = experience?.contactMethod ?? (fields.some(({ id }) => id === "contact-phone") ? "email-only" : "email");
  return { emailRequired: method === "email" || method === "email-only", phoneRequired: method === "phone",
    phoneVisible: method !== "email-only", askNotes: experience?.askNotes === true };
}

export function normalizeEnquiryPhone(phone: string) {
  const value = phone.trim();
  if (!/^\+?[\d ().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? (value.startsWith("+") ? "+" : "") + digits : null;
}

export function enquiryContactIssue(input: { name: string; email?: string; phone?: string; notes?: string; consent: boolean },
  settings?: ReturnType<typeof enquiryContactSettings>): { fieldId: EnquiryContactField; error: string } | undefined {
  if (!enquiryText(input.name, 100) || !input.name.trim()) return { fieldId: "name", error: "Enter your name." };
  const email = input.email?.trim() ?? "";
  if ((settings?.emailRequired && !email) || (email && (!enquiryText(email, 160)
    || !/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/u.test(email)))) {
    return { fieldId: "email", error: "Enter a valid email address, such as name@example.com." };
  }
  const phone = input.phone?.trim() ?? "";
  if ((settings?.phoneRequired && !phone) || (phone && (!enquiryText(phone, 32) || !normalizeEnquiryPhone(phone)))) {
    return { fieldId: "phone", error: "Enter a valid phone number, including the country code if needed." };
  }
  if (!email && !phone) return { fieldId: "email", error: "Enter an email address or phone number so the business can reply." };
  if (settings && !settings.phoneVisible && phone) return { fieldId: "phone", error: "This form accepts email as the contact method." };
  if (input.notes && ((settings && !settings.askNotes) || input.notes.length > enquiryNotesLimit || !input.notes.isWellFormed()
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(input.notes))) {
    return { fieldId: "notes", error: "Enter a short message using plain text." };
  }
  if (!input.consent) return { fieldId: "consent", error: "Confirm that the business can use your details to respond." };
}

export type QuoteEnquiryReceipt = { reference: string; totalCents: number | null; currency: Currency; formalQuotationUrl?: string; estimate?: EstimateDetails };
export type QuoteEnquiryAnswer = { fieldId: string; label: string; value: string | boolean; displayValue: string };
export type EnquiryNotificationStatus = "queued" | "retrying" | "sent" | "failed" | "missing-recipient";
export const enquiryStatuses = ["new", "contacted", "quotation-sent", "won", "lost"] as const;
export type EnquiryStatus = typeof enquiryStatuses[number];
export const enquiryStatusLabels: Record<EnquiryStatus, string> = { new: "New", contacted: "Contacted", "quotation-sent": "Quotation sent", won: "Won", lost: "Lost" };
export type EnquiryFollowUp = { status: EnquiryStatus; notes: string; version: number };
export type EnquiryStatusEvent = { version: number; previousStatus: EnquiryStatus; status: EnquiryStatus; changedAt: string; changedByYou: boolean };
export type WorkspaceEnquiry = QuoteEnquiryReceipt & {
  quoteVersion: number; quoteTitle: string; name: string; email: string | null; phone?: string; notes?: string; source?: EnquiryLeadSource; createdAt: string;
  answers: QuoteEnquiryAnswer[]; lineItems: Line[];
  followUp: EnquiryFollowUp;
  transactionalEmails?: EmailStatusSummary[];
  notification: { status: EnquiryNotificationStatus; sentAt: string | null } | null;
};

export type EnquiryFilters = {
  search: string;
  status: EnquiryStatus | null;
  source: EnquiryLeadSource | null;
  from: string | null;
  until: string | null;
  oldestFirst: boolean;
};
export type EnquirySummary = {
  total: number;
  newCount: number;
  wonCount: number;
  openValue: { currency: Currency; minorUnits: string }[];
};
export type EnquiryPage = {
  enquiries: WorkspaceEnquiry[];
  nextCursor: string | null;
  matchingCount: number | null;
  summary: EnquirySummary | null;
};

export function isEnquiryStatus(value: unknown): value is EnquiryStatus {
  return enquiryStatuses.some((status) => status === value);
}

export function enquiryFollowUpInput(value: Record<string, unknown> | null): EnquiryFollowUp | null {
  if (!value || Object.keys(value).some((key) => key !== "status" && key !== "notes" && key !== "version")) return null;
  const { status, notes, version } = value;
  if (!isEnquiryStatus(status) || typeof version !== "number" || !Number.isInteger(version)
    || version < 1 || version >= 2_147_483_647 || typeof notes !== "string" || notes.length > 2000
    || !notes.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(notes)) return null;
  return { status, version, notes: notes.replaceAll("\r\n", "\n").trim() };
}

export function enquiryText(value: unknown, length: number): value is string {
  return typeof value === "string" && value.length <= length && value.isWellFormed() && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function enquiryEstimate(quote: Quote, answers: Answers, onInvalid?: (fieldId: string, message: string) => void, resolved?: ConditionResolution) {
  const fields = new Map(quote.fields.map((field) => [field.id, field]));
  const groups = quote.pricingModel?.library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" ? [rule] : []) ?? [];
  if (Object.keys(answers).some((id) => !fields.has(id) && !(id === tipAnswer && activeTip(quote.pricingModel))
    && !groups.some((rule) => id === groupPrefix + rule.id))) return null;
  const resolution = resolved ?? resolveQuoteConditions(quote, answers);
  if (resolution.conflict) return null;
  const visible = resolution.fields;
  const region = quoteFieldRegion(quote);
  const snapshot: QuoteEnquiryAnswer[] = [];
  const normalized: Answers = Object.create(null);
  for (const field of visible) {
    if (field.kind === "content") continue;
    const answer = Object.hasOwn(answers, field.id) ? answers[field.id] : undefined;
    const validated = validateFieldAnswer(field, answer, region);
    if (typeof validated === "string") {
      onInvalid?.(field.id, validated);
      return null;
    }
    if (!validated) continue;
    normalized[field.id] = validated.value;
    snapshot.push({ fieldId: field.id, label: field.label, ...validated });
  }
  for (const group of groups.filter(({ id }) => resolution.allowsRule(id))) {
    const fieldId = groupPrefix + group.id;
    const summary = groupSummary(group, answers[fieldId]);
    if (summary === null) return null;
    if (Object.hasOwn(answers, fieldId)) normalized[fieldId] = answers[fieldId];
    if (summary) snapshot.push({ fieldId, label: group.name, value: summary, displayValue: summary });
  }
  if ((!resolution.outcomes || resolution.outcomes.outcome === "exact") && Object.hasOwn(answers, tipAnswer)) normalized[tipAnswer] = answers[tipAnswer];
  const result = priceEstimate(quote, normalized, resolution);
  if (!result) return null;
  const { total, lines, ...estimate } = result;
  return { answers: snapshot, lineItems: lines, totalCents: total, pricingEngineVersion: quote.pricingModel?.version ?? 1,
    ...((quote.pricingModel || resolution.outcomes) && { estimate }) };
}
