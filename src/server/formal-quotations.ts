import "server-only";

import type { FormalQuotation, QuotationSnapshot, QuotationUsage } from "../domain/formal-quotation";
import { privilegedSupabase, type serverSupabase } from "./supabase";
import { logoBucket, maxLogoBytes, workspaceIdFormat } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export async function issuedEnquiryQuotation(client: Client, workspaceId: string, enquiryId: string) {
  const { data, error } = await client.from("workspace_quotation_versions")
    .select("id,revision,issued_at,valid_until,terms,total_cents,currency,snapshot")
    .eq("workspace_id", workspaceId).eq("enquiry_id", enquiryId).eq("revision", 1).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { logoPath, ...snapshot } = data.snapshot as QuotationSnapshot & { logoPath: string | null };
  const quotation: FormalQuotation = {
    ...snapshot, id: data.id, revision: data.revision, issuedAt: data.issued_at, validUntil: data.valid_until,
    terms: data.terms, totalCents: data.total_cents, currency: data.currency, hasLogo: Boolean(logoPath),
  };
  return { quotation, logoPath };
}

export async function quotationUsage(client: Client, workspaceId: string): Promise<QuotationUsage> {
  const { data, error } = await client.rpc("workspace_quotation_usage", { p_workspace_id: workspaceId }).single();
  if (error || !data) throw error ?? new Error("Quotation usage is unavailable.");
  const row = data as { used: number; allowance: number; resets_at: string };
  return { used: row.used, allowance: row.allowance, resetsAt: row.resets_at };
}

export async function downloadQuotationLogo(workspaceId: string, path: string) {
  const [owner, filename, ...extra] = path.split("/");
  if (owner !== workspaceId || extra.length || !filename?.endsWith(".webp")
    || !workspaceIdFormat.test(filename.slice(0, -5))) return null;
  const { data } = await privilegedSupabase().storage.from(logoBucket).download(path);
  return data && data.size <= maxLogoBytes ? data : null;
}
