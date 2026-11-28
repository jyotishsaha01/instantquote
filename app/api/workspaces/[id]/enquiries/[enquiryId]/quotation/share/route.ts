import { randomBytes } from "node:crypto";
import { validEmail } from "../../../../../../../../src/server/auth";
import { issuedEnquiryQuotation } from "../../../../../../../../src/server/formal-quotations";
import { quotationShareDigest, quotationShareStatus } from "../../../../../../../../src/server/quotation-share";
import { readJsonObject } from "../../../../../../../../src/server/request-json";
import { privilegedSupabase, sameOrigin } from "../../../../../../../../src/server/supabase";
import { failed, json, workspaceAccess, workspaceIdFormat } from "../../../../../../../../src/server/workspaces";

type Context = { params: Promise<{ id: string; enquiryId: string }> };

async function quotationAccess({ params }: Context) {
  const { id, enquiryId } = await params;
  const access = await workspaceAccess(id, "editProfile");
  if (access.status !== 200) return { status: access.status };
  if (!workspaceIdFormat.test(enquiryId)) return { status: 404 };
  const issued = await issuedEnquiryQuotation(access.supabase, access.row.id, enquiryId);
  if (!issued) return { status: 404 };
  return { status: 200, access, quotation: issued.quotation } as const;
}

export async function GET(_request: Request, context: Context) {
  try {
    const { access, status, quotation } = await quotationAccess(context);
    if (!access || !quotation) return failed(status);
    return json(await quotationShareStatus(access.row.id, quotation));
  } catch {
    return failed(503);
  }
}

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { access, status, quotation } = await quotationAccess(context);
    if (!access || !quotation) return failed(status);
    const input = await readJsonObject(request, 2048);
    const { generation, acceptanceEnabled, email, phone, whatsapp } = input ?? {};
    const invalid = () => json({ error: "Enter a valid email and international phone numbers for the enabled contact options." }, 400);
    if (typeof generation !== "string" || !workspaceIdFormat.test(generation) || typeof acceptanceEnabled !== "boolean"
      || Object.keys(input ?? {}).some((key) => !["generation", "acceptanceEnabled", "email", "phone", "whatsapp"].includes(key))) {
      return invalid();
    }
    const normalizedEmail = typeof email === "string" ? email.trim() : email;
    const normalizedPhone = typeof phone === "string" ? phone.replace(/[ ()-]/g, "") : phone;
    const normalizedWhatsApp = typeof whatsapp === "string" ? whatsapp.replace(/[ ()-]/g, "") : whatsapp;
    const internationalNumber = (value: unknown): value is string | null =>
      value === null || (typeof value === "string" && /^\+[1-9][0-9]{6,14}$/.test(value));
    if ((normalizedEmail !== null && (typeof normalizedEmail !== "string" || !validEmail(normalizedEmail)
      || /[<>,;:()"\\]/u.test(normalizedEmail) || !normalizedEmail.isWellFormed()))
      || !internationalNumber(normalizedPhone) || !internationalNumber(normalizedWhatsApp)) return invalid();

    const { data, error } = await privilegedSupabase().rpc("configure_quotation_share", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_quotation_id: quotation.id,
      p_revision: quotation.revision, p_generation: generation, p_acceptance_enabled: acceptanceEnabled,
      p_email: normalizedEmail, p_phone: normalizedPhone, p_whatsapp: normalizedWhatsApp,
    });
    if (error) return failed(503);
    if (!data) return json({ error: "Link settings changed. Reload the link status before saving." }, 409);
    return json({
      generation: data,
      options: { acceptanceEnabled, email: normalizedEmail, phone: normalizedPhone, whatsapp: normalizedWhatsApp },
    });
  } catch {
    return failed(503);
  }
}

export async function POST(request: Request, context: Context) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { access, status, quotation } = await quotationAccess(context);
    if (!access || !quotation) return failed(status);
    const input = await readJsonObject(request, 256);
    const action = input?.action;
    const generation = input?.generation;
    if ((action !== "create" && action !== "revoke")
      || (generation !== null && (typeof generation !== "string" || !workspaceIdFormat.test(generation)))
      || Object.keys(input ?? {}).some((key) => key !== "action" && key !== "generation")) return failed(400);

    const token = action === "create" ? randomBytes(32).toString("base64url") : null;
    const { data, error } = await privilegedSupabase().rpc("change_quotation_share", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_quotation_id: quotation.id,
      p_revision: quotation.revision, p_expected_generation: generation,
      p_digest: token ? quotationShareDigest(token) : null,
    });
    if (error) return failed(503);
    switch (data?.status) {
      case "saved": return json({ generation: data.generation, expiresAt: data.expiresAt, ...(token ? { token } : {}) });
      case "forbidden": return failed(403);
      case "not-found": return failed(404);
      case "expired": return json({ error: "This quotation has expired and cannot be shared." }, 409);
      case "conflict": return json({ error: "Someone changed this link. Reload its status before continuing." }, 409);
      default: return failed(503);
    }
  } catch {
    return failed(503);
  }
}
