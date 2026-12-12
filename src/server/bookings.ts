import "server-only";

import { bookingPrefill, bookingSettings, bookingToday, type BookingKind, type BookingStatus, type BookingTime, type BookingRequest } from "../domain/booking";
import type { sharedQuotation } from "./quotation-share";
import { privilegedSupabase } from "./supabase";

const bookingColumns = "id,preferred_date,time_preference,location,notes,kind,status,version,created_at";

export type BookingRow = {
  id: string; preferred_date: string; time_preference: BookingTime | null; location: string | null; notes: string | null;
  kind: BookingKind; status: BookingStatus; version: number; created_at: string;
};

export function customerBooking(row: BookingRow): BookingRequest {
  return {
    id: row.id, date: row.preferred_date, time: row.time_preference, location: row.location, notes: row.notes,
    kind: row.kind, status: row.status, version: row.version, createdAt: row.created_at,
  };
}

export async function sharedBooking(digest: string, issued: NonNullable<Awaited<ReturnType<typeof sharedQuotation>>>) {
  const client = privilegedSupabase();
  const key = { workspace_id: issued.workspaceId, quotation_id: issued.quotation.id, revision: issued.quotation.revision };
  const [request, link] = await Promise.all([
    client.from("workspace_booking_requests").select(bookingColumns).match(key).maybeSingle<BookingRow>(),
    client.from("workspace_quotation_share_links").select("booking_settings").match(key)
      .eq("token_digest", digest).is("revoked_at", null).maybeSingle(),
  ]);
  if (request.error || link.error) throw request.error ?? link.error;
  if (!link.data) return null;
  if (request.data) return { request: customerBooking(request.data) };

  const settings = bookingSettings(link.data.booking_settings);
  if (!settings?.enabled || issued.superseded || Date.parse(issued.expiresAt) <= Date.now()) return {};
  const today = bookingToday(issued.quotation.timeZone);
  if (issued.quotation.validUntil < today) return {};
  const enquiry = issued.enquiryId ? await client.from("workspace_quote_enquiries").select("answers")
    .eq("workspace_id", issued.workspaceId).eq("id", issued.enquiryId).maybeSingle() : null;
  if (enquiry?.error) throw enquiry.error;
  return { offer: bookingPrefill(settings, today, enquiry?.data?.answers ?? []) };
}
