import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const body = await readJsonObject(request, 1024);
    const action = body?.action;
    const targetId = body?.targetId;
    if (action !== "leave" && (action !== "transfer" || typeof targetId !== "string" || !workspaceIdFormat.test(targetId))) {
      return failed(400);
    }
    const access = await workspaceAccess((await params).id, action === "transfer" ? "manageTeam" : "read");
    if (access.status !== 200) return failed(access.status);
    const { data, error } = await access.supabase.rpc("change_workspace_membership", {
      p_workspace_id: access.row.id, p_action: action, p_target_id: action === "transfer" ? targetId : null,
    });
    if (error) return failed(503);
    switch (data) {
      case "ok": return json({ updated: true });
      case "last-owner": return json({ error: "Transfer ownership before leaving this workspace." }, 409);
      case "not-found": return json({ error: "This workspace or member is no longer available." }, 404);
      case "forbidden": return failed(403);
      case "invalid": return failed(400);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
