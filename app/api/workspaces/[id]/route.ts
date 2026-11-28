import { businessValues } from "../../../../src/domain/business-profile";
import { sameOrigin } from "../../../../src/server/supabase";
import { asProfile, databaseValues, failed, json, workspaceAccess, workspaceById } from "../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id);
    return access.status === 200 ? json(asProfile(access.row)) : failed(access.status);
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, true);
    if (access.status !== 200) return failed(access.status);
    const values = businessValues(await request.json().catch(() => null));
    if (!values) return failed(400);
    const { error } = await access.supabase.from("workspaces").update(databaseValues(values)).eq("id", id);
    if (error) return failed(error.code === "23514" ? 400 : 503);
    const row = await workspaceById(access.supabase, id);
    return row ? json(asProfile(row)) : failed(404);
  } catch {
    return failed(503);
  }
}
