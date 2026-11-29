import { exportWorkspaceCsv } from "../../../../../src/server/workspace-exports";
import { failed, workspaceAccess } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const kind = new URL(request.url).searchParams.get("kind");
  if (kind !== "enquiries" && kind !== "quotations") return failed(400);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "exportWorkspaceData");
    return access.status === 200 ? await exportWorkspaceCsv(access.supabase, access.row.id, kind) : failed(access.status);
  } catch {
    return failed(503);
  }
}
