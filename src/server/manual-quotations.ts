import "server-only";

import { defaultQuotationValidity, type BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation } from "../domain/formal-quotation";
import { manualQuotationDefaults, manualQuotationPrice, type ManualQuotationRecord, type ManualQuotationSummary, type QuotationEnquiry } from "../domain/manual-quotation";
import { experienceConfiguration } from "../domain/quote-experience";
import { quotationRevisionPricing } from "../domain/quotation-revision";
import { issuedWorkspaceQuotation, quotationDocument, type QuotationVersionRow } from "./formal-quotations";
import { privilegedSupabase, type serverSupabase } from "./supabase";

type Client = Awaited<ReturnType<typeof serverSupabase>>;
type EnquiryRow = {
  id: string; form_id: string; quote_version: number; quote_title: string; customer_name: string; customer_email: string | null;
  customer_phone: string | null; customer_notes: string | null; answers: QuotationEnquiry["answers"]; line_items: QuotationEnquiry["lines"];
  total_cents: number | null; currency: QuotationEnquiry["currency"]; estimate_details: QuotationEnquiry["estimate"] | null;
  follow_up_status: QuotationEnquiry["status"];
};

async function quoteEnquiry(client: Client, workspaceId: string, id: string) {
  const { data, error } = await client.from("workspace_quote_enquiries")
    .select("id,form_id,quote_version,quote_title,customer_name,customer_email,customer_phone,customer_notes,answers,line_items,total_cents,currency,estimate_details,follow_up_status")
    .eq("workspace_id", workspaceId).eq("id", id).maybeSingle<EnquiryRow>();
  if (error) throw error;
  return data;
}

export async function quotationEnquiryDetails(client: Client, workspaceId: string, reference: string): Promise<QuotationEnquiry | null> {
  const source = await quoteEnquiry(client, workspaceId, reference);
  return source ? {
    reference: source.id, title: source.quote_title, name: source.customer_name, email: source.customer_email, phone: source.customer_phone,
    totalCents: source.total_cents, currency: source.currency, ...(source.estimate_details && { estimate: source.estimate_details }),
    answers: source.answers, lines: source.line_items, notes: source.customer_notes, status: source.follow_up_status,
  } : null;
}

export async function readManualQuotationDraft(client: Client, workspaceId: string, quotationId: string): Promise<ManualQuotationRecord | null> {
  const { data, error } = await client.from("workspace_manual_quotation_drafts").select("draft,version,enquiry_id,base_quotation_id,base_revision")
    .eq("workspace_id", workspaceId).eq("id", quotationId).is("issued_at", null).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const enquiry = data.enquiry_id ? await quotationEnquiryDetails(client, workspaceId, data.enquiry_id) : null;
  return { draft: data.draft, version: data.version, ...(enquiry && { enquiry }),
    ...(data.base_quotation_id && { base: { id: data.base_quotation_id, revision: data.base_revision } }),
  };
}

export async function quotationFromSource(client: Client, profile: BusinessProfile, actor: string,
  source: { enquiry: string } | { quotation: string; revision: number }) {
  let defaultDraft;
  let enquiry = null;
  let quotation = null;
  let revision = null;
  if ("enquiry" in source) {
    const lead = await quoteEnquiry(client, profile.id, source.enquiry);
    if (!lead) return { status: "not-found" };
    const { data: published, error } = await client.from("workspace_quote_versions")
      .select("configuration,time_zone").eq("workspace_id", profile.id)
      .eq("form_id", lead.form_id).eq("version", lead.quote_version).maybeSingle();
    if (error) throw error;
    const experience = published?.configuration?.experience;
    const defaults = experienceConfiguration(experience) ? experience : undefined;
    const baseline = manualQuotationDefaults(lead.currency);
    const pricing = manualQuotationPrice(quotationRevisionPricing({ lines: lead.line_items, sourceVersion: lead.quote_version }));
    defaultDraft = { ...baseline, ...(pricing?.items.length ? pricing : {}),
      title: lead.quote_title, customerName: lead.customer_name, customerEmail: lead.customer_email ?? "",
      validUntil: defaultQuotationValidity(defaults?.validityDays ?? profile.info.validityDays, published?.time_zone ?? profile.timeZone),
      terms: defaults?.formalTerms ?? profile.info.terms,
    };
    enquiry = lead.id;
  } else {
    const issued = await issuedWorkspaceQuotation(client, profile.id, source.quotation, source.revision);
    if (!issued) return { status: "not-found" };
    const previous = issued.quotation;
    const pricing = manualQuotationPrice(quotationRevisionPricing(previous));
    defaultDraft = {
      ...manualQuotationDefaults(previous.currency), ...(pricing?.items.length ? pricing : {}),
      title: previous.title, customerName: previous.customerName, customerEmail: previous.customerEmail,
      validUntil: previous.validUntil, terms: previous.terms, ...(previous.pdf && { pdf: previous.pdf }),
    };
    quotation = previous.id;
    revision = previous.revision;
  }
  const { data, error } = await privilegedSupabase().rpc("open_formal_quotation_draft", {
    p_workspace_id: profile.id, p_actor_id: actor, p_enquiry_id: enquiry, p_base_id: quotation, p_base_revision: revision, p_draft: defaultDraft,
  });
  if (error) throw error;
  return data as { status: string; id?: string };
}

export type QuotationReview = { quotation: FormalQuotation; version: number; review: string };
type DraftReview = { status: string; document?: Omit<QuotationVersionRow, "issued_at">; version?: number; review?: string };

export async function readQuotationReview(workspaceId: string, actorId: string, id: string) {
  const { data, error } = await privilegedSupabase().rpc("review_formal_quotation_draft", {
    p_workspace_id: workspaceId, p_actor_id: actorId, p_draft_id: id,
  });
  if (error) throw error;
  return data as DraftReview;
}

export function reviewedQuotation(document: Omit<QuotationVersionRow, "issued_at">) {
  return quotationDocument({ ...document, issued_at: "" });
}

export const manualQuotationPageSize = 20;

export async function manualQuotations(workspaceId: string, actorId: string, page: number, search: string, status: string | null) {
  const { data, error } = await privilegedSupabase().rpc("list_formal_quotations", {
    p_workspace_id: workspaceId, p_actor_id: actorId, p_search: search, p_status: status, p_offset: (page - 1) * manualQuotationPageSize,
  });
  if (error) throw error;
  const rows: { id: string; title: string; customer: string; updated_at: string; issued_at: string | null; revision: number; reference: string;
    status: ManualQuotationSummary["status"]; currency: ManualQuotationSummary["currency"]; total_cents: number | null }[] = data;
  const quotations: ManualQuotationSummary[] = rows.slice(0, manualQuotationPageSize)
    .map(({ id, title, customer, updated_at, issued_at, revision, reference, status, currency, total_cents }) => ({
      id, title, customer, updatedAt: updated_at, issuedAt: issued_at, revision, reference, status, currency, totalCents: total_cents,
    }));
  return { quotations, hasMore: rows.length > manualQuotationPageSize };
}
