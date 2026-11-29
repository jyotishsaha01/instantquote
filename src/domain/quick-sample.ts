import { launchCountry, marketTimeZone, regionalSettings, suggestedLocale } from "./markets.ts";
import { safeFieldText } from "./field-library.ts";
import { quoteDraft } from "./quote-draft.ts";
import { legacyCurrencyPrices, maxCents } from "./quote.ts";
import { fromTemplateWithConditions, templateFor } from "./templates.ts";

export type QuickSample = { template: string; country: string; timeZone: string; business: string; base?: number; colour?: string };
export const sampleExpirySeconds = 24 * 3600;
export const sampleDestination = "/app/sample";

export function quickSample(value: unknown): QuickSample | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { template, country, timeZone, business, base, colour } = value as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["template", "country", "timeZone", "business", "base", "colour"].includes(key))
    || typeof template !== "string" || !templateFor(template)
    || typeof country !== "string" || !launchCountry(country)
    || typeof timeZone !== "string" || !marketTimeZone(country, timeZone)
    || !safeFieldText(business, 70)
    || (base !== undefined && (typeof base !== "number" || !Number.isInteger(base) || base < 0 || base > maxCents))
    || (colour !== undefined && (typeof colour !== "string" || !/^#[a-f0-9]{6}$/i.test(colour)))) return null;
  return { template, country, timeZone, business: business.trim(), ...(base !== undefined && { base }), ...(colour && { colour }) };
}

export function sampleQuote(sample: QuickSample) {
  const currency = regionalSettings(sample.country).currency ?? "USD";
  const template = legacyCurrencyPrices(fromTemplateWithConditions(sample.template, currency, sample.country), currency);
  return {
    ...template, currency, business: sample.business || template.business, color: sample.colour ?? template.color,
    locale: suggestedLocale(sample.country, "en"), timeZone: sample.timeZone, countryCode: sample.country,
    fieldRegion: { countryCode: sample.country, timeZone: sample.timeZone },
    pricing: { ...template.pricing, base: sample.base ?? template.pricing.base },
  };
}

export function sampleDraft(sample: QuickSample) {
  const quote = sampleQuote(sample);
  return quoteDraft({ ...quote, ...(sample.colour && { appearance: { primary: sample.colour } }) }, quote.currency);
}
