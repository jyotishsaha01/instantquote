import { draftConfiguration, type DraftConfiguration } from "./quote-draft.ts";
import { defaultAnswers, legacyCurrencyPrices, priceEstimate } from "./quote.ts";
import { libraryProblem } from "./pricing-library.ts";
import { currencyDigits, type Currency } from "./currency.ts";
import type { Quote } from "./quote.ts";

export const publishedSlug = /^q-[0-9a-f]{32}$/;
export type QuoteFormSummary = { id: string; title: string; slug: string; lastVersion: number; publishedVersion: number | null };
export type QuoteVersionSummary = { version: number; title: string; createdAt: string; timeZone: string | null; restoredFrom: number | null };
export type PublicQuote = { quote: Quote; version: number };

export function publicationError(configuration: DraftConfiguration, defaultCurrency: Currency = "USD") {
  if (!draftConfiguration(configuration)) return "Check the form structure and prices before publishing.";
  const currency = configuration.currencyOverride ?? defaultCurrency;
  if (!configuration.pricingModel && currencyDigits[currency] !== 2 && configuration.automaticIssuance?.maxTotalCents != null) {
    return "Review and save the automatic issuance maximum in the current currency before publishing.";
  }
  if (configuration.automaticIssuance && configuration.pricingModel && configuration.pricingModel.outcome !== "exact") {
    return "Automatic issuance requires an exact estimate. Turn it off for a range or manual review.";
  }
  if (configuration.automaticIssuance && !configuration.automaticIssuance.terms.trim()) {
    return "Add the terms customers will receive with an automatically issued quotation.";
  }
  if (!configuration.title.trim()) return "Give the quote a title before publishing.";
  for (const field of configuration.fields) {
    if (!field.label.trim() || (field.kind === "select" && (!field.options.length || field.options.some((item) => !item.label.trim())))) {
      return "Give each field a label and add named options for each choice field.";
    }
  }
  const library = configuration.pricingModel?.library;
  if (library) {
    const problem = libraryProblem(library, configuration.fields, configuration.pricing.minimum, "publish", configuration.pricingModel?.rules);
    // Default answers may deliberately select a missing matrix cell or an empty
    // repeatable group. Compatibility is checked against the configuration itself.
    return problem;
  }
  const quote = { ...configuration, currency, business: "", color: "#225642", logo: "" } as const;
  const priced = legacyCurrencyPrices(quote, quote.currency);
  return priceEstimate(priced, defaultAnswers(priced.fields)) ? null : "The preview price is out of range.";
}
