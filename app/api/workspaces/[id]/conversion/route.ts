import { reportPeriod } from "../../../../../src/domain/conversion-report";
import { privilegedSupabase } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "viewAnalytics");
    if (access.status !== 200) return failed(access.status);
    const query = new URL(request.url).searchParams;
    const days = reportPeriod(query.get("days"));
    const form = query.get("form");
    if (!days || (form !== null && !workspaceIdFormat.test(form))) return failed(400);
    const { data, error } = await privilegedSupabase().rpc("workspace_business_performance", {
      p_workspace_id: id, p_actor_id: access.user.id, p_days: days, p_form_id: form,
    });
    if (error) return failed(503);
    if (data?.code === "generator-not-found") return failed(404);
    return data ? json(data) : failed(403);
  } catch {
    return failed(503);
  }
}
