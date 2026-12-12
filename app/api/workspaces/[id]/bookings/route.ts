import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageQuotations");
    if (access.status !== 200) return failed(access.status);
    const search = new URL(request.url).searchParams;
    const reference = search.get("booking");
    const page = search.get("page") ?? "1";
    if (reference !== null && !workspaceIdFormat.test(reference)) return failed(404);
    if (!/^[1-9]\d{0,5}$/.test(page) || (reference && page !== "1")) return failed(400);
    const { data, error } = await privilegedSupabase().rpc("read_workspace_bookings", {
      p_workspace: id, p_booking: reference, p_offset: (Number(page) - 1) * 20,
    });
    if (error) throw error;
    if (!data) return failed(404);
    if (reference) {
      const { data: messages } = await privilegedSupabase().from("workspace_transactional_email_outbox")
        .select("kind,state,updated_at").eq("workspace_id",id).eq("record_id",reference).like("kind","booking-%").order("updated_at");
      if (messages?.length) return json({ ...data, transactionalEmails:messages });
    }
    return json(data);
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageQuotations");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 256);
    if (!input || Object.keys(input).length !== 3 || typeof input.booking !== "string" || !workspaceIdFormat.test(input.booking)
      || (input.version !== 1 && input.version !== 2 && input.version !== 3)
      || (input.status !== "confirmed" && input.status !== "unavailable" && input.status !== "cancelled")) return failed(400);
    const { data, error } = await privilegedSupabase().rpc("decide_workspace_booking", {
      p_workspace: id, p_actor: access.user.id, p_booking: input.booking, p_version: input.version, p_status: input.status,
    });
    if (error) throw error;
    if (data === "saved") return json({ status: input.status });
    if (data === "conflict") return json({ error: "This request changed. Refresh its status before deciding." }, 409);
    if (data === "date") return json({ error: "The preferred date has passed. Mark it unavailable and contact the customer." }, 422);
    if (data === "not-found") return failed(404);
    if (data === "forbidden") return failed(403);
    return failed(503);
  } catch {
    return failed(503);
  }
}
