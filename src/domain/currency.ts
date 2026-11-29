export const currencyDigits = {
  USD: 2, GBP: 2, EUR: 2, AUD: 2, INR: 2, CAD: 2, AED: 2, SGD: 2, JPY: 0, KWD: 3,
} as const;
export type Currency = keyof typeof currencyDigits;
export const currencies = Object.keys(currencyDigits) as Currency[];

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && Object.hasOwn(currencyDigits, value);
}

export function parseDecimal(raw: string, digits: number, max: number): number | null {
  if (!/^\d{1,9}(?:\.\d*)?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > digits || (digits === 0 && raw.includes("."))) return null;
  const units = BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, "0") || "0");
  return units <= BigInt(max) ? Number(units) : null;
}

export function minorDecimal(units: number | bigint, digits: number): `${number}` {
  const amount = BigInt(units);
  const absolute = (amount < 0n ? -amount : amount).toString().padStart(digits + 1, "0");
  const value = digits ? absolute.slice(0, -digits) + "." + absolute.slice(-digits) : absolute;
  return `${amount < 0n ? "-" : ""}${value}` as `${number}`;
}

export function formatMoney(units: number | bigint, currency: Currency, locale = "en-US", currencyDisplay: "symbol" | "code" = "symbol") {
  return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay })
    .format(minorDecimal(units, currencyDigits[currency]));
}

export const regionalPricing: Partial<Record<string, { currency: Currency; tax: string }>> = {
  IN: { currency: "INR", tax: "GST" }, US: { currency: "USD", tax: "Sales Tax" },
  GB: { currency: "GBP", tax: "VAT" }, AU: { currency: "AUD", tax: "GST" },
  CA: { currency: "CAD", tax: "GST/HST/PST" }, AE: { currency: "AED", tax: "VAT" },
  DE: { currency: "EUR", tax: "VAT" }, SG: { currency: "SGD", tax: "GST" },
  JP: { currency: "JPY", tax: "Consumption Tax" }, KW: { currency: "KWD", tax: "Tax" },
};
for (const country of ["AD","AT","BE","BG","CY","EE","ES","FI","FR","GR","HR","IE","IT","LT","LU","LV","MC","ME","MT","NL","PT","SI","SK","SM","VA"]) {
  regionalPricing[country] = { currency: "EUR", tax: "VAT" };
}
