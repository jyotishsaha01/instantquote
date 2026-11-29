import type { Currency, Quote } from "./quote.ts";
import { timeZonesForCountry } from "./country-time-zones.ts";
import { resolveBrandTheme, type BrandOverrides, type BrandTheme } from "./branding.ts";

import { currencies } from "./currency.ts";
export { currencies } from "./currency.ts";
export type BusinessValues = {
  name: string; contactEmail: string; locale: string; timeZone: string; currency: Currency; color: string;
};
export type BusinessDetails = { industry: string; countryCode: string; website: string };
export type BusinessInfo = { phone: string; address: string; description: string; taxRegistration: string; validityDays: number; terms: string };
export type BusinessDocumentDetails = Pick<BusinessInfo, "address" | "taxRegistration"> & { website: string };
export type BusinessProfile = BusinessValues & BusinessDetails & {
  id: string; logoUrl: string; coverUrl: string; branding: BrandTheme; info: BusinessInfo;
};

export const businessDetailDefaults: BusinessDetails = { industry: "", countryCode: "", website: "" };
export const businessInfoDefaults: BusinessInfo = { phone: "", address: "", description: "", taxRegistration: "", validityDays: 0, terms: "" };

export function businessInfo(value: unknown): BusinessInfo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !Object.hasOwn(businessInfoDefaults, key))) return null;
  const limits = { phone: 40, address: 450, description: 350, taxRegistration: 100, terms: 2000 } as const;
  const info = { ...businessInfoDefaults };
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    if (!Object.hasOwn(input, key)) continue;
    const text = input[key];
    if (typeof text !== "string" || text.length > limits[key] || !text.isWellFormed()
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return null;
    info[key] = text.replaceAll("\r\n", "\n").trim();
  }
  if (info.phone && !/^\+?[0-9(). -]{4,40}$/.test(info.phone)) return null;
  if (Object.hasOwn(input, "validityDays")) {
    const days = input.validityDays;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 0 || days > 365) return null;
    info.validityDays = days;
  }
  return info;
}

export function defaultQuotationValidity(days: number, timeZone: string, now = new Date()) {
  if (!days) return "";
  const local = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "numeric", day: "numeric", timeZone }).formatToParts(now);
  const part = (type: string) => Number(local.find((item) => item.type === type)?.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day") + days)).toISOString().slice(0, 10);
}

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

export function applyBusiness(quote: Quote, profile: Pick<BusinessProfile, "name" | "logoUrl" | "color">
  & Partial<Pick<BusinessProfile, "branding" | "coverUrl" | "info">>, appearance?: BrandOverrides): Quote {
  const branding = resolveBrandTheme(profile.color, profile.branding, appearance);
  return { ...quote, business: profile.name, logo: profile.logoUrl, color: branding.primary,
    branding, cover: profile.coverUrl, description: profile.info?.description };
}
