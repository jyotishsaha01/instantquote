import { conditionsConfiguration } from "./condition-rules.ts";
import { experienceConfiguration } from "./quote-experience.ts";
import { fieldLimit, fieldRegion, fieldSettings, optionConfiguration, optionLimit } from "./field-library.ts";
import { basePrices, priceCondition, pricingModel, quantityPricing } from "./pricing-model.ts";
import { automaticQuotationSettings, type AutomaticQuotationSettings } from "./automatic-quotation.ts";
import { brandOverrides, type BrandOverrides } from "./branding.ts";
import { currencies } from "./business-profile.ts";
import { legacyCurrencyPrices, legacyMinorAmount, maxCents } from "./quote.ts";
import { templateDesign } from "./template-design.ts";
import { reusableCopies as validReusableCopies, type ReusableCopy } from "./reusable-service.ts";
import type { Currency, Field, Pricing, Quote } from "./quote.ts";

type QuoteConfiguration = Pick<Quote, "industry" | "title" | "fields" | "pricing" | "pricingModel" | "fieldRegion" | "experience" | "conditions" | "design">;
export type DraftConfiguration = QuoteConfiguration & { schemaVersion: 1; currencyOverride: Currency | null; reusableCopies?: ReusableCopy[];
  automaticIssuance?: AutomaticQuotationSettings; appearance?: BrandOverrides };
export type SavedDraft = { configuration: DraftConfiguration; revision: number };

export function quoteDraft(quote: QuoteConfiguration & { automaticIssuance?: AutomaticQuotationSettings; appearance?: BrandOverrides; reusableCopies?: ReusableCopy[] }, currencyOverride: Currency | null = null): DraftConfiguration {
  const { industry, title, fields, pricing, pricingModel, automaticIssuance, appearance, fieldRegion, experience, conditions, design, reusableCopies } = quote;
  return { schemaVersion: 1, industry, title, fields, pricing, currencyOverride,
    ...(fieldRegion && { fieldRegion }), ...(experience && { experience }), ...(conditions && { conditions }), ...(design && { design }),
    ...(reusableCopies && { reusableCopies }), ...(pricingModel && { pricingModel }), ...(automaticIssuance && { automaticIssuance }), ...(appearance && { appearance }) };
}

function objectWith(value: unknown, keys: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && value.isWellFormed() && !/[\u0000-\u001f\u007f]/u.test(value);
}

function id(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value);
}

function integer(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

function uniqueIds<T extends { id: string }>(values: T[]) {
  return new Set(values.map(({ id }) => id)).size === values.length;
}

function field(value: unknown): value is Field {
  const keys = ["id", "label", "kind", "required", "rate", "options"];
  if (value && typeof value === "object") {
    for (const key of ["measure", "when", "taxable", "settings"]) {
      if (Object.hasOwn(value, key)) keys.push(key);
    }
  }
  return objectWith(value, keys)
    && id(value.id) && text(value.label, 60) && typeof value.required === "boolean"
    && ["quantity", "select", "checkbox", "text", "date", "multi", "content"].some((kind) => kind === value.kind)
    && integer(value.rate, maxCents)
    && Array.isArray(value.options) && value.options.length <= optionLimit
    && value.options.every(optionConfiguration) && uniqueIds(value.options)
    && (!keys.includes("measure") || (value.kind === "quantity" && quantityPricing(value.measure)))
    && (!keys.includes("when") || priceCondition(value.when))
    && (!keys.includes("taxable") || typeof value.taxable === "boolean")
    && (!keys.includes("settings") || fieldSettings(value as Field))
    && (Boolean(value.settings) || (value.kind !== "multi" && value.kind !== "content"));
}

function pricing(value: unknown): value is Pricing {
  const disabled = value && typeof value === "object" && Object.hasOwn(value, "disabled");
  return objectWith(value, disabled ? [...basePrices, "disabled"] : [...basePrices])
    && (!disabled || (Array.isArray(value.disabled) && new Set(value.disabled).size === value.disabled.length
      && value.disabled.every((key) => basePrices.includes(key))))
    && integer(value.base, maxCents) && integer(value.minimum, maxCents)
    && integer(value.surcharge, 10_000) && integer(value.discount, 10_000);
}

export function draftConfiguration(value: unknown): value is DraftConfiguration {
  const keys = ["schemaVersion", "industry", "title", "fields", "pricing", "currencyOverride"];
  if (value && typeof value === "object" && Object.hasOwn(value, "automaticIssuance")) keys.push("automaticIssuance");
  if (value && typeof value === "object" && Object.hasOwn(value, "appearance")) keys.push("appearance");
  if (value && typeof value === "object" && Object.hasOwn(value, "pricingModel")) keys.push("pricingModel");
  if (value && typeof value === "object" && Object.hasOwn(value, "fieldRegion")) keys.push("fieldRegion");
  if (value && typeof value === "object" && Object.hasOwn(value, "experience")) keys.push("experience");
  if (value && typeof value === "object" && Object.hasOwn(value, "conditions")) keys.push("conditions");
  if (value && typeof value === "object" && Object.hasOwn(value, "design")) keys.push("design");
  if (value && typeof value === "object" && Object.hasOwn(value, "reusableCopies")) keys.push("reusableCopies");
  return objectWith(value, keys)
    && (!keys.includes("reusableCopies") || validReusableCopies(value.reusableCopies))
    && (!keys.includes("design") || templateDesign(value.design))
    && (!keys.includes("conditions") || conditionsConfiguration(value.conditions))
    && (!keys.includes("experience") || experienceConfiguration(value.experience))
    && (!keys.includes("fieldRegion") || fieldRegion(value.fieldRegion))
    && (!keys.includes("automaticIssuance") || automaticQuotationSettings(value.automaticIssuance))
    && (!keys.includes("appearance") || brandOverrides(value.appearance) !== null)
    && value.schemaVersion === 1 && id(value.industry) && text(value.title, 80)
    && (value.currencyOverride === null || currencies.some((currency) => currency === value.currencyOverride))
    && Array.isArray(value.fields) && value.fields.length <= fieldLimit && value.fields.every(field) && uniqueIds(value.fields)
    && pricing(value.pricing)
    && (keys.includes("pricingModel")
      ? value.currencyOverride !== null && pricingModel(value.pricingModel, value.fields)
      : value.fields.every(({ kind, measure, when, taxable, settings }) =>
        !when && taxable === undefined && (settings || (kind !== "date" && !measure))));
}

export function draftUpdate(value: unknown): SavedDraft | null {
  if (!objectWith(value, ["revision", "configuration"]) || !integer(value.revision, 2_147_483_646)
    || !draftConfiguration(value.configuration)) return null;
  return { revision: value.revision, configuration: value.configuration };
}

export function pricedDraft(configuration: DraftConfiguration, currency: Currency): DraftConfiguration {
  const priced = legacyCurrencyPrices(configuration, currency);
  const automatic = configuration.automaticIssuance;
  if (priced === configuration || automatic?.maxTotalCents == null) return priced;
  return { ...priced, automaticIssuance: { ...automatic, maxTotalCents: legacyMinorAmount(automatic.maxTotalCents, currency) } };
}
