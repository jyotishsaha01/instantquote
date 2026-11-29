import "server-only";

import type { ManualQuotationRecord, ManualQuotationSummary } from "../domain/manual-quotation";
import type { serverSupabase } from "./supabase";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export async function readManualQuotationDraft(client: Client, workspaceId: string, quotationId: string) {
  const { data, error } = await client.from("workspace_manual_quotation_drafts").select("draft,version")
    .eq("workspace_id", workspaceId).eq("id", quotationId).is("issued_at", null).maybeSingle<ManualQuotationRecord>();
  if (error) throw error;
  return data;
}

export const manualQuotationPageSize = 20;

export async function manualQuotations(client: Client, workspaceId: string, page: number, includeIssued: boolean) {
  const offset = (page - 1) * manualQuotationPageSize;
  const query = client.from("workspace_manual_quotation_drafts")
    .select("id,title:draft->>title,updated_at,issued_at")
    .eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).order("id")
    .range(offset, offset + manualQuotationPageSize);
  const { data, error } = await (includeIssued ? query : query.is("issued_at", null));
  if (error) throw error;
  const quotations: ManualQuotationSummary[] = data.slice(0, manualQuotationPageSize)
    .map(({ id, title, updated_at, issued_at }) => ({ id, title, updatedAt: updated_at, issuedAt: issued_at }));
  return { quotations, hasMore: data.length > manualQuotationPageSize };
}
