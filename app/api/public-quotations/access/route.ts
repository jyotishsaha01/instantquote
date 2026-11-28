import { quotationShareToken } from "../../../../src/domain/quotation-share";
import { downloadQuotationLogo } from "../../../../src/server/formal-quotations";
import { quotationPdfResponse } from "../../../../src/server/quotation-download";
import { customerQuotation, quotationShareDigest, sharedQuotation } from "../../../../src/server/quotation-share";
import { readJsonObject } from "../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../src/server/supabase";
import { failed, json } from "../../../../src/server/workspaces";

export const runtime = "nodejs";

const unavailable = () => json({ error: "This quotation link is unavailable. Ask the business for a new link." }, 404);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const input = await readJsonObject(request, 256);
    const token = input?.token;
    const action = input?.action;
    if (typeof token !== "string" || !quotationShareToken.test(token)
      || (action !== "view" && action !== "pdf" && action !== "logo" && action !== "accept")
      || Object.keys(input ?? {}).some((key) => key !== "token" && key !== "action")) return unavailable();

    const digest = quotationShareDigest(token);
    if (action === "accept") {
      const { data, error } = await privilegedSupabase().rpc("accept_shared_quotation", { p_digest: digest });
      if (error) throw error;
      if (data?.status === "accepted") return json({ acceptedAt: data.acceptedAt });
      if (data?.status === "disabled") return json({ error: "Online acceptance is unavailable for this quotation." }, 409);
      return unavailable();
    }
    const issued = await sharedQuotation(digest);
    if (!issued) return unavailable();
    if (action === "view") {
      return json({ quotation: customerQuotation(issued.quotation), expiresAt: issued.expiresAt,
        options: issued.options, acceptedAt: issued.acceptedAt });
    }
    if (action === "pdf") {
      return await quotationPdfResponse(issued.workspaceId, issued, `share:${issued.workspaceId}:${issued.quotation.id}`);
    }
    const image = issued.logoPath && await downloadQuotationLogo(issued.workspaceId, issued.logoPath);
    return image ? new Response(image, { headers: {
      "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } }) : unavailable();
  } catch {
    return json({ error: "This quotation could not be loaded. Try again." }, 503);
  }
}
