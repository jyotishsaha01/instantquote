import "server-only";

import { NextResponse } from "next/server";
import type { BusinessProfile, BusinessValues } from "../domain/business-profile";
import { serverSupabase } from "./supabase";

export const logoBucket = "workspace-logos";
export const maxLogoBytes = 256_000;
export const workspaceIdFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const columns = "id,name,contact_email,locale,time_zone,currency,brand_color,logo_path";

type WorkspaceRow = {
  id: string; name: string; contact_email: string; locale: string; time_zone: string;
  currency: BusinessProfile["currency"]; brand_color: string; logo_path: string | null;
};
type WorkspaceWithMembership = WorkspaceRow & { workspace_memberships: { role: string }[] };

export function asProfile(row: WorkspaceRow): BusinessProfile {
  return {
    id: row.id, name: row.name, contactEmail: row.contact_email, locale: row.locale,
    timeZone: row.time_zone, currency: row.currency, color: row.brand_color,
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
  if (role !== "owner" && role !== "admin" && role !== "member") return null;
  return { row, canEditProfile: role === "owner" || role === "admin" };
}

export async function workspaceById(supabase: Supabase, id: string): Promise<WorkspaceRow | null> {
  if (!workspaceIdFormat.test(id)) return null;
  const { data, error } = await supabase.from("workspaces").select(columns).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as WorkspaceRow | null;
}

export async function initialWorkspace(account: Account) {
  const { data, error } = await workspacesForAccount(account)
    .order("created_at").order("id").limit(1).maybeSingle<WorkspaceWithMembership>();
  if (error) throw error;
  const access = membershipAccess(data);
  return access ? { profile: asProfile(access.row), canEditProfile: access.canEditProfile } : null;
}

export async function workspaceAccess(id: string, permission: "read" | "editProfile") {
  const account = await currentAccount();
  if (!account) return { status: 401 } as const;
  if (!workspaceIdFormat.test(id)) return { status: 404 } as const;
  const { data, error } = await workspacesForAccount(account).eq("id", id).maybeSingle<WorkspaceWithMembership>();
  if (error) throw error;
  const access = membershipAccess(data);
  if (!access) return { status: 404 } as const;
  if (permission === "editProfile" && !access.canEditProfile) return { status: 403 } as const;
  return { status: 200, ...account, row: access.row } as const;
}

export function updateWorkspaceProfile(supabase: Supabase, id: string, values: BusinessValues) {
  return supabase.from("workspaces").update({
    name: values.name, contact_email: values.contactEmail, locale: values.locale,
    time_zone: values.timeZone, currency: values.currency, brand_color: values.color,
  }).eq("id", id).select(columns).maybeSingle<WorkspaceRow>();
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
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
