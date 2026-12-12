import { enquiryText, isEnquiryDate, type QuoteEnquiryAnswer } from "./quote-enquiry.ts";
import type { EmailStatusSummary } from "./transactional-email.ts";
import type { FormalQuotation } from "./formal-quotation.ts";

export const bookingKinds = {
  wedding: { label: "Wedding booking", date: "Preferred wedding date", location: "Venue or location" },
  cleaning: { label: "Cleaning visit", date: "Preferred cleaning date", location: "Service location" },
  site: { label: "Site visit", date: "Preferred visit date", location: "Site location" },
  appointment: { label: "Appointment", date: "Preferred appointment date", location: "Location" },
  consultation: { label: "Consultation", date: "Preferred consultation date", location: "Meeting location" },
  project: { label: "Project start", date: "Preferred project start date", location: "Project location" },
  service: { label: "Service booking", date: "Preferred service date", location: "Service location" },
} as const;

export type BookingKind = keyof typeof bookingKinds;
export const bookingTimes = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", flexible: "Flexible" } as const;
export type BookingTime = keyof typeof bookingTimes;
export type BookingSettings = { enabled: boolean; kind: BookingKind; time: boolean; location: boolean; notes: boolean };
export type BookingDetails = { date: string; time: BookingTime | null; location: string | null; notes: string | null };
export const bookingStatusLabels = { pending: "Awaiting confirmation", confirmed: "Confirmed", unavailable: "Date unavailable", cancelled: "Cancelled" } as const;
export type BookingStatus = keyof typeof bookingStatusLabels;
export type BookingRequest = BookingDetails & { id: string; kind: BookingKind; status: BookingStatus; version: number; createdAt: string };
export type BookingOffer = { settings: BookingSettings; today: string; preferredDate?: string; preferredLocation?: string };
export type BusinessBooking = Omit<BookingRequest, "notes" | "location"> & {
  quotationId: string; revision: number; customer: string; title: string;
  timeZone: string; locale: string; totalCents: number; currency: FormalQuotation["currency"];
};
export type BookingDashboard = { requests: BusinessBooking[]; total: number; pending: number; confirmed: number };
export type BookingRecord = BusinessBooking & Pick<BookingDetails, "notes" | "location"> & {
  transactionalEmails?: EmailStatusSummary[];
  enquiryId: string | null; email: string; phone: string | null;
  history: { version: number; status: BookingStatus; at: string }[];
};

export function bookingDefaults(quote: Pick<FormalQuotation, "title" | "industry">): BookingSettings {
  const context = (quote.title + " " + (quote.industry ?? "")).toLowerCase();
  const kind = /wedding/.test(context) ? "wedding"
    : /cleaning/.test(context) ? "cleaning" : /roof|hvac|plumb|electric|inspection|survey/.test(context) ? "site"
      : /consult/.test(context) ? "consultation" : /groom|detailing|photograph|coaching|repair/.test(context) ? "appointment"
        : /design|renovation|flooring|painting|landscap/.test(context) ? "project" : "service";
  return { enabled: false, kind, time: true, location: kind === "wedding" || kind === "site" || kind === "cleaning", notes: true };
}

export function bookingSettings(value: unknown): BookingSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const { enabled, kind, time, location, notes } = data;
  if (Object.keys(data).length !== 5 || typeof enabled !== "boolean" || typeof kind !== "string" || !Object.hasOwn(bookingKinds, kind)
    || typeof time !== "boolean" || typeof location !== "boolean" || typeof notes !== "boolean") return null;
  return { enabled, kind: kind as BookingKind, time, location, notes };
}

export function bookingDetails(input: unknown): BookingDetails | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const data = input as Record<string, unknown>;
  const { date, time, location } = data;
  const notes = typeof data.notes === "string" ? data.notes.replace(/\r\n?/g, "\n") : data.notes;
  if (Object.keys(data).length !== 4 || typeof date !== "string" || !isEnquiryDate(date)
    || (time !== null && (typeof time !== "string" || !Object.hasOwn(bookingTimes, time)))
    || (location !== null && !enquiryText(location, 160)) || (notes !== null && (typeof notes !== "string" || !enquiryText(notes.replaceAll("\n", " "), 500)))) return null;
  return { date, time: time as BookingTime | null, location: location?.trim() || null, notes: notes?.trim() || null };
}

export function bookingToday(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);
}

export function formatBookingDate(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(date));
}

export function bookingPrefill(settings: BookingSettings, today: string, answers: QuoteEnquiryAnswer[]): BookingOffer {
  const date = answers.find(({ fieldId, value }) =>
    typeof value === "string" && isEnquiryDate(value) && value >= today &&
    /^(?:date|preferred-date|event-date|wedding-date|service-date|visit-date|appointment-date|start-date|collection)$/.test(fieldId))?.value;
  const location = settings.location && answers.find(({ fieldId, value }) =>
    typeof value === "string" && enquiryText(value, 160) && /^(?:wedding-venue|venue|service-location|site-location|location)$/.test(fieldId))?.value;
  return { settings, today, ...(typeof date === "string" && { preferredDate: date }),
    ...(typeof location === "string" && { preferredLocation: location }) };
}
