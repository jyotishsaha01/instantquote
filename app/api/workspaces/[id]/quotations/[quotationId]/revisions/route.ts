import { issuedQuotationStatus } from "../../../../../../../src/domain/formal-quotation";
import { quotationRevisionChange, requestedQuotationRevision, validQuotationRevision, type QuotationRevisionEntry } from "../../../../../../../src/domain/quotation-revision";
import { issuedWorkspaceQuotation } from "../../../../../../../src/server/formal-quotations";
import { readJsonObject } from "../../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; quotationId: string }> };
const pageSize = 20;

export async function GET(request: Request, { params }: Context) {
  try {
    const { id, quotationId } = await params;
    const access = await workspaceAccess(id, "manageQuotations");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(quotationId)) return failed(404);
    const before = requestedQuotationRevision(new URL(request.url).searchParams.get("before"));
    if (before === null) return failed(400);
    const query = access.supabase.from("workspace_quotation_versions").select("revision,issued_at,total_cents,currency,valid_until,time_zone:snapshot->>timeZone")
      .eq("workspace_id", id).eq("id", quotationId).order("revision", { ascending: false }).limit(pageSize + 1);
    if (before) query.lt("revision", before);
    const { data: versions, error } = await query;
    if (error) return failed(503);
    if (!versions.length && !before) return failed(404);
    if (!versions.length) return json({ revisions: [], next: null });
    const entries = versions.slice(0, pageSize);
    const [receipts, current] = await Promise.all([
      privilegedSupabase().from("workspace_quotation_acceptances").select("revision,accepted_at")
        .eq("workspace_id", id).eq("quotation_id", quotationId).in("revision", entries.map(({ revision }) => revision)),
      before ? access.supabase.from("workspace_quotation_versions").select("revision").eq("workspace_id", id)
        .eq("id", quotationId).order("revision", { ascending: false }).limit(1).maybeSingle() : null,
    ]);
    if (receipts.error || current?.error) return failed(503);
    const latest = current?.data?.revision ?? entries[0].revision;
    const accepted = new Map(receipts.data.map((item) => [item.revision, item.accepted_at]));
    const revisions: QuotationRevisionEntry[] = entries.map(({ revision, issued_at, total_cents, currency, valid_until, time_zone }) => {
      const acceptedAt = accepted.get(revision) ?? null;
      return { revision, issuedAt: issued_at, acceptedAt, totalCents: total_cents, currency,
        status: issuedQuotationStatus({ acceptedAt, latest: revision === latest, validUntil: valid_until, timeZone: time_zone }) };
    });
    return json({ revisions, next: versions.length > pageSize ? revisions.at(-1)?.revision : null });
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
    const input = await readJsonObject(request, 32768);
    if (!input || !validQuotationRevision(input.revision) || typeof input.requestId !== "string"
      || !workspaceIdFormat.test(input.requestId)) return failed(400);
    const { revision, requestId, ...fields } = input;
    const change = quotationRevisionChange(fields);
    if (!change) return json({ error: "Check the validity date, terms and revised line item amounts." }, 422);
    const { data, error } = await privilegedSupabase().rpc("revise_workspace_quotation", {
      p_workspace_id: id, p_actor_id: access.user.id, p_quotation_id: quotationId,
      p_revision: revision, p_request_id: requestId, p_changes: change,
    });
    if (error) return failed(503);
    switch (data?.status) {
      case "issued":
      case "duplicate": {
        const issued = await issuedWorkspaceQuotation(access.supabase, id, quotationId, data.revision);
        return issued ? json({ quotation: issued.quotation }, data.status === "issued" ? 201 : 200) : failed(503);
      }
      case "conflict": return json({ error: "The quotation changed. Reopen the latest revision to continue." }, 409);
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "invalid": return json({ error: "Use a valid date in your quotation time zone and check the prices." }, 422);
      case "unchanged": return json({ error: "Change the terms, validity date or pricing before issuing a revision." }, 422);
      case "limit": return json({ error: "This quotation reached its daily revision limit. Try again later." }, 429);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
