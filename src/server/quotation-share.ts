import "server-only";

import { createHash } from "node:crypto";
import type { CustomerQuotation, QuotationShare } from "../domain/quotation-share";
import type { FormalQuotation } from "../domain/formal-quotation";
import { quotationDocument, type QuotationVersionRow } from "./formal-quotations";
import { privilegedSupabase } from "./supabase";

export function quotationShareDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function quotationShareStatus(workspaceId: string, quotation: FormalQuotation): Promise<QuotationShare> {
  const { data, error } = await privilegedSupabase().from("workspace_quotation_share_links")
    .select("generation,expires_at,revoked_at")
    .eq("workspace_id", workspaceId).eq("quotation_id", quotation.id).eq("revision", quotation.revision).maybeSingle();
  if (error) throw error;
  return {
    generation: data?.generation ?? null,
    expiresAt: data && !data.revoked_at && Date.parse(data.expires_at) > Date.now() ? data.expires_at : null,
  };
}

export async function sharedQuotation(digest: string) {
  const { data, error } = await privilegedSupabase().rpc("read_shared_quotation", { p_digest: digest }).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as { workspace_id: string; version: QuotationVersionRow; expires_at: string };
  return { workspaceId: row.workspace_id, expiresAt: row.expires_at, ...quotationDocument(row.version) };
}

export function customerQuotation(quote: FormalQuotation): CustomerQuotation {
  const { id, revision, title, businessName, businessEmail, brandColor, customerName, issuedAt, validUntil,
    terms, currency, lines, totalCents, locale, timeZone, hasLogo } = quote;
  return { id, revision, title, businessName, businessEmail, brandColor, customerName, issuedAt, validUntil,
    terms, currency, lines, totalCents, locale, timeZone, hasLogo };
}
