import { workspaceEnquiries } from "../../../../../src/server/quote-enquiries";
import { enquiryText, isEnquiryDate, isEnquiryLeadSource, isEnquiryStatus } from "../../../../../src/domain/quote-enquiry";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await workspaceAccess((await params).id, "manageEnquiries");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const before = query.get("before");
    const search = (query.get("q") ?? "").trim();
    const status = query.get("status");
    const source = query.get("source");
    const from = query.get("from");
    const until = query.get("until");
    const order = query.get("order") ?? "newest";
    if (before !== null && !workspaceIdFormat.test(before)) return failed(404);
    if (!enquiryText(search, 160) || (status !== null && !isEnquiryStatus(status))
      || (source !== null && !isEnquiryLeadSource(source)) || (from !== null && !isEnquiryDate(from))
      || (until !== null && !isEnquiryDate(until)) || (from && until && from > until)
      || (order !== "newest" && order !== "oldest")) {
      return json({ error: "Check the enquiry search and filters." }, 400);
    }
    const filters = { search, status, source, from, until, oldestFirst: order === "oldest" };
    const page = await workspaceEnquiries(access.supabase, access.row.id, filters, access.row.time_zone, before ?? undefined);
    return page ? json(page) : failed(404);
  } catch {
    return failed(503);
  }
}
