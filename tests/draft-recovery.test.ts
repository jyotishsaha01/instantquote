import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import type { DraftConfiguration } from "../src/domain/quote-draft.ts";
import { createDraftAutosave } from "../src/features/draft-autosave.ts";
import { createDraftRecovery, draftRecoveryLifetime } from "../src/features/draft-recovery.ts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return { get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null,
    clear: () => data.clear(), getItem: (id) => data.get(id) ?? null, setItem: (id, value) => { data.set(id, value); },
    removeItem: (id) => { data.delete(id); } };
}
const initial: DraftConfiguration = { schemaVersion: 1, industry: "custom", title: "Saved draft", currencyOverride: "USD", fields: [],
  pricing: { base: 0, minimum: 0, discount: 0, surcharge: 0 } };
const secret = () => randomBytes(32).toString("base64url");
const setup = (revision = 1) => createDraftAutosave({
  draft: { configuration: initial, revision },
  write: async ({ configuration, revision: current }) => ({ configuration, revision: current + 1 }),
  read: async () => ({ configuration: initial, revision }),
});
async function scan(recovery: ReturnType<typeof createDraftRecovery>) {
  await new Promise<void>((resolve) => {
    const off = recovery.subscribe(() => { off(); resolve(); });
    recovery.refresh();
  });
}

test("encrypts pending edits, isolates scopes and restores after a closed editor", async () => {
  const store = memoryStorage();
  const seal = { namespace: "owner-workspace-form", key: secret() };
  const first = setup();
  const recovery = createDraftRecovery(first, seal);
  const close = recovery.connect(store);
  const draft = { ...initial, title: "Confidential unsaved edit" };
  first.setOnline(false);
  first.replace(draft);
  assert.equal(await recovery.checkpoint(), true);
  const id = store.key(0)!;
  const raw = store.getItem(id)!;
  assert.match(raw, /encrypted/);
  assert.doesNotMatch(raw, /Confidential unsaved edit|configuration|revision/);
  close();

  for (const other of [{ namespace: "other-workspace", key: seal.key }, { namespace: seal.namespace, key: secret() }]) {
    const foreign = createDraftRecovery(setup(), other);
    const disconnect = foreign.connect(store);
    await scan(foreign);
    assert.deepEqual(foreign.snapshot().entries, []);
    assert.equal(await foreign.recover(id), false);
    disconnect();
  }

  const second = setup();
  const reopened = createDraftRecovery(second, seal);
  const disconnect = reopened.connect(store);
  await scan(reopened);
  assert.equal(reopened.snapshot().entries.length, 1);
  assert.equal(await reopened.recover(id), true);
  assert.equal(second.snapshot().configuration?.title, draft.title);
  assert.equal(second.snapshot().status, "pending");
  assert.equal(await second.flush(), true);
  assert.equal(store.length, 0);
  disconnect();
});

test("rejects altered ciphertext and expires saved device copies", async () => {
  const store = memoryStorage();
  const seal = { namespace: "same-workspace", key: secret() };
  const first = setup();
  const recovery = createDraftRecovery(first, seal);
  const disconnect = recovery.connect(store);
  first.setOnline(false);
  first.replace({ ...initial, title: "Temporary edit" });
  assert.equal(await recovery.checkpoint(), true);
  disconnect();

  const id = store.key(0)!;
  const raw = JSON.parse(store.getItem(id)!);
  const encrypted = (raw.encrypted.startsWith("A") ? "B" : "A") + raw.encrypted.slice(1);
  store.setItem(id, JSON.stringify({ ...raw, encrypted }));
  const reopened = createDraftRecovery(setup(2), seal);
  const close = reopened.connect(store);
  assert.equal(await reopened.recover(id), false);
  close();
  store.setItem(id, JSON.stringify({ ...raw, at: Date.now() - draftRecoveryLifetime - 1 }));
  const final = createDraftRecovery(setup(2), seal);
  const done = final.connect(store);
  assert.equal(store.length, 0);
  done();
});
