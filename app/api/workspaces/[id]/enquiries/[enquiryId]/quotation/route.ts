import { quotationTerms } from "../../../../../../../src/domain/formal-quotation";
import { issuedEnquiryQuotation, quotationUsage } from "../../../../../../../src/server/formal-quotations";
import { readJsonObject } from "../../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../../src/server/supabase";
import { failed, json, logoBucket, workspaceAccess, workspaceIdFormat } from "../../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; enquiryId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id, enquiryId } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(enquiryId)) return failed(404);
    const issued = await issuedEnquiryQuotation(access.supabase, id, enquiryId);
    if (new URL(request.url).searchParams.get("asset") === "logo") {
      if (!issued?.logoPath?.startsWith(id + "/")) return failed(404);
      const { data } = await privilegedSupabase().storage.from(logoBucket).download(issued.logoPath);
      return data ? new Response(data, { headers: {
        "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      } }) : failed(404);
    }
    if (!issued) {
      const { data, error } = await access.supabase.from("workspace_quote_enquiries").select("id")
        .eq("workspace_id", id).eq("id", enquiryId).maybeSingle();
      if (error) return failed(503);
      if (!data) return failed(404);
    }
    return json({ quotation: issued?.quotation ?? null, usage: await quotationUsage(access.supabase, id) });
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, enquiryId } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(enquiryId)) return failed(404);
    const input = quotationTerms(await readJsonObject(request, 16 * 1024));
    if (!input) return json({ error: "Check the validity date and terms." }, 400);
    const { data, error } = await privilegedSupabase().rpc("issue_enquiry_quotation", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_enquiry_id: enquiryId,
      p_valid_until: input.validUntil, p_terms: input.terms,
    });
    if (error) return failed(503);
    switch (data) {
      case "issued":
      case "duplicate": {
        const issued = await issuedEnquiryQuotation(access.supabase, id, enquiryId);
        return issued ? json({ quotation: issued.quotation }, data === "issued" ? 201 : 200) : failed(503);
      }
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "limit": return json({ code: "quotation-limit", error: "You’ve used all five Free quotations for this UTC month.",
        usage: await quotationUsage(access.supabase, id) }, 409);
      case "conflict": return json({ error: "A quotation was already issued for this enquiry. Reopen it to view the issued copy." }, 409);
      case "invalid": return json({ error: "Choose a validity date on or after today in your workspace time zone." }, 400);
      case "invalid-estimate": return json({ error: "The estimate could not be verified. Review this enquiry before issuing." }, 422);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
