import type { DraftRecoverySeal } from "../domain/draft-recovery";
import { draftUpdate, type DraftConfiguration } from "../domain/quote-draft.ts";
import type { createDraftAutosave, PendingDraft } from "./draft-autosave.ts";

export const draftRecoveryLifetime = 24 * 60 * 60 * 1000;
const prefix = "instantquote.draft-recovery.v1.";
const capacity = 16;
const maximum = 400_000;
const maxClockSkew = 60_000;
const identifier = /^[a-f0-9-]{36}$/i;
const encoder = new TextEncoder();

type Pending = PendingDraft<DraftConfiguration>;
type Editor = ReturnType<typeof createDraftAutosave<DraftConfiguration>>;
type Entry = { id: string; at: number };
type View = { entries: Entry[]; protected: boolean };
type Envelope = { at: number; iv: string; encrypted: string };
const initial: View = { entries: [], protected: false };

function encode(value: ArrayBuffer | Uint8Array) {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function decode(value: string) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

function envelope(raw: string, now = Date.now()): Envelope | null {
  if (!raw || raw.length > maximum) return null;
  try {
    const { at, iv, encrypted } = JSON.parse(raw) as Envelope;
    return Number.isSafeInteger(at) && at <= now + maxClockSkew && at + draftRecoveryLifetime > now
      && typeof iv === "string" && /^[A-Za-z0-9+/]{16}$/.test(iv) && typeof encrypted === "string"
      ? { at, iv, encrypted } : null;
  } catch {
    return null;
  }
}
function pendingDraft(value: unknown): Pending | null {
  if (!value || typeof value !== "object") return null;
  const { configuration, revision, attempted, copyId } = value as Pending;
  const parsed = draftUpdate({ configuration, revision });
  const request = attempted === undefined ? undefined : draftUpdate(attempted);
  return parsed && (!attempted || request?.revision === revision)
    && (copyId === undefined || (typeof copyId === "string" && identifier.test(copyId)))
    ? { ...parsed, ...(request && { attempted: request }), copyId } : null;
}

export function createDraftRecovery(editor: Editor, seal: DraftRecoverySeal) {
  const scope = prefix + seal.namespace + ".";
  let view = initial;
  let own = "";
  let storage: Storage | undefined;
  let key: Promise<CryptoKey> | undefined;
  let active = false;
  let generation = 0;
  let protectedUntil = 0;
  let pendingWrite: Promise<boolean> | undefined;
  let latest = "";
  const listeners = new Set<() => void>();

  function update(next: View) {
    view = next;
    listeners.forEach((listener) => listener());
  }
  function storageKeys(store: Storage) {
    return Array.from({ length: store.length }, (_, index) => store.key(index)).filter((id): id is string => Boolean(id?.startsWith(prefix)));
  }
  async function open(id: string, raw: string) {
    const packet = envelope(raw);
    if (!packet || !key) return null;
    try {
      const decoded = await crypto.subtle.decrypt({
        name: "AES-GCM", iv: decode(packet.iv), additionalData: encoder.encode(id + ":" + packet.at),
      }, await key, decode(packet.encrypted));
      return pendingDraft(JSON.parse(new TextDecoder().decode(decoded)));
    } catch {
      // An unreadable record may belong to another scope or a retired key.
      return null;
    }
  }
  async function scan() {
    const store = storage;
    if (!store || !active) return;
    const sources = storageKeys(store).filter((id) => id.startsWith(scope) && id !== own);
    const entries = await Promise.all(sources.map(async (id) => {
      const raw = store.getItem(id);
      if (!raw) return null;
      const packet = envelope(raw);
      return packet && await open(id, raw) ? { id, at: packet.at } : null;
    }));
    if (active && store === storage) update({ ...view, entries: entries.filter((entry): entry is Entry => Boolean(entry)).sort((a, b) => b.at - a.at) });
  }
  const hasCheckpoint = () => view.protected && Date.now() < protectedUntil;
  function change() {
    const store = storage;
    const pending = editor.pending();
    if (!store || !key) return;
    if (!pending && editor.snapshot().status === "loading") return;
    const data = pending ? JSON.stringify(pending) : "";
    if (latest === data && (hasCheckpoint() || pendingWrite)) return;
    latest = data;
    const version = ++generation;
    if (!pending) {
      try { store.removeItem(own); } catch { /* The record will expire. */ }
      protectedUntil = 0;
      update({ ...view, protected: false });
      return;
    }
    update({ ...view, protected: false });
    const at = Date.now();
    const id = own;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const task = key.then(async (secret) => {
      const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(id + ":" + at) },
        secret, encoder.encode(data));
      if (version !== generation) return false;
      const record = JSON.stringify({ at, iv: encode(iv), encrypted: encode(encrypted) });
      if (record.length > maximum || !store.getItem(id) && storageKeys(store).length >= capacity) return false;
      store.setItem(id, record);
      protectedUntil = at + draftRecoveryLifetime;
      update({ ...view, protected: true });
      return true;
    }).catch(() => false);
    pendingWrite = task;
    void task.finally(() => { if (pendingWrite === task) pendingWrite = undefined; });
  }

  async function checkpoint() {
    try { change(); } catch { return false; }
    while (pendingWrite) await pendingWrite;
    return !editor.pending() || hasCheckpoint();
  }
  return {
    checkpoint, hasCheckpoint,
    snapshot: () => view,
    serverSnapshot: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    connect(store: Storage) {
      active = true;
      storage = store;
      own ||= scope + crypto.randomUUID();
      key = crypto.subtle.importKey("raw", decode(seal.key), "AES-GCM", false, ["encrypt", "decrypt"]);
      for (const name of storageKeys(store)) {
        const record = store.getItem(name);
        if (record && !envelope(record)) store.removeItem(name);
      }
      const unsubscribe = editor.subscribe(() => {
        try { change(); } catch { update({ ...view, protected: false }); }
      });
      void scan().catch(() => {});
      change();
      return () => {
        active = false;
        unsubscribe();
      };
    },
    refresh: () => {
      void scan().catch(() => {});
      if (view.protected && !hasCheckpoint()) void checkpoint();
    },
    async recover(id: string) {
      const store = storage;
      const raw = id.startsWith(scope) ? store?.getItem(id) : null;
      if (!store || !raw || !active) return false;
      const snapshot = await open(id, raw);
      if (!snapshot || !active || !editor.restore(snapshot)) return false;
      if (await checkpoint() && store.getItem(id) === raw) store.removeItem(id);
      await scan();
      return true;
    },
    discard(id: string) {
      if (id.startsWith(scope)) {
        try { storage?.removeItem(id); } catch { return false; }
      }
      void scan().catch(() => {});
      return true;
    },
  };
}
