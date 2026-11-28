import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { invitationRoles, workspaceRoles } from "../domain/workspace-team";
import { validEmail } from "./auth";
import { appOrigin } from "./supabase";
import { workspaceIdFormat } from "./workspaces";

export async function teamBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(2048);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > buffer.length) {
        await reader.cancel();
        return null;
      }
      buffer.set(value, length);
      length += value.length;
    }
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)));
    return input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function teamChange(body: Record<string, unknown> | null) {
  const { action, id, role, email } = body ?? {};
  if (action === "invite") {
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!validEmail(address) || /[<>,;:()"]/u.test(address) || !invitationRoles.some((item) => item === role)) return null;
    const token = randomBytes(32).toString("base64url");
    return { action, target: null, role: String(role), email: address,
      hash: createHash("sha256").update(token).digest("hex"), link: `${appOrigin}/invite#${token}` };
  }
  if (typeof id !== "string" || !workspaceIdFormat.test(id)) return null;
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
