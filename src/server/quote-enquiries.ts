import "server-only";

import { createHash, createHmac } from "node:crypto";
import { enquiryText, type EnquiryNotificationStatus, type EnquiryStatus, type QuoteEnquirySubmission, type WorkspaceEnquiry } from "../domain/quote-enquiry";
import { fieldAnswerLimit, safeFieldText } from "../domain/field-library";
import { groupPrefix } from "../domain/pricing-library";
import { tipAnswer, type EstimateDetails } from "../domain/pricing-model";
import type { Answers } from "../domain/quote";
import { quotationShareDigest } from "./quotation-share";
import { validEmail } from "./auth";
import { privilegedKey, privilegedSupabase, type serverSupabase } from "./supabase";
import { workspaceIdFormat } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;
const submissionFields = new Set(["version", "submissionKey", "name", "email", "answers", "consent", "website", "marketingConsent"]);
const pageSize = 24;

export function enquirySubmission(input: Record<string, unknown> | null): QuoteEnquirySubmission | null {
  if (!input || Object.keys(input).some((key) => !submissionFields.has(key))) return null;
  const { version, submissionKey, consent, website, marketingConsent } = input;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 2_147_483_647
    || typeof submissionKey !== "string" || !workspaceIdFormat.test(submissionKey)
    || consent !== true || (marketingConsent !== undefined && marketingConsent !== true) || (website !== undefined && website !== "")) return null;
  if (!enquiryText(input.name, 100) || !enquiryText(input.email, 160)) return null;
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || !validEmail(email) || /[<>,;:()"]/u.test(email)) return null;
  if (!input.answers || typeof input.answers !== "object" || Array.isArray(input.answers)) return null;
  const entries = Object.entries(input.answers);
  if (entries.length > 15 || entries.some(([id, value]) => {
    if (id.startsWith(groupPrefix)) return !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id.slice(groupPrefix.length)) || !enquiryText(value, 1200);
    return (id !== tipAnswer && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) || (typeof value !== "boolean" && !safeFieldText(value, fieldAnswerLimit, true));
  })) return null;
  return { version, submissionKey, name, email, answers: Object.fromEntries(entries) as Answers, consent, ...(marketingConsent === true && { marketingConsent }) };
}

export async function submitQuoteEnquiry(slug: string, submission: QuoteEnquirySubmission, snapshot: object | null) {
  const { version, submissionKey, name, email, answers, consent, marketingConsent } = submission;
  const answerEntries = Object.entries(answers).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const requestHash = createHash("sha256").update(JSON.stringify([version, name, email, answerEntries, consent, ...(marketingConsent ? [true] : [])])).digest("hex");
  // A stable, server-secret token lets a confirmed retry recover the same link without storing raw credentials.
  const linkToken = createHmac("sha256", privilegedKey()).update(`instantquote-auto-link-v1:${slug}:${submissionKey}`).digest("base64url");
  const result = await privilegedSupabase().rpc("submit_quote_enquiry", {
    p_slug: slug, p_version: version, p_submission_key: submissionKey, p_request_hash: requestHash,
    p_customer_name: name, p_customer_email: email, p_snapshot: snapshot, p_link_digest: quotationShareDigest(linkToken),
  });
  return { ...result, formalQuotationUrl: result.data?.formalQuotationAvailable ? "/quotation#" + linkToken : undefined };
}

export async function workspaceEnquiries(client: Client, workspaceId: string, search: string, status: EnquiryStatus | null, before?: string) {
  let beforeAt: string | null = null;
  if (before) {
    const { data: cursor, error } = await client.from("workspace_quote_enquiries").select("created_at")
      .eq("workspace_id", workspaceId).eq("id", before).maybeSingle();
    if (error) throw error;
    if (!cursor) return null;
    beforeAt = cursor.created_at;
  }
  const { data, error } = await client.rpc("search_workspace_enquiries", {
    p_workspace_id: workspaceId, p_search: search, p_status: status, p_before_at: beforeAt, p_before_id: before ?? null,
  });
  if (error) throw error;
  const rows: { id: string; quote_version: number; quote_title: string; customer_name: string; customer_email: string;
    created_at: string; answers: WorkspaceEnquiry["answers"]; line_items: WorkspaceEnquiry["lineItems"];
    total_cents: number | null; estimate_details: EstimateDetails | null; currency: WorkspaceEnquiry["currency"]; follow_up_status: EnquiryStatus;
    follow_up_notes: string; follow_up_version: number }[] = data;
  const visible = rows.slice(0, pageSize);
  const notifications = new Map<string, NonNullable<WorkspaceEnquiry["notification"]>>();
  if (visible.length) {
    // Queue internals stay private. Only attach status for enquiries already authorized by RLS.
    const { data: jobs } = await privilegedSupabase().from("workspace_quote_enquiry_outbox")
      .select("enquiry_id,delivery_status,sent_at").eq("workspace_id", workspaceId).in("enquiry_id", visible.map(({ id }) => id));
    for (const job of jobs ?? []) {
      notifications.set(job.enquiry_id, { status: job.delivery_status as EnquiryNotificationStatus, sentAt: job.sent_at });
    }
  }
  const enquiries: WorkspaceEnquiry[] = visible.map((row) => ({
    reference: row.id, quoteVersion: row.quote_version, quoteTitle: row.quote_title, name: row.customer_name,
    email: row.customer_email, createdAt: row.created_at, answers: row.answers, lineItems: row.line_items,
    totalCents: row.total_cents, currency: row.currency, ...(row.estimate_details && { estimate: row.estimate_details }), notification: notifications.get(row.id) ?? null,
    followUp: { status: row.follow_up_status, notes: row.follow_up_notes, version: row.follow_up_version },
  }));
  return { enquiries, nextCursor: rows.length > pageSize ? enquiries.at(-1)?.reference ?? null : null };
}
