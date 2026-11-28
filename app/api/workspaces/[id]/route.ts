import { businessValues } from "../../../../src/domain/business-profile";
import { sameOrigin } from "../../../../src/server/supabase";
import { asProfile, failed, json, updateWorkspaceProfile, workspaceAccess } from "../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "read");
    return access.status === 200 ? json(asProfile(access.row)) : failed(access.status);
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    const values = businessValues(await request.json().catch(() => null));
    if (!values) return failed(400);
    const { data: row, error } = await updateWorkspaceProfile(access.supabase, access.row.id, values);
    if (error) return failed(error.code === "23514" ? 400 : 503);
    return row ? json(asProfile(row)) : failed(404);
  } catch {
    return failed(503);
  }
}
