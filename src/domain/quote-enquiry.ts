import { groupPrefix, groupSummary } from "./pricing-library.ts";
import { minorDecimal } from "./currency.ts";
import { pricingDate, quantityValue, tipAnswer, visibleQuoteFields, type EstimateDetails } from "./pricing-model.ts";
import { priceEstimate } from "./quote.ts";
import type { Answers, Currency, Line, Quote } from "./quote.ts";

export type QuoteEnquirySubmission = {
  version: number; submissionKey: string; name: string; email: string; answers: Answers; consent: true; website?: string;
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

export function enquiryEstimate(quote: Quote, answers: Answers) {
  const fields = new Map(quote.fields.map((field) => [field.id, field]));
  const groups = quote.pricingModel?.library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" ? [rule] : []) ?? [];
  if (Object.keys(answers).some((id) => !fields.has(id) && !(id === tipAnswer && quote.pricingModel?.tip)
    && !groups.some((rule) => id === groupPrefix + rule.id))) return null;
  const visible = visibleQuoteFields(quote.fields, answers, quote.pricingModel?.library);
  const snapshot: QuoteEnquiryAnswer[] = [];
  for (const field of visible) {
    const answer = Object.hasOwn(answers, field.id) ? answers[field.id] : undefined;
    if (answer === undefined || answer === "") {
      if (field.required) return null;
      continue;
    }
    let value = answer;
    let displayValue: string;
    if (field.kind === "checkbox") {
      if (typeof answer !== "boolean" || (field.required && !answer)) return null;
      displayValue = answer ? "Yes" : "No";
    } else if (field.kind === "quantity") {
      const units = quantityValue(answer, field);
      if (units === null) return null;
      value = minorDecimal(units, 3).replace(/\.?0+$/, "");
      if (units === 0) value = "0";
      displayValue = field.measure ? value + " " + field.measure.unit : value;
    } else if (field.kind === "date") {
      if (!pricingDate(answer)) return null;
      displayValue = answer;
    } else if (field.kind === "select") {
      const option = field.options.find(({ id }) => id === answer);
      if (!option) return null;
      displayValue = option.label;
    } else {
      if (!enquiryText(answer, 160)) return null;
      value = displayValue = answer.trim();
      if (!value) {
        if (field.required) return null;
        continue;
      }
    }
    snapshot.push({ fieldId: field.id, label: field.label, value, displayValue });
  }
  const normalized = Object.fromEntries(snapshot.map(({ fieldId, value }) => [fieldId, value]));
  for (const group of groups) {
    const fieldId = groupPrefix + group.id;
    const summary = groupSummary(group, answers[fieldId]);
    if (summary === null) return null;
    if (Object.hasOwn(answers, fieldId)) normalized[fieldId] = answers[fieldId];
    if (summary) snapshot.push({ fieldId, label: group.name, value: summary, displayValue: summary });
  }
  if (Object.hasOwn(answers, tipAnswer)) normalized[tipAnswer] = answers[tipAnswer];
  const result = priceEstimate(quote, normalized, visible);
  if (!result) return null;
  const { total, lines, ...estimate } = result;
  return { answers: snapshot, lineItems: lines, totalCents: total, pricingEngineVersion: quote.pricingModel?.version ?? 1,
    ...(quote.pricingModel && { estimate }) };
}
