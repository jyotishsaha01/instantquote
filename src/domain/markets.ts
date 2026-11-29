import { countryForTimeZone, timeZonesForCountry } from "./country-time-zones.ts";
import { regionalPricing } from "./currency.ts";

type Region = { phone: string; postal: string; address: string; measurement: "metric" | "imperial" | "mixed"; postalExample?: string };
const regions: Record<string, Region> = {
  US: { phone: "+1", postal: "ZIP code", address: "Street address", measurement: "imperial", postalExample: "12345" },
  GB: { phone: "+44", postal: "Postcode", address: "Address", measurement: "mixed", postalExample: "SW1A 1AA" },
  AU: { phone: "+61", postal: "Postcode", address: "Street address", measurement: "metric", postalExample: "2000" },
  IN: { phone: "+91", postal: "PIN code", address: "Address or landmark", measurement: "metric", postalExample: "110001" },
  AE: { phone: "+971", postal: "P.O. Box (if applicable)", address: "Address or landmark", measurement: "metric", postalExample: "P.O. Box 12345" },
  DE: { phone: "+49", postal: "Postal code", address: "Address", measurement: "metric", postalExample: "10115" },
  FR: { phone: "+33", postal: "Postal code", address: "Address", measurement: "metric", postalExample: "75001" },
  CA: { phone: "+1", postal: "Postal code", address: "Street address", measurement: "mixed", postalExample: "K1A 0B1" },
};

export const launchMarkets = [
  { id: "US", label: "United States", countries: ["US"] },
  { id: "europe", label: "Europe", countries: [] },
  { id: "GB", label: "United Kingdom", countries: ["GB"] },
  { id: "AU", label: "Australia", countries: ["AU"] },
  { id: "IN", label: "India", countries: ["IN"] },
  { id: "AE", label: "UAE", countries: ["AE"] },
] as const;

export function launchCountry(code: string) {
  return launchMarkets.some((market) => market.countries.some((country: string) => country === code));
}

export function regionalSettings(country: string) {
  const region: Region = Object.hasOwn(regions, country) ? regions[country] : {
    phone: "", postal: "Postal code", address: "Address", measurement: "metric",
  };
  return {
    ...region,
    ...regionalPricing[country],
    zones: timeZonesForCountry(country),
  };
}

export function workspaceCountry(country: string | undefined, timeZone: string) {
  return country || countryForTimeZone(timeZone);
}

export function marketTimeZone(country: string, timeZone: string) {
  return timeZonesForCountry(country).includes(timeZone);
}

export function suggestedLocale(country: string, locale: string) {
  return new Intl.Locale(new Intl.Locale(locale).language, { region: country }).toString();
}
