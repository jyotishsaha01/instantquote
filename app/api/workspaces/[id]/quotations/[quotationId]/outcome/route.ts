import { quotationOutcomeInput, type QuotationOutcomeState } from "../../../../../../../src/domain/quotation-outcome";
import { readJsonObject } from "../../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; quotationId: string }> };

async function outcomeAccess({ params }: Context) {
  const { id, quotationId } = await params;
  const access = await workspaceAccess(id, "manageQuotations");
  if (access.status !== 200) return { status: access.status };
  if (!workspaceIdFormat.test(quotationId)) return { status: 404 };
  return { status: 200, access, quotationId } as const;
}

async function outcome(workspaceId: string, quotationId: string, actorId: string): Promise<QuotationOutcomeState> {
  const { data, error } = await privilegedSupabase().from("workspace_quotation_outcome_events")
    .select("event_version,revision,previous_status,status,recorded_at,recorded_by")
    .eq("workspace_id", workspaceId).eq("quotation_id", quotationId).order("event_version", { ascending: false }).limit(20);
  if (error) throw error;
  return {
    status: data[0]?.status ?? "open",
    version: data[0]?.event_version ?? 0,
    history: data.map((entry) => ({
      version: entry.event_version, revision: entry.revision, previousStatus: entry.previous_status,
      status: entry.status, recordedAt: entry.recorded_at, recordedByYou: entry.recorded_by === actorId,
    })),
  };
}

export async function GET(_request: Request, context: Context) {
  try {
    const { access, status, quotationId } = await outcomeAccess(context);
    if (!access) return failed(status);
    const { data, error } = await access.supabase.from("workspace_quotation_versions").select("id")
      .eq("workspace_id", access.row.id).eq("id", quotationId).limit(1).maybeSingle();
    if (error) return failed(503);
    if (!data) return failed(404);
    return json(await outcome(access.row.id, quotationId, access.user.id));
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { access, status, quotationId } = await outcomeAccess(context);
    if (!access) return failed(status);
    const input = quotationOutcomeInput(await readJsonObject(request, 256));
    if (!input) return json({ error: "Choose a valid quotation outcome." }, 400);
    const { data, error } = await privilegedSupabase().rpc("record_quotation_outcome", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_quotation_id: quotationId,
      p_revision: input.revision, p_version: input.version, p_status: input.status,
    });
    if (error) return failed(503);
    if (data === "conflict") return json({ error: "This quotation or outcome changed. Reopen the quotation and try again." }, 409);
    if (data === "forbidden") return failed(403);
    if (data === "not-found") return failed(404);
    if (data !== "saved") return failed(503);
    return json(await outcome(access.row.id, quotationId, access.user.id));
  } catch {
    return failed(503);
  }
}
