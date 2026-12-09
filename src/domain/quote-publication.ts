import { conditionProblem } from "./quote-conditions.ts";
import { quoteFieldRegion } from "./markets.ts";
import { draftConfiguration, type DraftConfiguration } from "./quote-draft.ts";
import { activeField, fieldConfigurationProblem, sellingField } from "./field-library.ts";
import { defaultAnswers, legacyCurrencyPrices, priceEstimate } from "./quote.ts";
import { libraryProblem } from "./pricing-library.ts";
import { currencyDigits, type Currency } from "./currency.ts";
import type { Quote } from "./quote.ts";
import { duplicatePricingRule, pricingIntegrityProblem } from "./pricing-readiness.ts";
import { activePriceValue } from "./pricing-model.ts";
import { pricingDependencyProblem } from "./pricing-lifecycle.ts";

export const publishedSlug = /^q-[0-9a-f]{32}$/;
export type QuoteFormSummary = { id: string; title: string; slug: string; lastVersion: number; publishedVersion: number | null; pausedVersion?: number | null; unavailable?: QuoteUnavailable };
export type QuoteVersionSummary = { version: number; title: string; createdAt: string; timeZone: string | null; restoredFrom: number | null; publishedBy?: string; changes?: string[]; restorable?: boolean };
export type PublicQuote = { quote: Quote; version: number };

export type QuoteUnavailable = {
  message: string;
  contact?: { kind: "email" | "phone"; value: string };
};
export const defaultUnavailable: QuoteUnavailable = { message: "This business isn’t accepting quote requests through this page right now." };

export function quoteUnavailable(value: unknown): QuoteUnavailable | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { message, contact } = value as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["message", "contact"].includes(key))
    || typeof message !== "string" || message.length > 280 || !message.isWellFormed() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(message)) return null;
  if (contact === undefined) return { message: message.trim() };
  if (!contact || typeof contact !== "object" || Array.isArray(contact) || Object.keys(contact).length !== 2) return null;
  const { kind, value: input } = contact as Record<string, unknown>;
  if (typeof input !== "string" || input.length > 160) return null;
  const address = input.trim();
  if (kind === "email" && /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address)
    || kind === "phone" && /^\+?[0-9(). -]{7,40}$/.test(address)
      && /^\+?[0-9]{7,15}$/.test(address.replace(/[(). -]/g, ""))) {
    return { message: message.trim(), contact: { kind, value: address } };
  }
  return null;
}

export function unavailableContactHref(contact: NonNullable<QuoteUnavailable["contact"]>) {
  return contact.kind === "email" ? `mailto:${contact.value}` : `tel:${contact.value.replace(/[(). -]/g, "")}`;
}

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
  const region = quoteFieldRegion({ fieldRegion: configuration.fieldRegion, timeZone });
  function conditionAvailable(condition: { field: string; equals: string | boolean }) {
    const source = fields.get(condition.field);
    return source && (source.kind !== "select" || source.options.some(({ id }) => id === condition.equals));
  }
  for (const field of configuration.fields) {
    const issue = fieldConfigurationProblem(field, region);
    if (issue) return issue;
    if (activeField(field) && field.when && !conditionAvailable(field.when)) return `Review the unavailable condition for ${field.label}.`;
  }
  for (const rule of configuration.pricingModel?.rules.filter(({ enabled }) => enabled !== false) ?? []) {
    const quantity = rule.quantityField && fields.get(rule.quantityField);
    const serviceDate = rule.season && fields.get(rule.season.field);
    if ((rule.when && (!conditionAvailable(rule.when) || fields.get(rule.when.field)?.settings?.informationOnly)) || (rule.quantityField && (!quantity || !sellingField(quantity)))
      || (rule.season && (!serviceDate || !activeField(serviceDate)))) return `Review the unavailable field linked to ${rule.name}.`;
  }
  const duplicate = duplicatePricingRule(configuration.pricingModel?.rules ?? []);
  if (duplicate) return duplicate;
  const conditionIssue = conditionProblem({ ...configuration, timeZone });
  if (conditionIssue) return conditionIssue;
  const example = { ...configuration, currency, timeZone, business: "", color: "#225642", logo: "" };
  const priced = legacyCurrencyPrices(example, currency);
  const result = priceEstimate(priced, defaultAnswers(priced.fields));
  if (result) {
    const issue = pricingIntegrityProblem({ ...result, upper: result.upperCents, deposit: result.depositCents });
    if (issue) return issue + " Check the rates, applicable taxes and estimate settings.";
  }
  const library = configuration.pricingModel?.library;
  if (library) {
    const problem = libraryProblem(library, configuration.fields, activePriceValue(configuration.pricing, "minimum"), "publish", configuration.pricingModel?.rules);
    // Default answers may deliberately select a missing matrix cell or an empty
    // repeatable group. Compatibility is checked against the configuration itself.
    if (problem) return problem;
    return null;
  }
  if (configuration.conditions || configuration.fields.some((field) => field.settings)) return null;
  return result ? null : "The preview price is out of range.";
}
