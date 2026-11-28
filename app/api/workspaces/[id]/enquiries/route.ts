import { workspaceEnquiries } from "../../../../../src/server/quote-enquiries";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await workspaceAccess((await params).id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    const before = new URL(request.url).searchParams.get("before");
    if (before && !workspaceIdFormat.test(before)) return failed(404);
    const page = await workspaceEnquiries(access.supabase, access.row.id, before ?? undefined);
    return page ? json(page) : failed(404);
  } catch {
    return failed(503);
  }
}
