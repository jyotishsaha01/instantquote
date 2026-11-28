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

export function asProfile(row: WorkspaceRow): BusinessProfile {
  return {
    id: row.id, name: row.name, contactEmail: row.contact_email, locale: row.locale,
    timeZone: row.time_zone, currency: row.currency, color: row.brand_color,
    logoUrl: row.logo_path ? `/api/workspaces/${row.id}/logo?v=${encodeURIComponent(row.logo_path.split("/")[1])}` : "",
  };
}

export function databaseValues(values: BusinessValues) {
  return {
    name: values.name, contact_email: values.contactEmail, locale: values.locale,
    time_zone: values.timeZone, currency: values.currency, brand_color: values.color,
  };
}

type Supabase = Awaited<ReturnType<typeof serverSupabase>>;

export async function currentAccount() {
  const supabase = await serverSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email_confirmed_at) return null;
  return { supabase, user: data.user };
}

export async function workspaceById(supabase: Supabase, id: string): Promise<WorkspaceRow | null> {
  if (!workspaceIdFormat.test(id)) return null;
  const { data, error } = await supabase.from("workspaces").select(columns).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as WorkspaceRow | null;
}

export async function initialProfile(supabase: Supabase) {
  const { data, error } = await supabase.from("workspaces").select(columns)
    .order("created_at").order("id").limit(1).maybeSingle();
  if (error) throw error;
  return data ? asProfile(data as WorkspaceRow) : null;
}

export async function workspaceAccess(id: string, ownerOnly = false) {
  const account = await currentAccount();
  if (!account) return { status: 401 } as const;
  const row = await workspaceById(account.supabase, id);
  if (!row) return { status: 404 } as const;
  if (ownerOnly) {
    const { data, error } = await account.supabase.from("workspace_memberships")
      .select("role").eq("workspace_id", id).eq("user_id", account.user.id).maybeSingle();
    if (error) throw error;
    if (data?.role !== "owner") return { status: 404 } as const;
  }
  return { status: 200, ...account, row } as const;
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function failed(status: number) {
  const messages: Record<number, string> = {
    400: "Check your business details and try again.",
    401: "Sign in to continue.",
    403: "Request origin is invalid.",
    404: "Workspace or logo unavailable.",
    409: "The logo changed in another request. Refresh and try again.",
    413: "Choose an image up to 250 KB.",
    422: "Choose a valid PNG, JPG or WebP image up to 250 KB.",
    503: "The local service is unavailable. Try again.",
  };
  return json({ error: messages[status] ?? "Unable to complete the request." }, status);
}
