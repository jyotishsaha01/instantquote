import "server-only";

import { NextResponse } from "next/server";
import type { BusinessDetails, BusinessProfile, BusinessValues } from "../domain/business-profile";
import { workspaceRoles, type WorkspaceRole } from "../domain/workspace-team";
import { serverSupabase } from "./supabase";

export const logoBucket = "workspace-logos";
export const maxLogoBytes = 256_000;
export const workspaceIdFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const columns = "id,name,contact_email,locale,time_zone,currency,brand_color,logo_path,industry,country_code,website_url";

type WorkspaceRow = {
  id: string; name: string; contact_email: string; locale: string; time_zone: string;
  currency: BusinessProfile["currency"]; brand_color: string; logo_path: string | null;
  industry: string; country_code: string; website_url: string;
};
type WorkspaceWithMembership = WorkspaceRow & { workspace_memberships: { role: WorkspaceRole }[] };

export function asProfile(row: WorkspaceRow): BusinessProfile {
  return {
    id: row.id, name: row.name, contactEmail: row.contact_email, locale: row.locale,
    timeZone: row.time_zone, currency: row.currency, color: row.brand_color,
    industry: row.industry, countryCode: row.country_code, website: row.website_url,
    logoUrl: row.logo_path ? `/api/workspaces/${row.id}/logo?v=${encodeURIComponent(row.logo_path.split("/")[1])}` : "",
  };
}

type Supabase = Awaited<ReturnType<typeof serverSupabase>>;

export async function currentAccount() {
  const supabase = await serverSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email_confirmed_at) return null;
  return { supabase, user: data.user };
}

type Account = NonNullable<Awaited<ReturnType<typeof currentAccount>>>;

function workspacesForAccount({ supabase, user }: Account) {
  return supabase.from("workspaces").select(`${columns},workspace_memberships!inner(role)`)
    .eq("workspace_memberships.user_id", user.id);
}

function membershipAccess(row: WorkspaceWithMembership | null) {
  if (!row) return null;
  const role = row.workspace_memberships[0]?.role;
  if (!workspaceRoles.includes(role)) return null;
  return { row, role, canEditProfile: role === "owner" || role === "admin", canManageTeam: role === "owner" };
}

export async function workspaceById(supabase: Supabase, id: string): Promise<WorkspaceRow | null> {
  if (!workspaceIdFormat.test(id)) return null;
  const { data, error } = await supabase.from("workspaces").select(columns).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as WorkspaceRow | null;
}

export async function initialWorkspace(account: Account) {
  const [{ data, error }, preferred] = await Promise.all([
    workspacesForAccount(account).order("created_at").order("id"),
    account.supabase.from("workspace_preferences").select("workspace_id").eq("user_id", account.user.id).maybeSingle(),
  ]);
  if (error || preferred.error) throw error ?? preferred.error;
  const rows = data as WorkspaceWithMembership[];
  const access = membershipAccess(rows.find(({ id }) => id === preferred.data?.workspace_id) ?? rows[0] ?? null);
  return access ? {
    profile: asProfile(access.row), role: access.role, canEditProfile: access.canEditProfile, canManageTeam: access.canManageTeam,
    choices: rows.map(({ id, name, workspace_memberships }) => ({ id, name, role: workspace_memberships[0].role })),
  } : null;
}

export async function workspaceAccess(id: string, permission: "read" | "editProfile" | "manageTeam") {
  const account = await currentAccount();
  if (!account) return { status: 401 } as const;
  if (!workspaceIdFormat.test(id)) return { status: 404 } as const;
  const { data, error } = await workspacesForAccount(account).eq("id", id).maybeSingle<WorkspaceWithMembership>();
  if (error) throw error;
  const access = membershipAccess(data);
  if (!access) return { status: 404 } as const;
  const allowed = permission === "read"
    || (permission === "editProfile" && access.canEditProfile)
    || (permission === "manageTeam" && access.canManageTeam);
  if (!allowed) return { status: 403 } as const;
  return { status: 200, ...account, row: access.row } as const;
}

export function updateWorkspaceProfile(supabase: Supabase, id: string, values: BusinessValues & Partial<BusinessDetails>) {
  return supabase.from("workspaces").update({
    name: values.name, contact_email: values.contactEmail, locale: values.locale,
    time_zone: values.timeZone, currency: values.currency, brand_color: values.color,
    industry: values.industry, country_code: values.countryCode, website_url: values.website,
  }).eq("id", id).select(columns).maybeSingle<WorkspaceRow>();
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function selectWorkspace(account: Account, id: string) {
  const { error } = await account.supabase.from("workspace_preferences")
    .upsert({ workspace_id: id }, { onConflict: "user_id", defaultToNull: false });
  if (error) return failed(["23503", "42501"].includes(error.code) ? 404 : 503);
  return json({ workspaceId: id });
}

export function failed(status: number) {
  const messages: Record<number, string> = {
    400: "Check your business details and try again.",
    401: "Sign in to continue.",
    403: "This request isn’t allowed.",
    404: "Workspace or logo unavailable.",
    409: "Workspace access or the logo changed. Refresh and try again.",
    413: "Choose an image up to 250 KB.",
    422: "Choose a valid PNG, JPG or WebP image up to 250 KB.",
    503: "The local service is unavailable. Try again.",
  };
  return json({ error: messages[status] ?? "Unable to complete the request." }, status);
}
