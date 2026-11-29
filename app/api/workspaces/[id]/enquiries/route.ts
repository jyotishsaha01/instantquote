import { workspaceEnquiries } from "../../../../../src/server/quote-enquiries";
import { enquiryText, isEnquiryStatus } from "../../../../../src/domain/quote-enquiry";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await workspaceAccess((await params).id, "manageEnquiries");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const before = query.get("before");
    const search = (query.get("q") ?? "").trim();
    const status = query.get("status");
    if (before && !workspaceIdFormat.test(before)) return failed(404);
    if (!enquiryText(search, 160) || (status !== null && !isEnquiryStatus(status))) {
      return json({ error: "Check the enquiry search or status filter." }, 400);
    }
    const page = await workspaceEnquiries(access.supabase, access.row.id, search, status, before ?? undefined);
    return page ? json(page) : failed(404);
  } catch {
    return failed(503);
  }
}
