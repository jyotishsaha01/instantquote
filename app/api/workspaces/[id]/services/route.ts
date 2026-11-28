import { serviceCatalogueFilters } from "../../../../../src/domain/service-catalogue";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageServices");
    if (access.status !== 200) return failed(access.status);
    const filters = serviceCatalogueFilters(new URL(request.url).searchParams);
    if (!filters) return failed(400);

    const size = 20;
    const offset = (filters.page - 1) * size;
    const query = access.supabase.from("workspace_catalogue_services").select("id,name,currency,unit_cents,version,archived_at")
      .eq("workspace_id", id).order("name").order("id").range(offset, offset + size);
    if (filters.status === "active") query.is("archived_at", null);
    else query.not("archived_at", "is", null);
    if (filters.currency) query.eq("currency", filters.currency);
    if (filters.query) query.ilike("name", "%" + filters.query.replaceAll(/[\\%_]/g, "\\$&") + "%");

    const { data, error } = await query;
    if (error) return failed(503);
    return json({ services: data.slice(0, size).map(({ id: serviceId, name, currency, unit_cents, version, archived_at }) => ({
      id: serviceId, name, currency, unitCents: unit_cents, version, archived: Boolean(archived_at),
    })), hasMore: data.length > size });
  } catch {
    return failed(503);
  }
}
