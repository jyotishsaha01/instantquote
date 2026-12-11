import { quotationStatuses } from "../../../../../src/domain/formal-quotation";
import { requestedQuotationRevision } from "../../../../../src/domain/quotation-revision";
import { enquiryText } from "../../../../../src/domain/quote-enquiry";
import { hasWorkspacePermission } from "../../../../../src/domain/workspace-team";
import { quotationUsage } from "../../../../../src/server/formal-quotations";
import { manualQuotations, quotationFromSource } from "../../../../../src/server/manual-quotations";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { asProfile, failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "prepareQuotations");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const page = query.get("page") ?? "1";
    const search = (query.get("q") ?? "").trim();
    const status = query.get("status");
    if (!/^[1-9][0-9]{0,3}$/.test(page) || !enquiryText(search, 160)
      || (status !== null && !quotationStatuses.some((value) => value === status))) return failed(400);
    const canIssue = hasWorkspacePermission(access.role, "manageQuotations");
    const [result, usage] = await Promise.all([
      manualQuotations(id, access.user.id, Number(page), search, status), canIssue ? quotationUsage(access.supabase, id) : null,
    ]);
    return json({ ...result, usage });
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const body = await readJsonObject(request, 512);
    if (!body) return failed(400);
    const { enquiry, quotation, revision } = body;
    const version = typeof revision === "number" ? requestedQuotationRevision(String(revision)) : null;
    const source = typeof enquiry === "string" && workspaceIdFormat.test(enquiry) && Object.keys(body).length === 1
      ? { enquiry } : typeof quotation === "string" && workspaceIdFormat.test(quotation) && version && Object.keys(body).length === 2
        ? { quotation, revision: version } : null;
    if (!source) return failed(400);
    const access = await workspaceAccess((await params).id, "enquiry" in source ? "prepareQuotations" : "manageQuotations");
    if (access.status !== 200) return failed(access.status);
    const result = await quotationFromSource(access.supabase, asProfile(access.row), access.user.id, source);
    if (result.status === "opened" || result.status === "issued") return json({ id: result.id });
    if (result.status === "forbidden") return failed(403);
    if (result.status === "not-found") return failed(404);
    if (result.status === "conflict") return json({ error: "The quotation changed. Open the latest version and try again." }, 409);
    return failed(503);
  } catch {
    return failed(503);
  }
}
