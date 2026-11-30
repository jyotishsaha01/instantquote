type DraftStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict" | "unavailable" | "loading";
type DraftRevision<T> = { configuration: T; revision: number };
type DraftState<T> = { configuration: T | null; revision: number; status: DraftStatus; error?: string };

export class DraftRequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Drafts are JSON. Postgres may return object keys in a different order.
function canonicalDraft(value: unknown) {
  return JSON.stringify(value, (_, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
    : item);
}

export function hasUnsavedDraft(status?: DraftStatus) {
  return status === "pending" || status === "saving" || status === "error" || status === "conflict";
}

export function createDraftAutosave<T>({ draft, unavailable = false, write, read }: {
  draft: DraftRevision<T> | null;
  unavailable?: boolean;
  write: (draft: DraftRevision<T>) => Promise<DraftRevision<T>>;
  read: () => Promise<DraftRevision<T> | null>;
}) {
  const initial: DraftState<T> = {
    configuration: draft?.configuration ?? null, revision: draft?.revision ?? 0,
    status: unavailable ? "unavailable" : draft ? "saved" : "idle",
  };
  let state = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  let unconfirmed: DraftRevision<T> | undefined;
  const listeners = new Set<() => void>();

  function update(next: DraftState<T>) {
    state = next;
    listeners.forEach((listen) => listen());
  }

  function acknowledge(attempted: DraftRevision<T>, saved: DraftRevision<T>) {
    unconfirmed = undefined;
    update(state.configuration === attempted.configuration ? { ...saved, status: "saved" }
      : { ...state, revision: saved.revision, status: "pending" });
  }

  async function persist() {
    clearTimeout(timer);
    if (state.configuration === null || (state.status !== "pending" && state.status !== "error")) return;
    // Retry the exact request whose outcome is unknown before sending any newer edits.
    const attempted = unconfirmed ?? { revision: state.revision, configuration: state.configuration };
    update({ ...state, status: "saving", error: undefined });
    try {
      acknowledge(attempted, await write(attempted));
    } catch (issue) {
      const response = issue instanceof DraftRequestError ? issue : null;
      if (response?.status === 409 && unconfirmed === attempted) {
        let latest: DraftRevision<T> | null;
        try {
          latest = await read();
        } catch {
          update({ ...state, status: "error", error: "The saved draft couldn’t be confirmed. Check your connection and retry." });
          return;
        }
        if (latest?.revision === attempted.revision + 1
          && canonicalDraft(latest.configuration) === canonicalDraft(attempted.configuration)) {
          acknowledge(attempted, latest);
          return;
        }
      }
      unconfirmed = !response || response.status >= 500 ? attempted : undefined;
      update({ ...state, status: response?.status === 409 || response?.status === 404 ? "conflict" : "error",
        error: response?.message ?? "The draft couldn’t be saved. Check your connection and retry." });
    }
  }

  function save(): Promise<void> {
    inFlight ??= Promise.resolve().then(persist).finally(() => {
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
    replace(configuration: T) {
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
      return !hasUnsavedDraft(state.status) && state.status !== "loading";
    },
    async loadLatest() {
      if (state.status !== "conflict" && state.status !== "unavailable") return false;
      const previous = state;
      update({ ...state, status: "loading", error: undefined });
      try {
        const latest = await read();
        unconfirmed = undefined;
        update({ configuration: latest?.configuration ?? null, revision: latest?.revision ?? 0, status: latest ? "saved" : "idle" });
        return true;
      } catch {
        update({ ...previous, error: "The saved draft couldn’t be loaded. Try again." });
        return false;
      }
    },
  };
}
