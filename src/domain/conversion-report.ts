import type { Currency } from "./quote.ts";

export const reportPeriods = [7, 30, 90] as const;
export type ReportPeriod = typeof reportPeriods[number];
export type ConversionReport = {
  firstDate: string; lastDate: string; timeZone: string;
  views: number; estimates: number; enquiries: number; enquiriesWon: number; quotations: number; accepted: number; won: number;
  estimatedRevenue: { currency: Currency; cents: string }[];
};

export function reportPeriod(input: string | null): ReportPeriod | null {
  if (input === null) return 30;
  return reportPeriods.find((period) => String(period) === input) ?? null;
}

export function acceptanceRate(accepted: number, issued: number) {
  return issued > 0 ? accepted / issued : null;
}

export function formatEstimatedRevenue(cents: string, currency: Currency, locale: string) {
  const amount = BigInt(cents);
  const number = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const digits = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 2 });
  return number.formatToParts(amount / 100n)
    .map((part) => part.type === "fraction" ? digits.format(amount % 100n) : part.value).join("");
}
