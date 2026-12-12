import "server-only";

import { createHash, createHmac } from "node:crypto";
import { formatBookingDate } from "../domain/booking.ts";
import { resolveBrandTheme } from "../domain/branding.ts";
import { formatMoney, type Currency } from "../domain/currency.ts";
import type { QuotationSnapshot } from "../domain/formal-quotation.ts";
import { deliveryAddress, emailKinds, renderTransactionalEmail, type EmailKind, type EmailPresentation, type EmailState } from "../domain/transactional-email.ts";
import { appOrigin, privilegedKey, privilegedSupabase } from "./supabase-config.ts";
import type { TransactionalTransport } from "./transactional-email-delivery.ts";

type Client = ReturnType<typeof privilegedSupabase>;
type Job = { id: string; workspace_id: string; record_id: string; revision: number; kind: EmailKind; share_digest: string | null;
  created_at: string; state: EmailState; claim_token: string; attempts: number; provider: string | null };
type Preferences = { workspace_id: string; reply_email: string; verified_by: string; enquiries: boolean; acceptances: boolean; bookings: boolean; version: number };
type Workspace = { name: string; brand_color: string; branding: unknown; industry: string; locale: string };
type Issued = { id: string; revision: number; snapshot: QuotationSnapshot; total_cents: number; currency: Currency; valid_until: string; terms: string };
type Link = { token_digest: string; email_alias_digest: string | null; expires_at: string; view_until: string | null; revoked_at: string | null };

export function emailDigest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function transactionalMessageId(id: string) {
  return `iq-${id}@notifications.instantquote.local`;
}

export async function paidEmailAllowed(client: Client, workspace: string) {
  const { data, error } = await client.rpc("workspace_email_allowed", { p_workspace: workspace });
  if (error) throw error;
  return data === true;
}

export async function emailPreferences(client: Client, workspace: string) {
  const { data, error } = await client.from("workspace_email_preferences")
    .select("workspace_id,reply_email,verified_by,enquiries,acceptances,bookings,version").eq("workspace_id",workspace).maybeSingle<Preferences>();
  if (error) throw error;
  return data;
}

export async function verifiedReplyEmail(client: Client, settings: Preferences | null) {
  if (!settings) return undefined;
  const [membership, account] = await Promise.all([
    client.from("workspace_memberships").select("role").eq("workspace_id",settings.workspace_id)
      .eq("user_id",settings.verified_by).in("role",["owner","admin"]).maybeSingle(),
    client.auth.admin.getUserById(settings.verified_by),
  ]);
  if (membership.error || (account.error && account.error.status !== 404)) throw membership.error ?? account.error;
  const email = deliveryAddress(account.data?.user?.email);
  return membership.data && account.data?.user?.email_confirmed_at && email === settings.reply_email ? email : undefined;
}

async function emailShare(client: Client, workspace: string, quote: Pick<Issued,"id"|"revision">, expected?: string | null) {
  const key = { workspace_id: workspace, quotation_id: quote.id, revision: quote.revision };
  const link = await client.from("workspace_quotation_share_links")
    .select("token_digest,email_alias_digest,expires_at,view_until,revoked_at").match(key).maybeSingle<Link>();
  if (link.error) throw link.error;
  if (!link.data || link.data.revoked_at || (expected && link.data.token_digest !== expected)) return undefined;
  if (Date.parse(link.data.expires_at) <= Date.now()) {
    if (expected || !link.data.view_until || Date.parse(link.data.view_until) <= Date.now()) return undefined;
    const available = await client.rpc("read_shared_quotation",{p_digest:link.data.token_digest}).maybeSingle();
    if (available.error) throw available.error;
    if (!available.data) return undefined;
  }
  const primary = link.data.token_digest;
  const alias = "E" + createHmac("sha256", privilegedKey()).update(`transactional-email-alias-v1:${primary}`).digest("base64url").slice(0,42);
  const digest = emailDigest(alias);
  if (link.data.email_alias_digest !== digest) {
    const stored = await client.from("workspace_quotation_share_links").update({ email_alias_digest: digest })
      .match(key).eq("token_digest",primary).is("revoked_at",null).select("quotation_id").maybeSingle();
    if (stored.error) throw stored.error;
    if (!stored.data) return undefined;
  }
  return { url: appOrigin + "/quotation#" + alias, digest: primary };
}

const quoteColumns = "id,revision,snapshot,total_cents,currency,valid_until,terms";

