import { privilegedSupabase } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await workspaceAccess((await params).id, "viewAnalytics");
    if (access.status !== 200) return failed(access.status);
    const { data, error } = await privilegedSupabase().rpc("workspace_pricing_usage", { p_workspace_id: access.row.id });
    return error ? failed(503) : json({ capabilities: data });
  } catch {
    return failed(503);
  }
}
