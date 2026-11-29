import { conditionProblem } from "./quote-conditions.ts";
import { draftConfiguration, type DraftConfiguration } from "./quote-draft.ts";
import { activeField, fieldConfigurationProblem, sellingField } from "./field-library.ts";
import { defaultAnswers, legacyCurrencyPrices, priceEstimate } from "./quote.ts";
import { libraryProblem } from "./pricing-library.ts";
import { currencyDigits, type Currency } from "./currency.ts";
import type { Quote } from "./quote.ts";
import { activePriceValue } from "./pricing-model.ts";
import { pricingDependencyProblem } from "./pricing-lifecycle.ts";

export const publishedSlug = /^q-[0-9a-f]{32}$/;
export type QuoteFormSummary = { id: string; title: string; slug: string; lastVersion: number; publishedVersion: number | null };
export type QuoteVersionSummary = { version: number; title: string; createdAt: string; timeZone: string | null; restoredFrom: number | null };
export type PublicQuote = { quote: Quote; version: number };

export function publicationError(configuration: DraftConfiguration, defaultCurrency: Currency = "USD", timeZone = "UTC") {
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
  const dependency = pricingDependencyProblem(configuration);
  if (dependency) return dependency;
  const fields = new Map(configuration.fields.map((field) => [field.id, field]));
  function conditionAvailable(condition: { field: string; equals: string | boolean }) {
    const source = fields.get(condition.field);
    return source && (source.kind !== "select" || source.options.some(({ id }) => id === condition.equals));
  }
  for (const field of configuration.fields) {
    const issue = fieldConfigurationProblem(field, configuration.fieldRegion?.timeZone ?? timeZone);
    if (issue) return issue;
    if (activeField(field) && field.when && !conditionAvailable(field.when)) return `Review the unavailable condition for ${field.label}.`;
  }
  for (const rule of configuration.pricingModel?.rules.filter(({ enabled }) => enabled !== false) ?? []) {
    const quantity = rule.quantityField && fields.get(rule.quantityField);
    const serviceDate = rule.season && fields.get(rule.season.field);
    if ((rule.when && (!conditionAvailable(rule.when) || fields.get(rule.when.field)?.settings?.informationOnly)) || (rule.quantityField && (!quantity || !sellingField(quantity)))
      || (rule.season && (!serviceDate || !activeField(serviceDate)))) return `Review the unavailable field linked to ${rule.name}.`;
  }
  const conditionIssue = conditionProblem({ ...configuration, timeZone });
  if (conditionIssue) return conditionIssue;
  const library = configuration.pricingModel?.library;
  if (library) {
    const problem = libraryProblem(library, configuration.fields, activePriceValue(configuration.pricing, "minimum"), "publish", configuration.pricingModel?.rules);
    // Default answers may deliberately select a missing matrix cell or an empty
    // repeatable group. Compatibility is checked against the configuration itself.
    if (problem) return problem;
    return null;
  }
  if (configuration.conditions || configuration.fields.some((field) => field.settings)) return null;
  const quote = { ...configuration, currency, business: "", color: "#225642", logo: "" } as const;
  const priced = legacyCurrencyPrices(quote, quote.currency);
  return priceEstimate(priced, defaultAnswers(priced.fields)) ? null : "The preview price is out of range.";
}
