type DraftStatus = "idle" | "pending" | "saving" | "saved" | "offline" | "error" | "conflict" | "blocked" | "unavailable" | "loading";
type DraftRevision<T> = { configuration: T; revision: number };
type DraftState<T> = { configuration: T | null; revision: number; status: DraftStatus; error?: string; signIn?: boolean };
export type PendingDraft<T> = DraftRevision<T> & { attempted?: DraftRevision<T>; copyId?: string };

export class DraftRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Drafts are JSON. Postgres may return object keys in a different order.
function canonicalDraft(value: unknown) {
  return JSON.stringify(value, (_, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
    : item);
}

function sameDraft<T>(left: T, right: T) {
  return left === right || canonicalDraft(left) === canonicalDraft(right);
}

export function hasUnsavedDraft(status?: DraftStatus) {
  return status === "pending" || status === "saving" || status === "offline" || status === "error" || status === "conflict" || status === "blocked";
}

const transient = (issue: DraftRequestError | null) => !issue || issue.status === 408 || issue.status === 429 || issue.status >= 500;
const stale = (issue: DraftRequestError | null) => issue?.status === 409 && !issue.code;

export function createDraftAutosave<T>({ draft, unavailable = false, write, read, debounce = 1400, retries = [] }: {
  draft: DraftRevision<T> | null;
  unavailable?: boolean;
  write: (draft: DraftRevision<T>) => Promise<DraftRevision<T>>;
  read: () => Promise<DraftRevision<T> | null>;
  debounce?: number;
  retries?: number[];
}) {
  const initial: DraftState<T> = {
    configuration: draft?.configuration ?? null, revision: draft?.revision ?? 0,
    status: unavailable ? "unavailable" : draft ? "saved" : "idle",
  };
  let state = initial;
  let confirmed = draft;
  let online = true;
  let paused = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  let unconfirmed: DraftRevision<T> | undefined;
  let copyId: string | undefined;
  let retryIndex = 0;
  let lastEdit = 0;
  const listeners = new Set<() => void>();

  function update(next: DraftState<T>) {
    state = next;
    listeners.forEach((listen) => listen());
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    if (online && !paused) timer = setTimeout(() => void save(), delay);
  }

  function acknowledge(attempted: DraftRevision<T>, saved: DraftRevision<T>) {
    confirmed = saved;
    unconfirmed = undefined;
    retryIndex = 0;
    update(state.configuration === attempted.configuration || sameDraft(state.configuration, saved.configuration) ? { ...saved, status: "saved" }
      : { ...state, revision: saved.revision, status: online ? "pending" : "offline", error: undefined });
  }

  async function persist() {
    clearTimeout(timer);
    if (!online || paused || state.configuration === null || (state.status !== "pending" && state.status !== "error")) return;
    const previousAttempt = unconfirmed;
    const attempted = previousAttempt ?? { revision: state.revision, configuration: state.configuration };
    unconfirmed = attempted;
    update({ ...state, status: "saving", error: undefined });
    try {
      acknowledge(attempted, await write(attempted));
    } catch (issue) {
      const response = issue instanceof DraftRequestError ? issue : null;
      let temporary = transient(response);
      if (stale(response) && previousAttempt === attempted) {
        try {
          const latest = await read();
          if (latest?.revision === attempted.revision + 1 && sameDraft(latest.configuration, attempted.configuration)) {
            acknowledge(attempted, latest);
            return;
          }
        } catch (readIssue) {
          const failedRead = readIssue instanceof DraftRequestError ? readIssue : null;
          if ([401, 403, 404].includes(failedRead?.status ?? 0)) {
            update({ ...state, status: "blocked", signIn: failedRead?.status === 401, error: failedRead?.message });
            return;
          }
          temporary = true;
        }
      }
      unconfirmed = temporary || previousAttempt ? attempted : undefined;
      if (response?.code !== "pricing-policy" && [401, 403, 404].includes(response?.status ?? 0)) {
        update({ ...state, status: "blocked", signIn: response?.status === 401,
          error: response?.status === 401 ? "Sign in again to continue saving." : "Saving is unavailable with your current access." });
        return;
      }
      if (!online && temporary) {
        update({ ...state, status: "offline", error: undefined });
        return;
      }
      update({ ...state, status: stale(response) && !temporary ? "conflict" : "error",
        error: response?.message ?? "The draft couldn’t be saved. Check your connection and retry." });
      if (temporary && retryIndex < retries.length) schedule(retries[retryIndex++]);
    }
  }

  function save(): Promise<void> {
    inFlight ??= Promise.resolve().then(persist).finally(() => {
      inFlight = undefined;
      if (state.status === "pending") schedule(Math.max(0, debounce - (Date.now() - lastEdit)));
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
    pending(): PendingDraft<T> | null {
      return hasUnsavedDraft(state.status) && state.configuration !== null
        ? { revision: state.revision, configuration: state.configuration, attempted: unconfirmed, copyId } : null;
    },
    restore(pending: PendingDraft<T>) {
      if (hasUnsavedDraft(state.status) || state.status === "loading" || state.status === "unavailable") return false;
      const current = confirmed?.revision ?? 0;
      const wasSaved = pending.attempted && current === pending.revision + 1 && confirmed
        && sameDraft(confirmed.configuration, pending.attempted.configuration);
      if ((current === pending.revision || wasSaved) && confirmed && sameDraft(confirmed.configuration, pending.configuration)) return true;
      const conflict = current !== pending.revision && !wasSaved;
      unconfirmed = !conflict && !wasSaved ? pending.attempted : undefined;
      copyId = pending.copyId;
      retryIndex = 0;
      lastEdit = Date.now();
      update({ configuration: pending.configuration, revision: conflict ? pending.revision : current, status: conflict ? "conflict" : online ? "pending" : "offline",
        ...(conflict && { error: "This draft has been updated since you edited it." }) });
      if (!conflict) schedule(debounce);
      return true;
    },
    copyIdentifier() {
      if (state.status !== "conflict") return undefined;
      if (!copyId) {
        copyId = crypto.randomUUID();
        update({ ...state });
      }
      return copyId;
    },
    setOnline(connected: boolean) {
      if (online === connected) return;
      online = connected;
      if (!connected && (state.status === "pending" || state.status === "saving" || state.status === "error" && Boolean(unconfirmed))) {
        clearTimeout(timer);
        update({ ...state, status: "offline" });
      } else if (connected && state.status === "offline") {
        retryIndex = 0;
        update({ ...state, status: "pending", error: undefined });
        schedule(inFlight ? debounce : 0);
      }
    },
    replace(configuration: T) {
      if (["unavailable", "loading", "blocked"].includes(state.status) || sameDraft(state.configuration, configuration)) return;
      lastEdit = Date.now();
      if (state.status === "saving" || state.status === "conflict" || inFlight) {
        // Keep the recovery operation tied to one immutable payload.
        copyId = undefined;
        update({ ...state, configuration });
        return;
      }
      retryIndex = 0;
      if (!unconfirmed && confirmed && sameDraft(confirmed.configuration, configuration)) {
        clearTimeout(timer);
        update({ ...confirmed, status: "saved" });
        return;
      }
      update({ ...state, configuration, status: online ? "pending" : "offline", error: undefined });
      schedule(debounce);
    },
    save() {
      retryIndex = 0;
      return save();
    },
    async flush() {
      while (inFlight || !paused && online && (state.status === "pending" || state.status === "error")) {
        await (inFlight ?? save());
        if (state.status === "error") break;
      }
      return !hasUnsavedDraft(state.status) && state.status !== "loading" && state.status !== "unavailable";
    },
    async loadLatest() {
      if (state.status !== "conflict" && state.status !== "unavailable") return false;
      const previous = state;
      update({ ...state, status: "loading", error: undefined });
      try {
        const latest = await read();
        confirmed = latest;
        unconfirmed = undefined;
        copyId = undefined;
        update({ configuration: latest?.configuration ?? null, revision: latest?.revision ?? 0, status: latest ? "saved" : "idle" });
        return true;
      } catch {
        update({ ...previous, error: "The saved draft couldn’t be loaded. Try again." });
        return false;
      }
    },
    completeCopy(configuration: T) {
      if (state.status !== "conflict" || state.configuration !== configuration) return false;
      unconfirmed = undefined;
      copyId = undefined;
      update(confirmed ? { ...confirmed, status: "saved" } : { configuration: null, revision: 0, status: "idle" });
      return true;
    },
    pause() { paused = true; clearTimeout(timer); },
    resume() { paused = false; if (state.status === "pending") schedule(debounce); },
  };
}
