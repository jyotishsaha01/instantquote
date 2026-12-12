import "server-only";

import { bookingSettings } from "../domain/booking";
import { randomBytes } from "node:crypto";
import { requestedQuotationRevision } from "../domain/quotation-revision";
import { validEmail } from "./auth";
import { managedIssuedQuotation } from "./formal-quotations";
import { quotationShareDigest, quotationShareStatus } from "./quotation-share";
import { readJsonObject } from "./request-json";
import { privilegedSupabase, sameOrigin } from "./supabase";
import { failed, json, workspaceIdFormat } from "./workspaces";

type QuotationSource = "quotation" | "enquiry";

export async function readQuotationSharing(request: Request, id: string, reference: string, source: QuotationSource) {
  try {
    const expected = requestedQuotationRevision(new URL(request.url).searchParams.get("revision"));
    if (expected === null) return failed(400);
    const result = await managedIssuedQuotation(id, reference, source, expected);
    if (result.status !== 200) return failed(result.status);
    const { access, issued: { quotation } } = result;
    return json(await quotationShareStatus(access.row.id, quotation));
  } catch {
    return failed(503);
  }
}

export async function configureQuotationSharing(request: Request, id: string, reference: string, source: QuotationSource) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const result = await managedIssuedQuotation(id, reference, source);
    if (result.status !== 200) return failed(result.status);
    const { access, issued: { quotation } } = result;
    const expected = requestedQuotationRevision(new URL(request.url).searchParams.get("revision"));
    if (expected === null) return failed(400);
    if (expected !== undefined && quotation.revision !== expected) {
      return json({ error: "There is a newer quotation revision. Reopen the latest quotation to manage its link." }, 409);
    }
    const input = await readJsonObject(request, 2048);
    const { generation, acceptanceEnabled, email, phone, whatsapp } = input ?? {};
    if (input && Object.hasOwn(input, "booking")) {
      const booking = bookingSettings(input.booking);
      if (!booking || typeof generation !== "string" || !workspaceIdFormat.test(generation)
        || Object.keys(input).length !== 2) return json({ error: "Check the booking options and try again." }, 400);
      const { data, error } = await privilegedSupabase().rpc("configure_quotation_booking", {
        p_workspace: access.row.id, p_actor: access.user.id, p_quote: quotation.id,
        p_revision: quotation.revision, p_generation: generation, p_settings: booking,
      });
      if (error) return failed(503);
      return data ? json({ generation: data, booking })
        : json({ error: "Reload the customer link before saving booking options. The link must be active." }, 409);
    }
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

export async function changeQuotationSharing(request: Request, id: string, reference: string, source: QuotationSource) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const expected = requestedQuotationRevision(new URL(request.url).searchParams.get("revision"));
    if (expected === null) return failed(400);
    const input = await readJsonObject(request, 256);
    const action = input?.action;
    const generation = input?.generation;
    if ((action !== "create" && action !== "revoke")
      || (generation !== null && (typeof generation !== "string" || !workspaceIdFormat.test(generation)))
      || Object.keys(input ?? {}).some((key) => key !== "action" && key !== "generation")) return failed(400);

    const result = await managedIssuedQuotation(id, reference, source, action === "revoke" ? expected : undefined);
    if (result.status !== 200) return failed(result.status);
    const { access, issued: { quotation } } = result;
    if (expected !== undefined && quotation.revision !== expected) {
      return json({ error: "There is a newer quotation revision. Reopen the latest quotation to manage its link." }, 409);
    }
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
