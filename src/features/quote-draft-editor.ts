import { draftAccountHeader } from "../domain/draft-recovery";
import type { SavedDraft } from "../domain/quote-draft";
import { mutatePrivateTemplate, privateTemplateUrl } from "./private-template-client";
import { createDraftAutosave, DraftRequestError } from "./draft-autosave";

const draftUrl = (workspaceId: string, formId?: string) =>
  `/api/workspaces/${workspaceId}/draft${formId ? `?form=${encodeURIComponent(formId)}` : ""}`;

const deadline = () => AbortSignal.timeout(12_000);
async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  if (response.ok) return response.json();
  const body = await response.json().catch(() => null);
  const message = response.status < 500 && typeof body?.error === "string" ? body.error : fallback;
  throw new DraftRequestError(message, response.status, body?.code);
}

export async function writeDraft(workspaceId: string, draft: SavedDraft, formId?: string, actor?: string): Promise<SavedDraft> {
  const response = await fetch(draftUrl(workspaceId, formId), {
    method: "PUT", headers: { "Content-Type": "application/json", ...(actor && { [draftAccountHeader]: actor }) },
    body: JSON.stringify(draft), signal: deadline(),
  });
  return readResponse(response, "The draft couldn’t be saved. Try again.");
}

export function createDraftEditor(workspaceId: string, draft: SavedDraft | null, unavailable: boolean, formId?: string, templateId?: string, actor?: string) {
  const headers: HeadersInit = actor ? { [draftAccountHeader]: actor } : {};
  const editor = createDraftAutosave({
    draft, unavailable, retries: [1500, 3000],
    write: (next) => templateId
      ? mutatePrivateTemplate<SavedDraft>(workspaceId, { action: "edit", id: templateId, ...next }, { headers, signal: deadline() })
      : writeDraft(workspaceId, next, formId, actor),
    read: async () => {
      const response = await fetch(templateId ? `${privateTemplateUrl(workspaceId)}?template=${templateId}` : draftUrl(workspaceId, formId),
        { cache: "no-store", headers, signal: deadline() });
      return readResponse<SavedDraft | null>(response, "The saved draft couldn’t be loaded.");
    },
  });
  return {
    ...editor,
    async recoverCopy() {
      const snapshot = editor.pending();
      const id = editor.copyIdentifier();
      if (!actor || !id || !snapshot) throw new Error("The unsaved edits aren’t available to copy.");
      const response = await fetch(draftUrl(workspaceId) + "/recover", {
        method: "POST", headers: { "Content-Type": "application/json", [draftAccountHeader]: actor }, signal: deadline(),
        body: JSON.stringify({ kind: templateId ? "template" : "form", source: templateId ?? formId ?? workspaceId,
          id, revision: snapshot.revision, configuration: snapshot.configuration }),
      });
      const result = await readResponse<{ id: string }>(response, "The copy couldn’t be saved. Your edits are still here.");
      return { ...result, complete: editor.completeCopy(snapshot.configuration) };
    },
  };
}
