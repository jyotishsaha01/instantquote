import "server-only";

import { bookingSettings } from "../domain/booking";
import { createHash } from "node:crypto";
import type { CustomerQuotation, QuotationCustomerOptions, QuotationShare, SharedQuotationStatus } from "../domain/quotation-share";
import type { FormalQuotation } from "../domain/formal-quotation";
import { quotationDocument, type QuotationVersionRow } from "./formal-quotations";
import { privilegedSupabase } from "./supabase";

export function quotationShareDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// Aliases never change the primary share and use the same authorization RPCs.
export async function customerQuotationDigest(token: string) {
  const digest = quotationShareDigest(token);
  if (!token.startsWith("E")) return digest;
  const { data, error } = await privilegedSupabase().from("workspace_quotation_share_links")
    .select("token_digest").eq("email_alias_digest",digest).maybeSingle();
  if (error) throw error;
  return data?.token_digest ?? digest;
}

type OptionsRow = { acceptance_enabled: boolean; contact_email: string | null; contact_phone: string | null; contact_whatsapp: string | null };

function customerOptions(row: OptionsRow | null): QuotationCustomerOptions {
  return {
    acceptanceEnabled: row?.acceptance_enabled ?? false,
    email: row?.contact_email ?? null,
    phone: row?.contact_phone ?? null,
    whatsapp: row?.contact_whatsapp ?? null,
  };
}

export async function quotationShareStatus(workspaceId: string, quotation: FormalQuotation): Promise<QuotationShare> {
  const client = privilegedSupabase();
  const [{ data, error }, acceptance] = await Promise.all([
    client.from("workspace_quotation_share_links")
      .select("generation,expires_at,view_until,revoked_at,booking_settings,acceptance_enabled,contact_email,contact_phone,contact_whatsapp")
      .eq("workspace_id", workspaceId).eq("quotation_id", quotation.id).eq("revision", quotation.revision).maybeSingle(),
    client.from("workspace_quotation_acceptances").select("accepted_at")
      .eq("workspace_id", workspaceId).eq("quotation_id", quotation.id).eq("revision", quotation.revision).maybeSingle(),
  ]);
  if (error || acceptance.error) throw error ?? acceptance.error;
  const accessDeadline = data?.view_until ?? data?.expires_at;
  const booking = bookingSettings(data?.booking_settings);
  return {
    generation: data?.generation ?? null,
    expiresAt: accessDeadline && !data?.revoked_at && Date.parse(accessDeadline) > Date.now() ? accessDeadline : null,
    options: customerOptions(data),
    acceptedAt: acceptance.data?.accepted_at ?? null,
    ...(booking && { booking }),
  };
}

export async function sharedQuotation(digest: string) {
  const { data, error } = await privilegedSupabase().rpc("read_shared_quotation", { p_digest: digest }).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as {
    workspace_id: string;
    version: QuotationVersionRow & OptionsRow & { accepted_at: string | null; view_until: string; superseded: boolean; expired: boolean; enquiry_id: string | null };
    expires_at: string;
  };
  const status: SharedQuotationStatus = row.version.accepted_at ? "accepted"
    : row.version.superseded ? "superseded" : row.version.expired ? "expired" : "active";
  return {
    workspaceId: row.workspace_id, expiresAt: row.expires_at, viewUntil: row.version.view_until, status,
    superseded: row.version.superseded, enquiryId: row.version.enquiry_id,
    options: customerOptions(row.version), acceptedAt: row.version.accepted_at, ...quotationDocument(row.version),
  };
}

export function customerQuotation(quote: FormalQuotation): CustomerQuotation {
  const { id, revision, title, businessName, brandColor, customerName, issuedAt, validUntil,
    terms, currency, lines, totalCents, locale, timeZone, industry, hasLogo, hasCover, branding, businessDetails, estimateDetails } = quote;
  return { id, revision, title, businessName, brandColor, customerName, issuedAt, validUntil,
    terms, currency, lines, totalCents, locale, timeZone, industry, hasLogo, hasCover, branding, businessDetails, estimateDetails };
}
