import { countryTimeZoneData } from "./country-time-zone-data.ts";

const entries = Object.entries(countryTimeZoneData);
const zoneCountries = new Map(entries
  .flatMap(([country, { zones }]) => zones.map((zone) => [zone.toLowerCase(), country] as const)));

export const timeZoneCountries = entries.map(([code, { name }]) => ({ code, name }));

export function timeZonesForCountry(country: string): readonly string[] {
  return Object.hasOwn(countryTimeZoneData, country) ? countryTimeZoneData[country].zones : [];
}

function canonicalTimeZone(timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function countryForTimeZone(timeZone: string): string {
  const direct = zoneCountries.get(timeZone.toLowerCase());
  if (direct) return direct;
  const canonical = canonicalTimeZone(timeZone);
  if (!canonical || canonical === "UTC") return "";
  // Older workspace profiles and browsers can still use IANA aliases.
  const alias = zoneCountries.get(canonical.toLowerCase());
  if (alias) return alias;
  for (const [zone, country] of zoneCountries) {
    if (canonicalTimeZone(zone) === canonical) return country;
  }
  return "";
}

export function timeZoneLabel(timeZone: string): string {
  return (timeZone.split("/").at(-1) ?? timeZone).replaceAll("_", " ");
}
