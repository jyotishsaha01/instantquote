import "server-only";

import { draftConfiguration, type SavedDraft } from "../domain/quote-draft";
import { privilegedSupabase, type serverSupabase } from "./supabase";

export async function readQuoteDraft(supabase: Awaited<ReturnType<typeof serverSupabase>>, workspaceId: string, formId = workspaceId) {
  const { data, error } = await supabase.from("workspace_quote_drafts").select("configuration,revision")
    .eq("workspace_id", workspaceId).eq("form_id", formId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (!draftConfiguration(data.configuration)) throw new Error("Unsupported saved draft configuration.");
  return { configuration: data.configuration, revision: data.revision } as SavedDraft;
}

export function saveQuoteDraft(workspaceId: string, userId: string, draft: SavedDraft, formId = workspaceId, policyToken?: string) {
  return privilegedSupabase().rpc(policyToken ? "save_condition_quote_draft" : "save_quote_form_draft", {
    p_workspace_id: workspaceId, p_actor_id: userId, p_form_id: formId,
    p_revision: draft.revision, p_configuration: draft.configuration,
    ...(policyToken && { p_policy_token: policyToken }),
  });
}
