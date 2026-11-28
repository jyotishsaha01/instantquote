import { enquiryFollowUpInput, type EnquiryStatusEvent } from "../../../../../../../src/domain/quote-enquiry";
import { readJsonObject } from "../../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; enquiryId: string }> };

async function followUpAccess({ params }: Context) {
  const { id, enquiryId } = await params;
  const access = await workspaceAccess(id, "manageEnquiries");
  if (access.status !== 200) return { status: access.status };
  if (!workspaceIdFormat.test(enquiryId)) return { status: 404 };
  return { status: 200, access, enquiryId } as const;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { access, enquiryId, status } = await followUpAccess(context);
    if (!access) return failed(status);
    const { data: row, error } = await access.supabase.from("workspace_quote_enquiries")
      .select("follow_up_status,follow_up_notes,follow_up_version")
      .eq("workspace_id", access.row.id).eq("id", enquiryId).maybeSingle();
    if (error) return failed(503);
    if (!row) return failed(404);

    const { data: events, error: historyError } = await privilegedSupabase().from("workspace_enquiry_status_events")
      .select("version,previous_status,status,changed_at,changed_by")
      .eq("workspace_id", access.row.id).eq("enquiry_id", enquiryId)
      .lte("version", row.follow_up_version).order("version", { ascending: false }).limit(20);
    if (historyError) return failed(503);
    const history: EnquiryStatusEvent[] = events.map((event) => ({
      version: event.version, previousStatus: event.previous_status, status: event.status,
      changedAt: event.changed_at, changedByYou: event.changed_by === access.user.id,
    }));
    return json({ followUp: { status: row.follow_up_status, notes: row.follow_up_notes, version: row.follow_up_version }, history });
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { access, enquiryId, status } = await followUpAccess(context);
    if (!access) return failed(status);
    const input = enquiryFollowUpInput(await readJsonObject(request, 16 * 1024));
    if (!input) return json({ error: "Choose a valid enquiry status and enter up to 2,000 characters of notes." }, 400);
    const { data, error } = await privilegedSupabase().rpc("save_enquiry_follow_up", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_enquiry_id: enquiryId,
      p_version: input.version, p_status: input.status, p_notes: input.notes,
    });
    if (error) return failed(503);
    if (data?.outcome === "conflict") return json({ error: "This enquiry changed. Reload the saved follow-up before trying again." }, 409);
    if (data?.outcome === "forbidden") return failed(403);
    if (data?.outcome === "not-found") return failed(404);
    if (data?.outcome !== "saved") return failed(503);
    return json({ followUp: { status: data.status, notes: data.notes, version: data.version } });
  } catch {
    return failed(503);
  }
}
