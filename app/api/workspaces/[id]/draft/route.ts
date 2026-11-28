import { draftUpdate } from "../../../../../src/domain/quote-draft";
import { readQuoteDraft, saveQuoteDraft } from "../../../../../src/server/quote-drafts";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const access = await workspaceAccess((await params).id, "read");
    if (access.status !== 200) return failed(access.status);
    return json(await readQuoteDraft(access.supabase, access.row.id));
  } catch {
    return failed(503);
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "editProfile");
    if (access.status !== 200) return failed(access.status);
    const draft = draftUpdate(await readJsonObject(request, 64 * 1024));
    if (!draft) return json({ error: "Some draft settings are invalid. Check the form fields and prices." }, 400);
    const { data, error } = await saveQuoteDraft(access.row.id, access.user.id, draft);
    if (error) return failed(503);
    if (data === "forbidden") return failed(403);
    if (data === "conflict") return json({ error: "This draft changed in another tab or session." }, 409);
    if (data !== "saved") return failed(503);
    return json({ configuration: draft.configuration, revision: draft.revision + 1 });
  } catch {
    return failed(503);
  }
}
