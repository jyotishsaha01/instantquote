import { automaticQuotationSettings, type AutomaticQuotationSettings } from "./automatic-quotation.ts";
import { brandOverrides, type BrandOverrides } from "./branding.ts";
import { currencies } from "./business-profile.ts";
import { maxCents } from "./quote.ts";
import type { Currency, Field, Option, Pricing, Quote } from "./quote.ts";

type QuoteConfiguration = Pick<Quote, "industry" | "title" | "fields" | "pricing">;
export type DraftConfiguration = QuoteConfiguration & { schemaVersion: 1; currencyOverride: Currency | null;
  automaticIssuance?: AutomaticQuotationSettings; appearance?: BrandOverrides };
export type SavedDraft = { configuration: DraftConfiguration; revision: number };

export function quoteDraft(quote: QuoteConfiguration & { automaticIssuance?: AutomaticQuotationSettings; appearance?: BrandOverrides }, currencyOverride: Currency | null = null): DraftConfiguration {
  const { industry, title, fields, pricing, automaticIssuance, appearance } = quote;
  return { schemaVersion: 1, industry, title, fields, pricing, currencyOverride,
    ...(automaticIssuance && { automaticIssuance }), ...(appearance && { appearance }) };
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

function option(value: unknown): value is Option {
  return objectWith(value, ["id", "label", "cents"]) && id(value.id) && text(value.label, 60) && integer(value.cents, maxCents);
}

function uniqueIds<T extends { id: string }>(values: T[]) {
  return new Set(values.map(({ id }) => id)).size === values.length;
}

function field(value: unknown): value is Field {
  return objectWith(value, ["id", "label", "kind", "required", "rate", "options"])
    && id(value.id) && text(value.label, 60) && typeof value.required === "boolean"
    && ["quantity", "select", "checkbox", "text"].some((kind) => kind === value.kind)
    && integer(value.rate, maxCents)
    && Array.isArray(value.options) && value.options.length <= 12
    && value.options.every(option) && uniqueIds(value.options);
}

function pricing(value: unknown): value is Pricing {
  return objectWith(value, ["base", "minimum", "surcharge", "discount"])
    && integer(value.base, maxCents) && integer(value.minimum, maxCents)
    && integer(value.surcharge, 10_000) && integer(value.discount, 10_000);
}

export function draftConfiguration(value: unknown): value is DraftConfiguration {
  const keys = ["schemaVersion", "industry", "title", "fields", "pricing", "currencyOverride"];
  if (value && typeof value === "object" && Object.hasOwn(value, "automaticIssuance")) keys.push("automaticIssuance");
  if (value && typeof value === "object" && Object.hasOwn(value, "appearance")) keys.push("appearance");
  return objectWith(value, keys)
    && (!keys.includes("automaticIssuance") || automaticQuotationSettings(value.automaticIssuance))
    && (!keys.includes("appearance") || brandOverrides(value.appearance) !== null)
    && value.schemaVersion === 1 && id(value.industry) && text(value.title, 80)
    && (value.currencyOverride === null || currencies.some((currency) => currency === value.currencyOverride))
    && Array.isArray(value.fields) && value.fields.length <= 12 && value.fields.every(field) && uniqueIds(value.fields)
    && pricing(value.pricing);
}

export function draftUpdate(value: unknown): SavedDraft | null {
  if (!objectWith(value, ["revision", "configuration"]) || !integer(value.revision, 2_147_483_646)
    || !draftConfiguration(value.configuration)) return null;
  return { revision: value.revision, configuration: value.configuration };
}
