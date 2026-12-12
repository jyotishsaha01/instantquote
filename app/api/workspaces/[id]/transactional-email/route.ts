import { requestedQuotationRevision } from "../../../../../src/domain/quotation-revision";
import { deliveryAddress } from "../../../../../src/domain/transactional-email";
import { issuedWorkspaceQuotation } from "../../../../../src/server/formal-quotations";
import { readJsonObject } from "../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin, secureCookies } from "../../../../../src/server/supabase";
import { emailPreferences, paidEmailAllowed, verifiedReplyEmail } from "../../../../../src/server/transactional-email-jobs";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };
const paid = () => json({ error:"Transactional email is available on eligible paid plans." },403);

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id,"manageAutomation");
    if (access.status !== 200) return failed(access.status);
    const client = privilegedSupabase();
    if (!await paidEmailAllowed(client,id)) return paid();
    const search = new URL(request.url).searchParams;
    const quote = search.get("quote");
    if (quote !== null) {
      const revision = requestedQuotationRevision(search.get("revision"));
      if (!workspaceIdFormat.test(quote) || !revision) return failed(400);
      const issued = await issuedWorkspaceQuotation(access.supabase,id,quote);
      if (!issued) return failed(404);
      const [link, history] = await Promise.all([
        client.from("workspace_quotation_share_links").select("expires_at,revoked_at")
          .match({workspace_id:id,quotation_id:quote,revision}).maybeSingle(),
        client.from("workspace_transactional_email_outbox").select("kind,state,updated_at")
          .match({workspace_id:id,record_id:quote,revision}).in("kind",["quotation-issued","acceptance-customer","acceptance-business"]),
      ]);
      if (link.error || history.error) throw link.error ?? history.error;
      return json({ canSend:issued.quotation.revision === revision && Boolean(deliveryAddress(issued.quotation.customerEmail)
        && link.data && !link.data.revoked_at && Date.parse(link.data.expires_at)>Date.now()), jobs:history.data });
    }

    const [prefs, bookings] = await Promise.all([
      emailPreferences(client,id),
      client.from("workspace_quotation_share_links").select("quotation_id").eq("workspace_id",id)
        .filter("booking_settings->>enabled","eq","true").limit(1),
    ]);
    if (bookings.error) throw bookings.error;
    const replyTo = await verifiedReplyEmail(client,prefs);
    return json({
      email:prefs?.reply_email ?? access.user.email ?? "", verifiedAccountEmail:access.user.email ?? "",
      verified:Boolean(replyTo), enquiries:prefs?.enquiries ?? true, acceptances:prefs?.acceptances ?? true,
      bookings:prefs?.bookings ?? true, version:prefs?.version ?? 0, bookingRelevant:Boolean(bookings.data.length),
      sender:secureCookies ? deliveryAddress(process.env.INSTANTQUOTE_SES_FROM) : "notifications@instantquote.local",
    });
  } catch {
    return failed(503);
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id,"manageAutomation");
    if (access.status !== 200) return failed(access.status);
    const client = privilegedSupabase();
    if (!await paidEmailAllowed(client,id)) return paid();
    const body = await readJsonObject(request, 1024);
    if (!body || Object.keys(body).length !== 5 || typeof body.enquiries !== "boolean" || typeof body.acceptances !== "boolean"
      || typeof body.bookings !== "boolean" || typeof body.version !== "number" || !Number.isSafeInteger(body.version)
      || body.version < 0 || body.version > 2_147_483_646) return failed(400);
    const email = deliveryAddress(body.email);
    if (!email || email !== deliveryAddress(access.user.email)) {
      return json({ error:"Use your verified sign-in email for the notification address and Reply-To." },422);
    }
    const { data, error } = await client.rpc("save_email_preferences", {
      p_workspace:id,p_actor:access.user.id,p_email:email,p_enquiries:body.enquiries,p_acceptances:body.acceptances,p_bookings:body.bookings,p_version:body.version,
    });
    if (error) throw error;
    return data ? json({ version:data,email,verified:true }) : json({ error:"These preferences changed. Reload before saving." },409);
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id,"manageQuotations");
    if (access.status !== 200) return failed(access.status);
    const client = privilegedSupabase();
    if (!await paidEmailAllowed(client,id)) return paid();
    const body = await readJsonObject(request,256);
    if (!body || Object.keys(body).length !== 2 || typeof body.quote !== "string" || !workspaceIdFormat.test(body.quote)
      || typeof body.revision !== "number" || !requestedQuotationRevision(String(body.revision))) return failed(400);
    const issued = await issuedWorkspaceQuotation(access.supabase,id,body.quote);
    if (!issued) return failed(404);
    if (issued.quotation.revision !== body.revision || !deliveryAddress(issued.quotation.customerEmail)) {
      return json({ error:"Open the latest issued quotation with a valid customer email." },409);
    }
    const { data,error } = await client.rpc("enqueue_issued_quotation_email",{
      p_workspace:id,p_actor:access.user.id,p_id:body.quote,p_revision:body.revision,
    });
    if (error) throw error;
    switch (data) {
      case "queued": return json({ queued:true },202);
      case "existing": {
        const job = await client.from("workspace_transactional_email_outbox").select("state,updated_at")
          .match({workspace_id:id,record_id:body.quote,revision:body.revision,kind:"quotation-issued"}).single();
        if (job.error) throw job.error;
        return json({ existing:true,job:job.data });
      }
      case "forbidden": return paid();
      case "unavailable": return json({ error:"Create or renew the active customer link before sending this quotation." },409);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
