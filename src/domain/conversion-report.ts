export const reportPeriods = [7, 30, 90] as const;
export type ReportPeriod = typeof reportPeriods[number];

export const analyticsSources = ["shared", "inline", "popup", "qr", "button", "unknown"] as const;
export type AnalyticsSource = typeof analyticsSources[number];
export const sourceLabels: Record<AnalyticsSource, string> = {
  shared: "Shared links", inline: "Website inline", popup: "Website popup",
  qr: "QR codes", button: "Website button", unknown: "Direct / unknown",
};

export type ConversionReport = {
  firstDate: string; lastDate: string; timeZone: string;
  views: number; enquiries: number; accepted: number;
  sources: { source: AnalyticsSource; views: number; enquiries: number }[];
  generators: { id: string; title: string }[];
};

export function reportPeriod(input: string | null): ReportPeriod | null {
  if (input === null) return 30;
  return reportPeriods.find((period) => String(period) === input) ?? null;
}

export function enquiryRate(enquiries: number, views: number) {
  return views > 0 ? enquiries / views : null;
}
