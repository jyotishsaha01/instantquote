import { groupPrefix, groupSummary } from "./pricing-library.ts";
import { activeTip, tipAnswer, type EstimateDetails } from "./pricing-model.ts";
import { validateFieldAnswer } from "./field-library.ts";
import { quoteFieldRegion } from "./markets.ts";
import { resolveQuoteConditions, type ConditionResolution } from "./quote-conditions.ts";
import { priceEstimate } from "./quote.ts";
import type { Answers, Currency, Line, Quote } from "./quote.ts";

export type QuoteEnquirySubmission = {
  version: number; submissionKey: string; name: string; email: string; answers: Answers; consent: true; website?: string; marketingConsent?: true;
};
export type QuoteEnquiryReceipt = { reference: string; totalCents: number | null; currency: Currency; formalQuotationUrl?: string; estimate?: EstimateDetails };
export type QuoteEnquiryAnswer = { fieldId: string; label: string; value: string | boolean; displayValue: string };
export type EnquiryNotificationStatus = "queued" | "retrying" | "sent" | "failed" | "missing-recipient";
export const enquiryStatuses = ["new", "contacted", "won", "lost"] as const;
export type EnquiryStatus = typeof enquiryStatuses[number];
export const enquiryStatusLabels: Record<EnquiryStatus, string> = { new: "New", contacted: "Contacted", won: "Won", lost: "Lost" };
export type EnquiryFollowUp = { status: EnquiryStatus; notes: string; version: number };
export type EnquiryStatusEvent = { version: number; previousStatus: EnquiryStatus; status: EnquiryStatus; changedAt: string; changedByYou: boolean };
export type WorkspaceEnquiry = QuoteEnquiryReceipt & {
  quoteVersion: number; quoteTitle: string; name: string; email: string; createdAt: string;
  answers: QuoteEnquiryAnswer[]; lineItems: Line[];
  followUp: EnquiryFollowUp;
  notification: { status: EnquiryNotificationStatus; sentAt: string | null } | null;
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
