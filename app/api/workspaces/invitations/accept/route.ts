import { invitationTokenFormat } from "../../../../../src/domain/workspace-team";
import { sameOrigin } from "../../../../../src/server/supabase";
import { teamBody } from "../../../../../src/server/workspace-team";
import { currentAccount, failed, json, selectWorkspace } from "../../../../../src/server/workspaces";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const account = await currentAccount();
    if (!account) return failed(401);
    const token = (await teamBody(request))?.token;
    if (typeof token !== "string" || !invitationTokenFormat.test(token)) {
      return json({ error: "Open the original invitation link and try again." }, 400);
    }
    const { data, error } = await account.supabase.rpc("accept_workspace_invitation", { p_token: token });
    if (error) return failed(503);
    if (typeof data !== "string") {
      return json({ error: "This invitation is unavailable. Check that you’re using the invited email or ask an owner for a new link." }, 404);
    }
    return await selectWorkspace(account, data);
  } catch {
    return failed(503);
  }
}
