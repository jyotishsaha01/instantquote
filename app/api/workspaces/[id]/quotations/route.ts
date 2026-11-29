import { hasWorkspacePermission } from "../../../../../src/domain/workspace-team";
import { quotationUsage } from "../../../../../src/server/formal-quotations";
import { manualQuotations } from "../../../../../src/server/manual-quotations";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "prepareQuotations");
    if (access.status !== 200) return failed(access.status);
    const page = new URL(request.url).searchParams.get("page") ?? "1";
    if (!/^[1-9][0-9]{0,3}$/.test(page)) return failed(400);
    const canIssue = hasWorkspacePermission(access.role, "manageQuotations");
    const [result, usage] = await Promise.all([
      manualQuotations(access.supabase, id, Number(page), canIssue), canIssue ? quotationUsage(access.supabase, id) : null,
    ]);
    return json({ ...result, usage });
  } catch {
    return failed(503);
  }
}
