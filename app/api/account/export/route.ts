import { personalName } from "../../../../src/server/auth";
import { privateDownload } from "../../../../src/server/workspace-exports";
import { currentAccount, failed, initialWorkspace } from "../../../../src/server/workspaces";

export async function GET() {
  try {
    const account = await currentAccount();
    if (!account) return failed(401);
    const { user } = account;
    const workspace = await initialWorkspace(account);
    const profile = {
      name: personalName(user.user_metadata?.display_name) ?? "",
      email: user.email,
      createdAt: user.created_at,
      emailVerifiedAt: user.email_confirmed_at,
      workspaces: workspace?.choices.map(({ id, name, role }) => ({ id, name, role })) ?? [],
    };
    return privateDownload(JSON.stringify(profile, null, 2), "instantquote-account.json", "application/json; charset=utf-8");
  } catch {
    return failed(503);
  }
}
