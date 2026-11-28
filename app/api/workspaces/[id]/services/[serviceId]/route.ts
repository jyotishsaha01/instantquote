import { catalogueServiceChange } from "../../../../../../src/domain/service-catalogue";
import { readJsonObject } from "../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../src/server/workspaces";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string; serviceId: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id, serviceId } = await params;
    const access = await workspaceAccess(id, "manageServices");
    if (access.status !== 200) return failed(access.status);
    if (!workspaceIdFormat.test(serviceId)) return failed(404);
    const change = catalogueServiceChange(await readJsonObject(request, 2048));
    if (!change) return json({ error: "Enter a valid service name, currency and unit price." }, 400);
    const { data, error } = await privilegedSupabase().rpc("save_catalogue_service", {
      p_workspace_id: id, p_actor_id: access.user.id, p_service_id: serviceId, p_version: change.version,
      p_action: change.action, p_name: change.name, p_currency: change.currency, p_unit_cents: change.unitCents,
    });
    if (error) return failed(503);
    switch (data) {
      case "created": return json({ id: serviceId }, 201);
      case "saved":
      case "unchanged": return json({ id: serviceId });
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "invalid": return failed(400);
      case "conflict": return json({ error: "This service changed. Reopen it before saving." }, 409);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
