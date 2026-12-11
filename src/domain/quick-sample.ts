import { launchCountry, marketTimeZone, regionalSettings, suggestedLocale } from "./markets.ts";
import { safeFieldText } from "./field-library.ts";
import { quoteDraft } from "./quote-draft.ts";
import { legacyCurrencyPrices, maxCents, type Quote } from "./quote.ts";
import { fromTemplateWithConditions, templateFor } from "./templates.ts";

export type QuickSample = { template: string; country: string; timeZone: string; business: string; base?: number; colour?: string; release?: number };
export const sampleExpirySeconds = 24 * 3600;
export const sampleDestination = "/app/sample";

export function quickSample(value: unknown, approvedTemplate = (id: string) => Boolean(templateFor(id))): QuickSample | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { template, country, timeZone, business, base, colour, release } = value as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["template", "country", "timeZone", "business", "base", "colour", "release"].includes(key))
    || typeof template !== "string" || !approvedTemplate(template)
    || typeof country !== "string" || !launchCountry(country)
    || typeof timeZone !== "string" || !marketTimeZone(country, timeZone)
    || !safeFieldText(business, 70)
    || (base !== undefined && (typeof base !== "number" || !Number.isInteger(base) || base < 0 || base > maxCents))
    || (release !== undefined && (typeof release !== "number" || !Number.isSafeInteger(release) || release < 2 || release >= 2147483647))
    || (colour !== undefined && (typeof colour !== "string" || !/^#[a-f0-9]{6}$/i.test(colour)))) return null;
  return { template, country, timeZone, business: business.trim(), ...(base !== undefined && { base }), ...(colour && { colour }), ...(typeof release === "number" && { release }) };
}

export function sampleQuote(sample: QuickSample, prepared?: Quote, suggestedCurrency = regionalSettings(sample.country).currency ?? "USD") {
  const currency = prepared?.currency ?? suggestedCurrency;
  const starter = prepared ?? fromTemplateWithConditions(sample.template, currency, sample.country);
  const template = legacyCurrencyPrices(starter, currency);
  return {
    ...template, currency, business: sample.business || template.business, color: sample.colour ?? template.color,
    ...(template.branding && sample.colour && { branding: { ...template.branding, primary: sample.colour } }),
    locale: suggestedLocale(sample.country, "en"), timeZone: sample.timeZone, countryCode: sample.country,
    fieldRegion: { countryCode: sample.country, timeZone: sample.timeZone },
    pricing: { ...template.pricing, base: sample.base ?? template.pricing.base },
  };
}

export function sampleDraft(sample: QuickSample, prepared?: Quote, currency?: Quote["currency"]) {
  const quote = sampleQuote(sample,prepared,currency);
  return quoteDraft({ ...quote, appearance: quote.branding ?? (sample.colour ? { primary: sample.colour } : undefined) }, quote.currency);
}
