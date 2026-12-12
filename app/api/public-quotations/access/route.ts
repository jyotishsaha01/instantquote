import { validQuotationRevision } from "../../../../src/domain/quotation-revision";
import { quotationPdfAppearance } from "../../../../src/domain/quotation-pdf-settings";
import { quotationShareToken } from "../../../../src/domain/quotation-share";
import { quotationImageResponse } from "../../../../src/server/formal-quotations";
import { reserveQuotationAcceptance } from "../../../../src/server/quotation-pdf-limit";
import { quotationPdfResponse } from "../../../../src/server/quotation-download";
import { customerQuotation, customerQuotationDigest, sharedQuotation } from "../../../../src/server/quotation-share";
import { readJsonObject } from "../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../src/server/supabase";
import { failed, json } from "../../../../src/server/workspaces";

export const runtime = "nodejs";

const unavailable = () => json({ error: "This quotation link is unavailable. Ask the business for a new link." }, 404);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const input = await readJsonObject(request, 256);
    if (!input) return unavailable();
    const { token, action } = input;
    if (typeof token !== "string" || !quotationShareToken.test(token)
      || (action !== "view" && action !== "pdf" && action !== "logo" && action !== "cover" && action !== "accept")) return unavailable();
    const permitted = action === "accept" ? ["token", "action", "revision", "totalCents", "currency", "acknowledged"] : ["token", "action"];
    if (Object.keys(input).some((key) => !permitted.includes(key))) return unavailable();

    const digest = await customerQuotationDigest(token);
    if (action === "accept") {
      const { revision, totalCents, currency, acknowledged } = input;
      if (acknowledged !== true || !validQuotationRevision(revision) ||
        typeof totalCents !== "number" || !Number.isSafeInteger(totalCents) || totalCents < 0 ||
        typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) {
        return json({ error: "Review the quotation and acknowledge its terms before confirming." }, 400);
      }
      const capacity = reserveQuotationAcceptance(digest);
      if (!capacity.release) return Response.json({ error: "Too many requests. Try again shortly." }, {
        status: 429, headers: { "Retry-After": String(capacity.retryAfter), "Cache-Control": "private, no-store" },
      });
      try {
        const { data, error } = await privilegedSupabase().rpc("accept_shared_quotation", {
          p_digest: digest, p_revision: revision, p_total_cents: totalCents, p_currency: currency, p_acknowledged: acknowledged,
        });
        if (error) throw error;
        if (data?.status === "accepted") return json({ acceptedAt: data.acceptedAt });
        if (data?.status === "disabled" || data?.status === "superseded" || data?.status === "expired" || data?.status === "mismatch") {
          return json({ code: data.status, error: "This quotation has changed. Review its current status." }, 409);
        }
        return unavailable();
      } finally {
        capacity.release();
      }
    }
    const issued = await sharedQuotation(digest);
    if (!issued) return unavailable();
    if (action === "view") {
      return json({ quotation: customerQuotation(issued.quotation), expiresAt: issued.expiresAt, serverTime: Date.now(),
        viewUntil: issued.viewUntil, status: issued.status, options: issued.options, acceptedAt: issued.acceptedAt,
        introduction: quotationPdfAppearance(issued.quotation, issued.quotation.pdf).introduction });
    }
    if (action === "pdf") {
      return await quotationPdfResponse(issued.workspaceId, issued, `share:${issued.workspaceId}:${issued.quotation.id}`);
    }
    return await quotationImageResponse(issued.workspaceId, issued, action) ?? unavailable();
  } catch {
    return json({ error: "This quotation could not be loaded. Try again." }, 503);
  }
}
