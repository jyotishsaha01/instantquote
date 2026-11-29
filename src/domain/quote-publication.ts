import { draftConfiguration, type DraftConfiguration } from "./quote-draft.ts";
import { calculate, defaultAnswers } from "./quote.ts";
import type { Quote } from "./quote.ts";

export const publishedSlug = /^q-[0-9a-f]{32}$/;
export type QuoteFormSummary = { id: string; title: string; slug: string; lastVersion: number; publishedVersion: number | null };
export type QuoteVersionSummary = { version: number; title: string; createdAt: string; timeZone: string | null; restoredFrom: number | null };
export type PublicQuote = { quote: Quote; version: number };

export function publicationError(configuration: DraftConfiguration) {
  if (!draftConfiguration(configuration)) return "Check the form structure and prices before publishing.";
  if (configuration.automaticIssuance && !configuration.automaticIssuance.terms.trim()) {
    return "Add the terms customers will receive with an automatically issued quotation.";
  }
  if (!configuration.title.trim()) return "Give the quote a title before publishing.";
  for (const field of configuration.fields) {
    if (!field.label.trim() || (field.kind === "select" && (!field.options.length || field.options.some((item) => !item.label.trim())))) {
      return "Give each field a label and add named options for each choice field.";
    }
  }
  const quote = { ...configuration, currency: configuration.currencyOverride ?? "USD", business: "", color: "#225642", logo: "" } as const;
  const { total } = calculate(quote, defaultAnswers(quote.fields));
  return Number.isSafeInteger(total) && total >= 0 ? null : "The preview price is out of range.";
}
