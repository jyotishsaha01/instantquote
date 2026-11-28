import "server-only";

import { createHash } from "node:crypto";
import { enquiryText, type EnquiryNotificationStatus, type QuoteEnquirySubmission, type WorkspaceEnquiry } from "../domain/quote-enquiry";
import type { Answers } from "../domain/quote";
import { validEmail } from "./auth";
import { privilegedSupabase, type serverSupabase } from "./supabase";
import { workspaceIdFormat } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;
const submissionFields = new Set(["version", "submissionKey", "name", "email", "answers", "consent", "website"]);
const pageSize = 24;

export function enquirySubmission(input: Record<string, unknown> | null): QuoteEnquirySubmission | null {
  if (!input || Object.keys(input).some((key) => !submissionFields.has(key))) return null;
  const { version, submissionKey, consent, website } = input;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 2_147_483_647
    || typeof submissionKey !== "string" || !workspaceIdFormat.test(submissionKey)
    || consent !== true || (website !== undefined && website !== "")) return null;
  if (!enquiryText(input.name, 100) || !enquiryText(input.email, 160)) return null;
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || !validEmail(email) || /[<>,;:()"]/u.test(email)) return null;
  if (!input.answers || typeof input.answers !== "object" || Array.isArray(input.answers)) return null;
  const entries = Object.entries(input.answers);
  if (entries.length > 12 || entries.some(([id, value]) =>
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) || (typeof value !== "boolean" && !enquiryText(value, 160)))) return null;
  return { version, submissionKey, name, email, answers: Object.fromEntries(entries) as Answers, consent };
}

export function submitQuoteEnquiry(slug: string, submission: QuoteEnquirySubmission, snapshot: object | null) {
  const { version, submissionKey, name, email, answers, consent } = submission;
  const answerEntries = Object.entries(answers).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  const requestHash = createHash("sha256").update(JSON.stringify([version, name, email, answerEntries, consent])).digest("hex");
  return privilegedSupabase().rpc("submit_quote_enquiry", {
    p_slug: slug, p_version: version, p_submission_key: submissionKey, p_request_hash: requestHash,
    p_customer_name: name, p_customer_email: email, p_snapshot: snapshot,
  });
}

export async function workspaceEnquiryCount(client: Client, workspaceId: string) {
  const { count, error } = await client.from("workspace_quote_enquiries").select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId);
  if (error) throw error;
  return count ?? 0;
}

export async function workspaceEnquiries(client: Client, workspaceId: string, before?: string) {
  let query = client.from("workspace_quote_enquiries")
    .select("id,quote_version,quote_title,customer_name,customer_email,created_at,answers,line_items,total_cents,currency")
    .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(pageSize);
  if (before) {
    const { data: cursor, error } = await client.from("workspace_quote_enquiries").select("created_at")
      .eq("workspace_id", workspaceId).eq("id", before).maybeSingle();
    if (error) throw error;
    if (!cursor) return null;
    query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${before})`);
  }
  const { data, error } = await query;
  if (error) throw error;
  const notifications = new Map<string, NonNullable<WorkspaceEnquiry["notification"]>>();
  if (data.length) {
    // Queue internals stay private. Only attach status for enquiries already authorized by RLS.
    const { data: jobs } = await privilegedSupabase().from("workspace_quote_enquiry_outbox")
      .select("enquiry_id,delivery_status,sent_at").eq("workspace_id", workspaceId).in("enquiry_id", data.map(({ id }) => id));
    for (const job of jobs ?? []) {
      notifications.set(job.enquiry_id, { status: job.delivery_status as EnquiryNotificationStatus, sentAt: job.sent_at });
    }
  }
  const enquiries: WorkspaceEnquiry[] = data.map((row) => ({
    reference: row.id, quoteVersion: row.quote_version, quoteTitle: row.quote_title, name: row.customer_name,
    email: row.customer_email, createdAt: row.created_at, answers: row.answers, lineItems: row.line_items,
    totalCents: row.total_cents, currency: row.currency, notification: notifications.get(row.id) ?? null,
  }));
  return { enquiries, nextCursor: enquiries.length === pageSize ? enquiries.at(-1)?.reference ?? null : null };
}
