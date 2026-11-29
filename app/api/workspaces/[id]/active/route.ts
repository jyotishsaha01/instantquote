import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, selectWorkspace, workspaceAccess } from "../../../../../src/server/workspaces";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "read");
    return access.status === 200 ? await selectWorkspace(access, access.row.id) : failed(access.status);
  } catch {
    return failed(503);
  }
}
