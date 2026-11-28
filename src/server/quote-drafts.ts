import "server-only";

import { draftConfiguration, type SavedDraft } from "../domain/quote-draft";
import { privilegedSupabase, type serverSupabase } from "./supabase";

export async function readQuoteDraft(supabase: Awaited<ReturnType<typeof serverSupabase>>, workspaceId: string) {
  const { data, error } = await supabase.from("workspace_quote_drafts").select("configuration,revision")
    .eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (!draftConfiguration(data.configuration)) throw new Error("Unsupported saved draft configuration.");
  return { configuration: data.configuration, revision: data.revision } as SavedDraft;
}

export function saveQuoteDraft(workspaceId: string, userId: string, draft: SavedDraft) {
  return privilegedSupabase().rpc("save_workspace_quote_draft", {
    p_workspace_id: workspaceId, p_actor_id: userId, p_revision: draft.revision, p_configuration: draft.configuration,
  });
}
