import type { Currency, Quote } from "./quote.ts";

export const currencies = ["USD", "GBP", "EUR", "AUD"] as const;
export type BusinessValues = {
  name: string; contactEmail: string; locale: string; timeZone: string; currency: Currency; color: string;
};
export type BusinessProfile = BusinessValues & { id: string; logoUrl: string };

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

export function applyBusiness(quote: Quote, profile: BusinessProfile): Quote {
  return { ...quote, business: profile.name, logo: profile.logoUrl, color: profile.color };
}
