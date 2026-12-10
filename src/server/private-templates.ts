import "server-only";

import type { PrivateTemplateAllowance } from "../domain/private-template";
import { draftConfiguration } from "../domain/quote-draft";
import type { DraftConfiguration } from "../domain/quote-draft";
import { privilegedSupabase } from "./supabase";
import type { workspaceAccess } from "./workspaces";

type Access = Extract<Awaited<ReturnType<typeof workspaceAccess>>, { status: 200 }>;
type TemplateRow = {
  id: string; name: string; description: string; category: string; revision: number; archived_at: string | null;
  updated_at: string; pricing_origin: string; configuration: DraftConfiguration;
};

export async function readPrivateTemplate(access: Access, id: string) {
  const { data, error } = await access.supabase.from("workspace_quote_templates")
    .select("id,name,description,category,revision,archived_at,updated_at,pricing_origin,configuration")
    .eq("workspace_id", access.row.id).eq("id", id).maybeSingle<TemplateRow>();
  if (error) throw error;
  if (data && !draftConfiguration(data.configuration)) throw new Error("Unsupported private template configuration.");
  return data;
}

export async function privateTemplates(access: Access) {
  const workspace = access.row.id;
  const [records, favourites, capacity] = await Promise.all([
    access.supabase.from("workspace_quote_templates").select("id,name,description,category,revision,archived_at,updated_at,industry:configuration->>industry")
      .eq("workspace_id", workspace).order("updated_at", { ascending: false }).order("id"),
    access.supabase.from("workspace_quote_template_favourites").select("template_id")
      .eq("workspace_id", workspace).eq("user_id", access.user.id),
    privilegedSupabase().rpc("quote_template_allowance", { p_workspace_id: workspace, p_actor_id: access.user.id }),
  ]);
  if (records.error || favourites.error || capacity.error) throw records.error ?? favourites.error ?? capacity.error;
  if (!capacity.data) return null;
  const favouriteIds = new Set(favourites.data.map(({ template_id }) => template_id));
  return { allowance: capacity.data as PrivateTemplateAllowance, templates: records.data.map((record) => ({
    id: record.id, name: record.name, description: record.description, category: record.category, revision: record.revision,
    archived: Boolean(record.archived_at), favourite: favouriteIds.has(record.id), updatedAt: record.updated_at, industry: record.industry,
  })) };
}

export async function privateTemplateSource(access: Access, id: string) {
  const [form, draft] = await Promise.all([
    access.supabase.from("workspace_quote_forms").select("pricing_origin")
      .eq("workspace_id", access.row.id).eq("id", id).maybeSingle(),
    access.supabase.from("workspace_quote_drafts").select("configuration,revision")
      .eq("workspace_id", access.row.id).eq("form_id", id).maybeSingle(),
  ]);
  if (form.error || draft.error) throw form.error ?? draft.error;
  if (!form.data || !draft.data) return null;
  if (!draftConfiguration(draft.data.configuration)) throw new Error("Unsupported form draft.");
  return { pricing_origin: form.data.pricing_origin as string, ...draft.data, configuration: draft.data.configuration, archived_at: null };
}