async function prepare(client: Client, job: Job) {
  const [workspace, prefs] = await Promise.all([
    client.from("workspaces").select("name,brand_color,branding,industry,locale").eq("id",job.workspace_id).single<Workspace>(),
    emailPreferences(client, job.workspace_id),
  ]);
  if (workspace.error) throw workspace.error;
  const replyTo = await verifiedReplyEmail(client,prefs);
  const businessSide = job.kind.endsWith("-business");
  if (businessSide && !replyTo) return undefined;
  const profile = workspace.data;
  let email: unknown;
  let input: EmailPresentation;
  let share: Awaited<ReturnType<typeof emailShare>>;
  if (job.kind.startsWith("enquiry-")) {
    const result = await client.from("workspace_quote_enquiries")
      .select("customer_name,customer_email,quote_title,total_cents,currency,form_id,quote_version,estimate_details")
      .eq("workspace_id",job.workspace_id).eq("id",job.record_id).maybeSingle();
    if (result.error) throw result.error;
    const enquiry = result.data;
    if (!enquiry) return undefined;
    const source = await client.from("workspace_quote_versions").select("configuration")
      .match({ workspace_id:job.workspace_id,form_id:enquiry.form_id,version:enquiry.quote_version }).maybeSingle();
    if (source.error) throw source.error;
    const config = source.data?.configuration;
    const business = typeof config?.business === "string" ? config.business : profile.name;
    const theme = resolveBrandTheme(config?.color ?? profile.brand_color,config?.branding ?? profile.branding);
    const wedding = theme.font === "serif" && theme.background === "#faf6ef" && /wedding/i.test(enquiry.quote_title);
    const format = (amount: number) => formatMoney(amount,enquiry.currency,profile.locale,"code");
    const upper = enquiry.estimate_details?.upperCents;
    email = enquiry.customer_email;
    // The enquiry has no private enquiry portal. Use verified contact for the customer.
    input = { kind:job.kind, business, customer:enquiry.customer_name, reference:job.record_id, service:enquiry.quote_title,
      theme, industry:wedding ? "Wedding & event photography" : profile.industry, wedding,
      total: enquiry.total_cents === null ? undefined : typeof upper === "number" && upper > enquiry.total_cents
        ? format(enquiry.total_cents) + " – " + format(upper) : format(enquiry.total_cents),
      url: businessSide ? appOrigin + "/app/leads?reference=" + job.record_id : undefined };
  } else {
    let quoteId = job.record_id;
    let revision = job.revision;
    let date: string | undefined;
    if (job.kind.startsWith("booking-")) {
      const booking = await client.from("workspace_booking_requests").select("quotation_id,revision,preferred_date,version")
        .eq("workspace_id",job.workspace_id).eq("id",job.record_id).maybeSingle();
      if (booking.error) throw booking.error;
      if (!booking.data || booking.data.version !== job.revision) return undefined;
      quoteId = booking.data.quotation_id;
      revision = booking.data.revision;
      date = booking.data.preferred_date;
    }
    const result = await client.from("workspace_quotation_versions").select(quoteColumns)
      .eq("workspace_id",job.workspace_id).eq("id",quoteId).eq("revision",revision).maybeSingle<Issued>();
    if (result.error) throw result.error;
    const quote = result.data;
    if (!quote) return undefined;
    email = quote.snapshot.customerEmail;
    const theme = resolveBrandTheme(quote.snapshot.brandColor,quote.snapshot.branding);
    const wedding = theme.font === "serif" && theme.background === "#faf6ef" && /wedding/i.test(quote.snapshot.title);
    if (!businessSide) share = await emailShare(client,job.workspace_id,quote,job.share_digest);
    if (job.kind === "quotation-issued" && !share) return undefined;
    const locale = quote.snapshot.locale;
    input = { kind:job.kind, business:quote.snapshot.businessName, theme, wedding,
      industry:wedding ? "Wedding & event photography" : quote.snapshot.industry || profile.industry,
      customer:quote.snapshot.customerName, reference:job.record_id, version:revision,
      service:quote.snapshot.title, total:formatMoney(quote.total_cents,quote.currency,locale,"code"),
      date:date && formatBookingDate(date,locale),
      validUntil:job.kind === "quotation-issued" ? formatBookingDate(quote.valid_until,locale) : undefined,
      terms:job.kind === "quotation-issued" ? quote.terms : undefined,
      url:businessSide ? appOrigin + (date ? "/app/bookings?booking=" + job.record_id : "/app/quotations?quote=" + quote.id) : share?.url };
  }
  const to = businessSide ? replyTo : deliveryAddress(email);
  if (!to) return undefined;
  return { content:renderTransactionalEmail({ ...input, replyTo }), to, fromName:input.business, replyTo, preferenceVersion:replyTo ? prefs?.version ?? null : null, linkDigest:share?.digest ?? null };
}

export async function processTransactionalEmailBatch(client: Client, transport: TransactionalTransport, workspace?: string) {
  const { data, error } = await client.rpc("claim_transactional_emails", { p_workspace:workspace ?? null }).abortSignal(AbortSignal.timeout(5000));
  if (error) throw error;
  const results = await Promise.allSettled((data as Job[]).map(async (job) => {
    async function finish(state: string, receipt?: string) {
      const { error } = await client.rpc("finish_transactional_email",{ p_id:job.id,p_claim:job.claim_token,p_outcome:state,p_receipt:receipt ?? null })
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw error;
    }
    const id = transactionalMessageId(job.id);
    if (job.state === "dispatching" && (job.provider !== "mailpit" || transport.provider !== "mailpit")) { await finish("unconfirmed"); return; }

    let draft;
    try {
      if (transport.captured && await transport.captured(id)) { await finish("captured"); return; }
      if (!await paidEmailAllowed(client,job.workspace_id) || Date.parse(job.created_at) <= Date.now()-86400_000) {
        await finish("skipped"); return;
      }
      draft = await prepare(client,job);
    } catch {
      await finish("retrying");
      return;
    }
    if (!draft) { await finish("skipped"); return; }
    const started = await client.rpc("begin_transactional_email", {
      p_id:job.id,p_claim:job.claim_token,p_recipient:emailDigest(draft.to),p_provider:transport.provider,p_link_digest:draft.linkDigest,p_preference_version:draft.preferenceVersion,
    }).abortSignal(AbortSignal.timeout(5000));
    if (started.error) throw started.error;
    if (started.data === "skipped" || started.data === "failed") { await finish(started.data); return; }
    if (started.data !== "ready") return;
    const result = await transport.send({ id, eventId:job.id,to:draft.to,fromName:draft.fromName,replyTo:draft.replyTo,...draft.content });
    await finish(result.state,result.receipt);
  }));
  if (results.some(({ status }) => status === "rejected")) throw new Error("One or more transactional email jobs will be reconciled after the lease expires.");
  return results.length;
}

export function isEmailKind(value: unknown): value is EmailKind {
  return typeof value === "string" && Object.hasOwn(emailKinds,value);
}
