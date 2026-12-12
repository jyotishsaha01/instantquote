import "server-only";

import type { EmailStatusSummary } from "../domain/transactional-email";
import { createHash, createHmac } from "node:crypto";
import { enquiryContactIssue, enquirySources, enquiryText, normalizeEnquiryPhone, type EnquirySource, type EnquiryNotificationStatus, type EnquiryStatus, type QuoteEnquirySubmission, type WorkspaceEnquiry, type EnquiryFilters, type EnquiryPage, type EnquirySummary } from "../domain/quote-enquiry";
import { fieldAnswerLimit, safeFieldText } from "../domain/field-library";
import { groupPrefix } from "../domain/pricing-library";
import { tipAnswer, type EstimateDetails } from "../domain/pricing-model";
import type { AnalyticsSource } from "../domain/conversion-report";
import type { Answers } from "../domain/quote";
import { quotationShareDigest } from "./quotation-share";
import { privilegedKey, privilegedSupabase, type serverSupabase } from "./supabase";
import { workspaceIdFormat } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;
const submissionFields = new Set(["version", "submissionKey", "name", "email", "phone", "notes", "source", "answers", "consent", "website", "marketingConsent", "attribution"]);
const pageSize = 24;

export function enquirySubmission(input: Record<string, unknown> | null, onContactIssue?: (issue: NonNullable<ReturnType<typeof enquiryContactIssue>>) => void): QuoteEnquirySubmission | null {
  if (!input || Object.keys(input).some((key) => !submissionFields.has(key))
    || (input.attribution !== undefined && (typeof input.attribution !== "string" || input.attribution.length > 52))) return null;
  const { version, submissionKey, consent, website, marketingConsent } = input;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 2_147_483_647
    || typeof submissionKey !== "string" || !workspaceIdFormat.test(submissionKey)
    || consent !== true || (marketingConsent !== undefined && marketingConsent !== true) || (website !== undefined && website !== "")) return null;
  const { name, email, phone, notes, source } = input;
  if (typeof name !== "string" || (email !== undefined && typeof email !== "string") ||
    (phone !== undefined && typeof phone !== "string") || (notes !== undefined && typeof notes !== "string") ||
    (source !== undefined && !enquirySources.some((value) => value === source))) return null;
  const issue = enquiryContactIssue({ name, email, phone, notes, consent });
  if (issue) { onContactIssue?.(issue); return null; }
  const normalizedEmail = email?.trim().toLowerCase();
  const normalizedPhone = phone && normalizeEnquiryPhone(phone);
  const normalizedNotes = notes?.replace(/\r\n?/g, "\n").trim();
  if (!input.answers || typeof input.answers !== "object" || Array.isArray(input.answers)) return null;
  const entries = Object.entries(input.answers);
  if (entries.length > 15 || entries.some(([id, value]) => {
    if (id.startsWith(groupPrefix)) return !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id.slice(groupPrefix.length)) || !enquiryText(value, 1200);
    return (id !== tipAnswer && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) || (typeof value !== "boolean" && !safeFieldText(value, fieldAnswerLimit, true));
  })) return null;
  return { version, submissionKey, name: name.trim(), ...(normalizedEmail && { email: normalizedEmail }),
    ...(normalizedPhone && { phone: normalizedPhone }), ...(normalizedNotes && { notes: normalizedNotes }),
    ...(typeof source === "string" && { source: source as EnquirySource }), answers: Object.fromEntries(entries) as Answers, consent, ...(marketingConsent === true && { marketingConsent }) };
}

export async function submitQuoteEnquiry(slug: string, submission: QuoteEnquirySubmission, snapshot: object | null,
  analytics: { source: AnalyticsSource; excluded: boolean; actorId?: string }) {
  const { version, submissionKey, name, email, phone, notes, source, answers, consent, marketingConsent } = submission;
  const answerEntries = Object.entries(answers).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const requestHash = createHash("sha256").update(JSON.stringify([version, name, email, answerEntries, consent, ...(marketingConsent ? [true] : []), ...(phone || notes ? [{ phone, notes }] : [])])).digest("hex");
  // A stable, server-secret token lets a confirmed retry recover the same link without storing raw credentials.
  const linkToken = createHmac("sha256", privilegedKey()).update(`instantquote-auto-link-v1:${slug}:${submissionKey}`).digest("base64url");
  const result = await privilegedSupabase().rpc("submit_quote_enquiry", {
    p_slug: slug, p_version: version, p_submission_key: submissionKey, p_request_hash: requestHash,
    p_customer_name: name, p_customer_email: email ?? null,
    p_snapshot: snapshot ? { ...snapshot, contact: { phone, notes }, source: source ?? "unknown",
      analyticsSource: analytics.source, analyticsExcluded: analytics.excluded, analyticsActor: analytics.actorId } : null,
    p_link_digest: quotationShareDigest(linkToken),
  });
  return { ...result, formalQuotationUrl: result.data?.formalQuotationAvailable ? "/quotation#" + linkToken : undefined };
}

