import { reportPeriod } from "../../../../../src/domain/conversion-report";
import { privilegedSupabase } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "viewAnalytics");
    if (access.status !== 200) return failed(access.status);
    const days = reportPeriod(new URL(request.url).searchParams.get("days"));
    if (!days) return failed(400);
    const { data, error } = await privilegedSupabase().rpc("workspace_conversion_report", {
      p_workspace_id: id, p_actor_id: access.user.id, p_days: days,
    });
    if (error) return failed(503);
    return data ? json(data) : failed(403);
  } catch {
    return failed(503);
  }
}
