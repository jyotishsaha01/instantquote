import { requestedQuotationRevision } from "../../../../../../src/domain/quotation-revision";
import { manualQuotationDraft, manualQuotationVersion } from "../../../../../../src/domain/manual-quotation";
import { hasWorkspacePermission } from "../../../../../../src/domain/workspace-team";
import { issuedWorkspaceQuotation, quotationImageResponse, quotationUsage } from "../../../../../../src/server/formal-quotations";
import { quotationEnquiryDetails, readManualQuotationDraft, readQuotationReview, reviewedQuotation } from "../../../../../../src/server/manual-quotations";
import { readJsonObject } from "../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; quotationId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "prepareQuotations");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const search = new URL(request.url).searchParams;
    const revision = requestedQuotationRevision(search.get("revision"));
    if (revision === null) return failed(400);
    const asset = search.get("asset");
    if (search.get("preview") === "1") {
      const result = await readQuotationReview(id, access.user.id, quotationId);
      if (result.status === "conflict" || result.status === "issued") return json({ error: "The quotation changed. Reopen the latest version." }, 409);
      if (result.status === "invalid") return json({ error: "Check the amounts, customer and validity date before reviewing." }, 422);
      if (!result.document) return failed(404);
      const document = reviewedQuotation(result.document);
      if (asset === "logo" || asset === "cover") return await quotationImageResponse(id, document, asset) ?? failed(404);
      return json({ quotation: document.quotation, version: result.version, review: result.review });
    }
    if (hasWorkspacePermission(access.role, "manageQuotations")) {
      const issued = await issuedWorkspaceQuotation(access.supabase, id, quotationId, revision);
      if (asset === "logo" || asset === "cover") return await quotationImageResponse(id, issued, asset) ?? failed(404);
      if (issued) {
        const enquiry = issued.enquiryId ? await quotationEnquiryDetails(access.supabase, id, issued.enquiryId) : null;
        return json({ quotation: issued.quotation, ...(enquiry && { enquiry }) });
      }
    }
    if (revision || asset) return failed(404);
    const draft = await readManualQuotationDraft(access.supabase, id, quotationId);
    return draft ? json(draft) : failed(404);
  } catch {
    return failed(503);
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "prepareQuotations");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const input = await readJsonObject(request, 32768);
    const draft = manualQuotationDraft(input?.draft);
    if (!draft || !manualQuotationVersion(input?.version, 0)
      || Object.keys(input ?? {}).some((key) => key !== "draft" && key !== "version")) {
      return json({ error: "Check the quotation details and amounts." }, 400);
    }
    const { data, error } = await privilegedSupabase().rpc("save_manual_quotation_draft", {
      p_workspace_id: id, p_actor_id: access.user.id, p_quotation_id: quotationId, p_version: input?.version, p_draft: draft,
    });
    if (error) return failed(503);
    switch (data?.status) {
      case "created":
      case "saved":
      case "unchanged": return json({ draft, version: data.version }, data.status === "created" ? 201 : 200);
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "invalid": return json({ error: "A revision keeps the original customer, title and currency." }, 422);
      case "issued": {
        if (!hasWorkspacePermission(access.role, "manageQuotations")) return failed(404);
        return json({ error: "This quotation changed. Reopen it to see the latest version." }, 409);
      }
      case "conflict": return json({ error: "This quotation changed. Reopen it to see the latest version." }, 409);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "manageQuotations");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const input = await readJsonObject(request, 256);
    if (!manualQuotationVersion(input?.version) || Object.keys(input ?? {}).some((key) => key !== "version" && key !== "review")
      || (input?.review !== undefined && (typeof input.review !== "string" || !/^[a-f0-9]{64}$/.test(input.review)))) return failed(400);
    if (typeof input?.review === "string") {
      const { data, error } = await privilegedSupabase().rpc("issue_reviewed_quotation_draft", {
        p_workspace_id: id, p_actor_id: access.user.id, p_draft_id: quotationId, p_version: input.version, p_review: input.review,
      });
      if (error) return failed(503);
      if (data?.status === "issued" || data?.status === "duplicate") {
        const issued = await issuedWorkspaceQuotation(access.supabase, id, data.id, data.revision);
        return issued ? json({ quotation: issued.quotation }, data.status === "issued" ? 201 : 200) : failed(503);
      }
      if (data?.status === "conflict") return json({ error: "The draft or branding changed. Review the latest version before issuing." }, 409);
      if (data?.status === "not-found") return failed(404);
      if (data?.status === "forbidden") return failed(403);
      if (data?.status === "invalid") return json({ error: "Check the customer, amounts and validity date before issuing." }, 422);
      if (data?.status === "unchanged") return json({ error: "Change the terms, validity date or pricing before issuing a revision." }, 422);
      if (data?.status === "limit") return json({ error: "The quotation limit has been reached. Your draft is saved.", usage: await quotationUsage(access.supabase, id) }, 429);
      return failed(503);
    }
    const { data, error } = await privilegedSupabase().rpc("issue_manual_quotation", {
      p_workspace_id: id, p_actor_id: access.user.id, p_quotation_id: quotationId, p_version: input?.version,
    });
    if (error) return failed(503);
    switch (data) {
      case "issued":
      case "duplicate": {
        const issued = await issuedWorkspaceQuotation(access.supabase, id, quotationId);
        return issued ? json({ quotation: issued.quotation }, data === "issued" ? 201 : 200) : failed(503);
      }
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "review-required": return json({ error: "Review and approve this draft before issuing." }, 422);
      case "limit": return json({ code: "quotation-limit", error: "You’ve used all five Free quotations for this UTC month.",
        usage: await quotationUsage(access.supabase, id) }, 409);
      case "conflict": return json({ error: "This draft changed. Reopen it before issuing." }, 409);
      case "invalid": return json({ error: "Check the customer, line items, discount and validity date. Use today or later in your workspace time zone." }, 422);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "deleteQuotationDraft");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const input = await readJsonObject(request, 256);
    if (input?.confirm !== true || !manualQuotationVersion(input.version)
      || Object.keys(input).some((key) => key !== "version" && key !== "confirm")) return failed(400);
    const { data, error } = await privilegedSupabase().rpc("delete_manual_quotation_draft", {
      p_workspace_id: id, p_actor_id: access.user.id, p_quotation_id: quotationId, p_version: input.version,
    });
    if (error) return failed(503);
    switch (data) {
      case "deleted": return json({ deleted: true });
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "retained": return json({ error: "Issued quotations are retained in your history." }, 409);
      case "conflict": return json({ error: "This draft changed. Reload it before deleting." }, 409);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
