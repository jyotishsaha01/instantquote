import { bookingDetails } from "../../../../src/domain/booking";
import { quotationShareToken } from "../../../../src/domain/quotation-share";
import { customerBooking, sharedBooking } from "../../../../src/server/bookings";
import { reserveBookingRequest } from "../../../../src/server/quotation-pdf-limit";
import { customerQuotationDigest, sharedQuotation } from "../../../../src/server/quotation-share";
import { readJsonObject } from "../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../src/server/supabase";
import { failed, json } from "../../../../src/server/workspaces";

export const runtime = "nodejs";
const unavailable = () => json({ error: "This booking link is unavailable. Contact the business for help." }, 404);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  const input = await readJsonObject(request, 4608);
  if (!input || typeof input.token !== "string" || !quotationShareToken.test(input.token)
    || Object.keys(input).some((key) => key !== "token" && key !== "details")) return unavailable();

  const digest = await customerQuotationDigest(input.token).catch(() => null);
  if (!digest) return json({ error: "This booking could not be loaded. Try again." }, 503);
  const capacity = reserveBookingRequest(digest);
  if (!capacity.release) return Response.json({ error: "Too many requests. Try again shortly." }, {
    status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
  });
  try {
    if (!Object.hasOwn(input, "details")) {
      const issued = await sharedQuotation(digest);
      if (!issued?.acceptedAt) return unavailable();
      const result = await sharedBooking(digest, issued);
      return result ? json(result) : unavailable();
    }

    const details = bookingDetails(input.details);
    if (!details) return json({ error: "Check the preferred date, time and booking details." }, 400);
    const { data, error } = await privilegedSupabase().rpc("request_shared_booking", {
      p_digest: digest, p_date: details.date, p_time: details.time, p_location: details.location, p_notes: details.notes,
    });
    if (error) throw error;
    switch (data?.result) {
      case "saved":
      case "duplicate": return json({ request: customerBooking(data.booking) }, data.result === "saved" ? 201 : 200);
      case "existing": return json({ request: customerBooking(data.booking), error: "A request already exists for this quotation." }, 409);
      case "closed": return json({ error: "Booking requests have closed for this quotation. Contact the business for help." }, 409);
      case "date": return json({ field: "date", error: "Choose today or a future date in the business’s time zone." }, 422);
      case "fields": return json({ error: "The requested fields have changed. Reopen your quotation to check the booking options." }, 422);
      default: return unavailable();
    }
  } catch {
    return json({ error: "The booking request could not be processed. Try again." }, 503);
  } finally {
    capacity.release();
  }
}
