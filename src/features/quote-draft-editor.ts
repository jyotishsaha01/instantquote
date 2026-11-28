import type { DraftConfiguration, SavedDraft } from "../domain/quote-draft";

type Status = "idle" | "pending" | "saving" | "saved" | "error" | "conflict" | "unavailable" | "loading";
type DraftState = { configuration: DraftConfiguration | null; revision: number; status: Status; error?: string };

class DraftRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const draftUrl = (workspaceId: string, formId?: string) =>
  `/api/workspaces/${workspaceId}/draft${formId ? `?form=${encodeURIComponent(formId)}` : ""}`;

export async function writeDraft(workspaceId: string, draft: SavedDraft, formId?: string): Promise<SavedDraft> {
  const response = await fetch(draftUrl(workspaceId, formId), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft), keepalive: true,
  });
  if (response.ok) return response.json();
  const body = await response.json().catch(() => null);
  const message = response.status < 500 && typeof body?.error === "string" ? body.error : "The draft couldn’t be saved. Try again.";
  throw new DraftRequestError(message, response.status);
}

export function createDraftEditor(workspaceId: string, draft: SavedDraft | null, unavailable: boolean, formId?: string) {
  const initial: DraftState = {
    configuration: draft?.configuration ?? null, revision: draft?.revision ?? 0,
    status: unavailable ? "unavailable" : draft ? "saved" : "idle",
  };
  let state = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  function update(next: DraftState) {
    state = next;
    listeners.forEach((listen) => listen());
  }

  async function persist() {
    clearTimeout(timer);
    if (!state.configuration || (state.status !== "pending" && state.status !== "error")) return;
    const configuration = state.configuration;
    const revision = state.revision;
    update({ ...state, status: "saving", error: undefined });
    try {
      const confirmed = await writeDraft(workspaceId, { revision, configuration }, formId);
      if (state.configuration === configuration) update({ ...confirmed, status: "saved" });
      else {
        update({ ...state, revision: confirmed.revision, status: "pending" });
      }
    } catch (issue) {
      const conflict = issue instanceof DraftRequestError && issue.status === 409;
      update({ ...state, status: conflict ? "conflict" : "error",
        error: issue instanceof DraftRequestError ? issue.message : "The draft couldn’t be saved. Check your connection and retry." });
    }
  }

  function save(): Promise<void> {
    inFlight ??= persist().finally(() => {
      inFlight = undefined;
      if (state.status === "pending") void save();
    });
    return inFlight;
  }

  return {
    snapshot: () => state,
    serverSnapshot: () => initial,
    subscribe(listen: () => void) {
      listeners.add(listen);
      return () => { listeners.delete(listen); };
    },
    replace(configuration: DraftConfiguration) {
      if (state.status === "unavailable" || state.status === "loading") return;
      if (state.status === "saving" || state.status === "conflict") {
        update({ ...state, configuration });
        return;
      }
      update({ ...state, configuration, status: "pending", error: undefined });
      clearTimeout(timer);
      timer = setTimeout(save, 450);
    },
    save,
    async flush() {
      if (state.status === "error" || state.status === "pending") void save();
      while (inFlight) await inFlight;
      return state.status !== "error" && state.status !== "conflict";
    },
    async loadLatest() {
      if (!["conflict", "unavailable"].includes(state.status)) return;
      const previous = state;
      update({ ...state, status: "loading", error: undefined });
      try {
        const response = await fetch(draftUrl(workspaceId, formId), { cache: "no-store" });
        if (!response.ok) throw new Error();
        const latest = await response.json() as SavedDraft | null;
        update({ configuration: latest?.configuration ?? null, revision: latest?.revision ?? 0, status: latest ? "saved" : "idle" });
      } catch {
        update({ ...previous, error: "The saved draft couldn’t be loaded. Try again." });
      }
    },
  };
}
