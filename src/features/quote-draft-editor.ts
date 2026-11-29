import type { SavedDraft } from "../domain/quote-draft";
import { createDraftAutosave, DraftRequestError } from "./draft-autosave";

const draftUrl = (workspaceId: string, formId?: string) =>
  `/api/workspaces/${workspaceId}/draft${formId ? `?form=${encodeURIComponent(formId)}` : ""}`;

export async function writeDraft(workspaceId: string, draft: SavedDraft, formId?: string): Promise<SavedDraft> {
  const response = await fetch(draftUrl(workspaceId, formId), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
  });
  if (response.ok) return response.json();
  const body = await response.json().catch(() => null);
  const message = response.status < 500 && typeof body?.error === "string" ? body.error : "The draft couldn’t be saved. Try again.";
  throw new DraftRequestError(message, response.status);
}

export function createDraftEditor(workspaceId: string, draft: SavedDraft | null, unavailable: boolean, formId?: string) {
  return createDraftAutosave({
    draft, unavailable,
    write: (next) => writeDraft(workspaceId, next, formId),
    read: async () => {
      const response = await fetch(draftUrl(workspaceId, formId), { cache: "no-store" });
      if (!response.ok) throw new Error();
      return await response.json() as SavedDraft | null;
    },
  });
}