export async function workspaceEnquiries(client: Client, workspaceId: string, filters: EnquiryFilters, timeZone: string, before?: string): Promise<EnquiryPage | null> {
  let beforeAt: string | null = null;
  if (before) {
    const { data: cursor, error } = await client.from("workspace_quote_enquiries").select("created_at")
      .eq("workspace_id", workspaceId).eq("id", before).maybeSingle();
    if (error) throw error;
    if (!cursor) return null;
    beforeAt = cursor.created_at;
  }
  const { data, error } = await client.rpc("workspace_enquiry_dashboard", {
    p_workspace_id: workspaceId, p_search: filters.search, p_status: filters.status, p_before_at: beforeAt, p_before_id: before ?? null,
    p_source: filters.source, p_from: filters.from, p_until: filters.until, p_time_zone: timeZone, p_oldest_first: filters.oldestFirst,
  });
  if (error) throw error;
  const { rows, summary, matchingCount }: { summary: EnquirySummary | null; matchingCount: number | null; rows: { id: string; quote_version: number; quote_title: string; customer_name: string; customer_email: string | null; customer_phone: string | null; customer_notes: string | null; source: EnquirySource | "unknown";
    created_at: string; answers: WorkspaceEnquiry["answers"]; line_items: WorkspaceEnquiry["lineItems"];
    total_cents: number | null; estimate_details: EstimateDetails | null; currency: WorkspaceEnquiry["currency"]; follow_up_status: EnquiryStatus;
    follow_up_notes: string; follow_up_version: number }[] } = data;
  const visible = rows.slice(0, pageSize);
  const notifications = new Map<string, NonNullable<WorkspaceEnquiry["notification"]>>();
  const transactional = new Map<string,EmailStatusSummary[]>();
  if (visible.length) {
    // Queue internals stay private. Only attach status for enquiries already authorized by RLS.
    const admin = privilegedSupabase();
    const references = visible.map(({ id }) => id);
    const [{ data: jobs }, { data: messages }] = await Promise.all([
      admin.from("workspace_quote_enquiry_outbox").select("enquiry_id,delivery_status,sent_at")
        .eq("workspace_id",workspaceId).in("enquiry_id",references),
      admin.from("workspace_transactional_email_outbox").select("record_id,kind,state,updated_at")
        .eq("workspace_id",workspaceId).in("record_id",references).in("kind",["enquiry-business","enquiry-customer"])
        .returns<(EmailStatusSummary & { record_id:string })[]>(),
    ]);
    for (const { record_id, ...message } of messages ?? []) transactional.set(record_id,[...(transactional.get(record_id) ?? []),message]);
    for (const job of jobs ?? []) {
      notifications.set(job.enquiry_id, { status: job.delivery_status as EnquiryNotificationStatus, sentAt: job.sent_at });
    }
  }
  const enquiries: WorkspaceEnquiry[] = visible.map((row) => ({
    reference: row.id, quoteVersion: row.quote_version, quoteTitle: row.quote_title, name: row.customer_name,
    email: row.customer_email, ...(row.customer_phone && { phone: row.customer_phone }),
    ...(row.customer_notes && { notes: row.customer_notes }), source: row.source, createdAt: row.created_at, answers: row.answers, lineItems: row.line_items,
    totalCents: row.total_cents, currency: row.currency, ...(row.estimate_details && { estimate: row.estimate_details }), notification: notifications.get(row.id) ?? null,
    ...(transactional.has(row.id) && { transactionalEmails:transactional.get(row.id) }),
    followUp: { status: row.follow_up_status, notes: row.follow_up_notes, version: row.follow_up_version },
  }));
  return { enquiries, summary, matchingCount, nextCursor: rows.length > pageSize ? enquiries.at(-1)?.reference ?? null : null };
}
