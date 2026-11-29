import { formatMoney } from "./currency.ts";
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
  return formatMoney(BigInt(cents), currency, locale);
}
