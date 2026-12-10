import "server-only";

import { createHmac } from "node:crypto";
import type { DraftRecoverySeal } from "../domain/draft-recovery";
import { privilegedKey } from "./supabase";

export function draftRecoverySeal(user: string, workspace: string, kind: "form" | "template", source: string): DraftRecoverySeal {
  const scope = [user, workspace, kind, source].join(":");
  const derive = (purpose: string) => createHmac("sha256", privilegedKey())
    .update(`instantquote-draft-recovery-v1:${purpose}:${scope}`).digest("base64url");
  return { namespace: derive("namespace").slice(0, 22), key: derive("encryption") };
}
