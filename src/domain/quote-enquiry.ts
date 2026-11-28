import { calculate } from "./quote.ts";
import type { Answers, Currency, Line, Quote } from "./quote.ts";

export type QuoteEnquirySubmission = {
  version: number; submissionKey: string; name: string; email: string; answers: Answers; consent: true; website?: string;
};
export type QuoteEnquiryReceipt = { reference: string; totalCents: number; currency: Currency; formalQuotationUrl?: string };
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
  if (Object.keys(answers).some((id) => !fields.has(id))) return null;
  const snapshot: QuoteEnquiryAnswer[] = [];
  for (const field of quote.fields) {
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
      if (typeof answer !== "string" || !/^\d{1,3}$/.test(answer)) return null;
      value = displayValue = String(Number(answer));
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
  const { total, lines } = calculate(quote, Object.fromEntries(snapshot.map(({ fieldId, value }) => [fieldId, value])));
  if (!Number.isSafeInteger(total) || total < 0) return null;
  return { answers: snapshot, lineItems: lines, totalCents: total, pricingEngineVersion: 1 };
}
