import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { invitationRoles, workspaceRoles } from "../domain/workspace-team";
import { validEmail } from "./auth";
import { readJsonObject } from "./request-json";
import { appOrigin } from "./supabase";
import { workspaceIdFormat } from "./workspaces";

export function teamBody(request: Request) {
  return readJsonObject(request, 2048);
}

function invitationLink() {
  const token = randomBytes(32).toString("base64url");
  return { hash: createHash("sha256").update(token).digest("hex"), link: `${appOrigin}/invite#${token}` };
}

export function teamChange(body: Record<string, unknown> | null) {
  const { action, id, role: requestedRole, email } = body ?? {};
  const role = requestedRole === "manager" ? "admin" : requestedRole;
  if (action === "invite") {
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!validEmail(address) || /[<>,;:()"]/u.test(address) || !invitationRoles.some((item) => item === role)) return null;
    return { action, target: null, role: String(role), email: address, ...invitationLink() };
  }
  if (typeof id !== "string" || !workspaceIdFormat.test(id)) return null;
  if (action === "resend") return { action, target: id, role: null, email: null, ...invitationLink() };
  if (action === "role" && workspaceRoles.some((item) => item === role)) {
    return { action, target: id, role: String(role), email: null, hash: null, link: null };
  }
  if (action === "remove" || action === "revoke") {
    return { action, target: id, role: null, email: null, hash: null, link: null };
  }
  return null;
}

export async function deliverInvitation(email: string, workspaceName: string, link: string) {
  const inbox = process.env.INSTANTQUOTE_MAILPIT_URL;
  if (!inbox || !/^http:\/\/127\.0\.0\.1:\d+$/.test(inbox)) return false;
  try {
    const response = await fetch(`${inbox}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: "invitations@instantquote.local", Name: "InstantQuote" },
        To: [{ Email: email }],
        Subject: "Your InstantQuote workspace invitation",
        Text: `You’re invited to join ${workspaceName} on InstantQuote. Sign in with this email address to accept the invitation within seven days.\n\n${link}`,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
