import "server-only";

import type { FormalQuotation, QuotationSnapshot, QuotationUsage } from "../domain/formal-quotation";
import { brandImages } from "../domain/branding";
import { privilegedSupabase, type serverSupabase } from "./supabase";
import { coverBucket, logoBucket, workspaceAccess, workspaceIdFormat } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export type QuotationVersionRow = {
  id: string; revision: number; issued_at: string; valid_until: string; terms: string; total_cents: number;
  currency: FormalQuotation["currency"]; snapshot: QuotationSnapshot & { logoPath: string | null; coverPath?: string };
};

export function quotationDocument(row: QuotationVersionRow) {
  const { logoPath, coverPath, ...snapshot } = row.snapshot;
  const quotation: FormalQuotation = {
    ...snapshot, id: row.id, revision: row.revision, issuedAt: row.issued_at, validUntil: row.valid_until,
    terms: row.terms, totalCents: row.total_cents, currency: row.currency, hasLogo: Boolean(logoPath),
    ...(coverPath && { hasCover: true }),
  };
  return { quotation, logoPath, coverPath };
}

async function issuedQuotation(client: Client, workspaceId: string, column: "id" | "enquiry_id", value: string, revision?: number) {
  const query = client.from("workspace_quotation_versions")
    .select("id,revision,issued_at,valid_until,terms,total_cents,currency,snapshot,enquiry_id")
    .eq("workspace_id", workspaceId).eq(column, value);
  if (revision) query.eq("revision", revision);
  const { data, error } = await query.order("revision", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ? { ...quotationDocument(data), enquiryId: data.enquiry_id as string | null } : null;
}

export function issuedEnquiryQuotation(client: Client, workspaceId: string, enquiryId: string) {
  return issuedQuotation(client, workspaceId, "enquiry_id", enquiryId);
}

export function issuedWorkspaceQuotation(client: Client, workspaceId: string, quotationId: string, revision?: number) {
  return issuedQuotation(client, workspaceId, "id", quotationId, revision);
}

export async function managedIssuedQuotation(id: string, reference: string, source: "quotation" | "enquiry", revision?: number) {
  const access = await workspaceAccess(id, "manageQuotations");
  if (access.status !== 200) return { status: access.status } as const;
  if (!workspaceIdFormat.test(reference)) return { status: 404 } as const;
  const issued = await issuedQuotation(access.supabase, id, source === "enquiry" ? "enquiry_id" : "id", reference, revision);
  return issued ? { status: 200, access, issued } as const : { status: 404 } as const;
}

export async function quotationUsage(client: Client, workspaceId: string): Promise<QuotationUsage> {
  const { data, error } = await client.rpc("workspace_quotation_usage", { p_workspace_id: workspaceId }).single();
  if (error || !data) throw error ?? new Error("Quotation usage is unavailable.");
  const row = data as { used: number; allowance: number; resets_at: string };
  return { used: row.used, allowance: row.allowance, resetsAt: row.resets_at };
}

export async function downloadQuotationImage(workspaceId: string, path: string, asset: "logo" | "cover") {
  const [owner, filename, ...extra] = path.split("/");
  if (owner !== workspaceId || extra.length || !filename?.endsWith(".webp")
    || !workspaceIdFormat.test(filename.slice(0, -5))) return null;
  const { data } = await privilegedSupabase().storage.from(asset === "logo" ? logoBucket : coverBucket).download(path);
  return data && data.size <= brandImages[asset].inputBytes ? data : null;
}

export async function quotationImageResponse(workspaceId: string, issued: ReturnType<typeof quotationDocument> | null, asset: "logo" | "cover") {
  const path = asset === "logo" ? issued?.logoPath : issued?.coverPath;
  const data = path ? await downloadQuotationImage(workspaceId, path, asset) : null;
  return data ? new Response(data, { headers: {
    "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } }) : null;
}
