import { paidEmailAllowed } from "../../../../../src/server/transactional-email-jobs";
import { productEmailDefault } from "../../../../../src/server/product-catalogue";
import { createHash } from "node:crypto";
import { validEmail } from "../../../../../src/server/auth";
import { brandedQuotationEmail, quotationEmailTemplate, renderQuotationEmail, sampleQuotationEmailValues } from "../../../../../src/domain/quotation-email-template";
import { resolveBrandTheme } from "../../../../../src/domain/branding";
import { manualQuotationVersion } from "../../../../../src/domain/manual-quotation";
import { mailpitEnquiryNotificationDelivery } from "../../../../../src/server/enquiry-notification-delivery";
import { readJsonObject } from "../../../../../src/server/request-json";
import { appOrigin, privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageAutomation");
    if (access.status !== 200) return failed(access.status);
    const { data, error } = await access.supabase.from("workspace_quotation_email_templates")
      .select("subject,body,version").eq("workspace_id", id).maybeSingle();
    if (error) return failed(503);
    return json({ ...(data ?? { ...await productEmailDefault(), version: 0 }), email: access.user.email ?? "" });
  } catch {
    return failed(503);
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageAutomation");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 18432);
    if (!input || !manualQuotationVersion(input.version, 0)) return failed(400);
    const { version, ...fields } = input;
    const template = quotationEmailTemplate(fields);
    if (!template) return json({ error: "Enter a subject and message, and include the quotation link placeholder." }, 400);
    const { data, error } = await privilegedSupabase().rpc("save_quotation_email_template", {
      p_workspace_id: id, p_actor_id: access.user.id, p_version: version, p_subject: template.subject, p_body: template.body,
    });
    if (error) return failed(503);
    switch (data?.status) {
      case "created":
      case "saved":
      case "unchanged": return json({ ...template, version: data.version, email: access.user.email ?? "" }, data.status === "created" ? 201 : 200);
      case "forbidden": return failed(403);
      case "conflict": return json({ error: "The template changed in another tab. Reload it before saving." }, 409);
      case "invalid": return failed(400);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { id } = await params;
    const access = await workspaceAccess(id, "manageAutomation");
    if (access.status !== 200) return failed(access.status);
    if (!await paidEmailAllowed(privilegedSupabase(), id)) return failed(403);
    const input = await readJsonObject(request, 256);
    const { requestId, version } = input ?? {};
    if (!manualQuotationVersion(version) || typeof requestId !== "string" || !workspaceIdFormat.test(requestId)
      || Object.keys(input ?? {}).some((key) => key !== "version" && key !== "requestId")) return failed(400);
    const recipient = access.user.email;
    if (!recipient || !validEmail(recipient) || /[<>,;:()"\\\u0000-\u001f\u007f]/u.test(recipient)) return failed(403);
    const delivery = mailpitEnquiryNotificationDelivery();
    const previewId = requestId.toLowerCase();
    const { data, error } = await privilegedSupabase().rpc("reserve_quotation_email_preview", {
      p_workspace_id: id, p_actor_id: access.user.id, p_version: version, p_preview_id: previewId,
    });
    if (error) return failed(503);
    const messageId = `${createHash("sha256").update(`quotation-email-preview:${id}:${access.user.id}:${version}:${previewId}`).digest("hex")}@notifications.instantquote.local`;
    switch (data?.status) {
      case "duplicate":
        if (await delivery.hasDelivered(messageId)) return json({ delivered: true });
        return json({ error: "Delivery could not yet be confirmed. Check Mailpit or try again in a minute." }, 409);
      case "limit": return json({ error: "Wait a minute before sending another test email." }, 429);
      case "conflict": return json({ error: "Save the latest template before sending a test email." }, 409);
      case "forbidden": return failed(403);
      case "reserved": {
        const template = quotationEmailTemplate({ subject: data.subject, body: data.body });
        if (!template) return failed(503);
        const message = renderQuotationEmail(template, sampleQuotationEmailValues(
          access.row.name, access.row.currency, access.row.locale, appOrigin,
        ));
        if (!message) return json({ error: "Could not render this template. Check the expanded subject and message length." }, 422);
        const text = "This is a local preview using fictional quotation details.\n\n" + message.body;
        const theme = resolveBrandTheme(access.row.brand_color, access.row.branding);
        if (!await paidEmailAllowed(privilegedSupabase(), id)) return failed(403);
        await delivery.send({ id: messageId, to: recipient, subject: `[Test] ${message.subject}`, text,
          html: brandedQuotationEmail(access.row.name, text, theme) });
        return json({ delivered: true }, 201);
      }
      default: return failed(503);
    }
  } catch {
    return json({ error: "The preview could not be confirmed in Mailpit. Try again shortly." }, 503);
  }
}
