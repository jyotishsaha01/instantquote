import type { Currency, Quote } from "./quote.ts";
import { timeZonesForCountry } from "./country-time-zones.ts";

export const currencies = ["USD", "GBP", "EUR", "AUD"] as const;
export type BusinessValues = {
  name: string; contactEmail: string; locale: string; timeZone: string; currency: Currency; color: string;
};
export type BusinessDetails = { industry: string; countryCode: string; website: string };
export type BusinessProfile = BusinessValues & BusinessDetails & { id: string; logoUrl: string };

export const businessDetailDefaults: BusinessDetails = { industry: "", countryCode: "", website: "" };

export const businessDefaults: BusinessValues = {
  name: "", contactEmail: "", locale: "en-US", timeZone: "UTC", currency: "USD", color: "#225642",
};

export function businessValues(input: unknown): BusinessValues | undefined {
  if (typeof input !== "object" || input === null) return;
  const { name, contactEmail, locale, timeZone, currency, color } = input as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.length > 70
    || typeof contactEmail !== "string" || contactEmail.length > 160
    || (contactEmail !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))
    || typeof locale !== "string" || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,4}$/.test(locale)
    || typeof timeZone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/.test(timeZone)
    || typeof currency !== "string" || !currencies.some((code) => code === currency)
    || typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color)) return;
  try {
    Intl.getCanonicalLocales(locale);
    new Intl.DateTimeFormat(locale, { timeZone });
  } catch {
    return;
  }
  return { name: name.trim(), contactEmail, locale, timeZone, currency: currency as Currency, color: color.toLowerCase() };
}

export function businessDetails(input: Record<string, unknown>, required = false): Partial<BusinessDetails> | undefined {
  const { industry, countryCode, website } = input;
  const details: Partial<BusinessDetails> = {};
  if (industry !== undefined || required) {
    if (typeof industry !== "string" || industry.length > 80 || !industry.isWellFormed()
      || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(industry) || (required && !industry.trim())) return;
    details.industry = industry.trim();
  }
  if (countryCode !== undefined || required) {
    if (typeof countryCode !== "string" || ((countryCode || required) && !timeZonesForCountry(countryCode).length)) return;
    details.countryCode = countryCode;
  }
  if (website !== undefined) {
    if (typeof website !== "string" || website.length > 500 || /[\s\\]/u.test(website.trim())) return;
    details.website = website.trim();
    if (details.website) {
      try {
        const url = new URL(details.website);
        if (!/^https?:\/\//i.test(details.website) || !url.hostname || url.username || url.password || url.href.length > 500) return;
        details.website = url.href;
      } catch {
        return;
      }
    }
  }
  return details;
}

export function applyBusiness(quote: Quote, profile: Pick<BusinessProfile, "name" | "logoUrl" | "color">): Quote {
  return { ...quote, business: profile.name, logo: profile.logoUrl, color: profile.color };
}
