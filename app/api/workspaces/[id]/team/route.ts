import { sameOrigin } from "../../../../../src/server/supabase";
import { deliverInvitation, teamBody, teamChange } from "../../../../../src/server/workspace-team";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "manageTeam");
    if (access.status !== 200) return failed(access.status);
    const { data, error } = await access.supabase.rpc("workspace_team", { p_workspace_id: access.row.id });
    if (error) return failed(503);
    return data ? json(data) : failed(403);
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageTeam");
    if (access.status !== 200) return failed(access.status);
    const change = teamChange(await teamBody(request));
    if (!change) return json({ error: "Check the invitation or team details and try again." }, 400);
    let status: string | undefined;
    let email: string | null = change.email;
    if (change.action === "resend") {
      const { data, error } = await access.supabase.rpc("resend_workspace_invitation", {
        p_workspace_id: access.row.id, p_invitation_id: change.target, p_token_hash: change.hash,
      });
      if (error) return failed(503);
      status = data?.status;
      email = data?.email ?? null;
    } else {
      const { data, error } = await access.supabase.rpc("change_workspace_team", {
        p_workspace_id: access.row.id, p_action: change.action, p_target_id: change.target,
        p_role: change.role, p_email: change.email, p_token_hash: change.hash,
      });
      if (error) return failed(503);
      status = data;
    }
    switch (status) {
      case "ok":
        if (change.link) {
          if (!email) return failed(503);
          const delivered = await deliverInvitation(email, access.row.name, change.link);
          return json({ link: change.link, delivered }, 201);
        }
        return json({ updated: true });
      case "last-owner":
        return json({ error: "Keep at least one workspace owner. Make another member an owner first." }, 409);
      case "existing-member":
        return json({ error: "That email already belongs to this workspace. Change their role in the team list." }, 409);
      case "pending-invitation":
        return json({ error: "An invitation is already pending for that email. Use Resend or Cancel in Pending invitations." }, 409);
      case "invite-limit":
        return json({ error: "Try this email again in a minute. A workspace can have up to 50 pending invitations." }, 429);
      case "forbidden":
        return failed(403);
      case "not-found":
        return json({ error: "This team member or invitation is unavailable." }, 404);
      case "invalid":
        return json({ error: "Check the invitation or team details and try again." }, 400);
      default:
        return failed(503);
    }
  } catch {
    return failed(503);
  }
}
