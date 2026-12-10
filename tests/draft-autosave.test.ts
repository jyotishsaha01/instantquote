import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraftAutosave, DraftRequestError } from "../src/features/draft-autosave.ts";

test("retries the unconfirmed revision before saving newer edits", async () => {
  const initial = { configuration: { title: "Original", pricing: { base: 0, minimum: 0 } }, revision: 1 };
  const first = { title: "First edit", pricing: { base: 5000, minimum: 1000 } };
  const second = { title: "Newer edit", pricing: { base: 6500, minimum: 1000 } };
  const requests: (typeof initial)[] = [];
  let release: () => void = () => {};
  const responseLost = new Promise<void>((resolve) => { release = resolve; });
  const editor = createDraftAutosave({
    draft: initial,
    write: async (draft) => {
      requests.push(draft);
      if (requests.length === 1) {
        await responseLost;
        throw new TypeError("response lost");
      }
      if (requests.length === 2) throw new DraftRequestError("The draft changed.", 409);
      return { ...draft, revision: draft.revision + 1 };
    },
    read: async () => ({ configuration: { pricing: { minimum: 1000, base: 5000 }, title: "First edit" }, revision: 2 }),
  });
  editor.replace(first);
  const saving = editor.flush();
  await Promise.resolve();
  editor.replace(second);
  release();
  assert.equal(await saving, false);
  assert.equal(editor.snapshot().configuration, second);
  assert.equal(await editor.flush(), true);
  assert.deepEqual(requests, [{ revision: 1, configuration: first },
    { revision: 1, configuration: first }, { revision: 2, configuration: second }]);
  assert.deepEqual(editor.snapshot(), { configuration: second, revision: 3, status: "saved" });
});

test("keeps edits after a conflict until the user reloads the saved revision", async () => {
  const configuration = { title: "Unsaved edit" };
  const latest = { configuration: { title: "Saved from another tab" }, revision: 2 };
  const editor = createDraftAutosave({
    draft: { configuration: { title: "Original" }, revision: 1 },
    write: async () => { throw new DraftRequestError("The draft changed.", 409); },
    read: async () => latest,
  });
  editor.replace(configuration);
  assert.equal(await editor.flush(), false);
  assert.equal(editor.snapshot().status, "conflict");
  assert.equal(editor.snapshot().configuration, configuration);
  assert.equal(await editor.loadLatest(), true);
  assert.deepEqual(editor.snapshot(), { ...latest, status: "saved" });
});

test("a fresh edit can recover from a rejected invalid draft", async () => {
  const editor = createDraftAutosave({
    draft: null,
    write: async ({ configuration, revision }: { configuration: string; revision: number }) => {
      if (configuration === "invalid") throw new DraftRequestError("Check the form.", 400);
      return { configuration, revision: revision + 1 };
    },
    read: async () => null,
  });
  editor.replace("invalid");
  assert.equal(await editor.flush(), false);
  editor.replace("valid");
  assert.equal(await editor.flush(), true);
  assert.deepEqual(editor.snapshot(), { configuration: "valid", revision: 1, status: "saved" });
});

test("debounces rapid edits, skips unchanged values and resumes on reconnect", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const sent: string[] = [];
  const editor = createDraftAutosave({
    draft: { configuration: "Original", revision: 1 },
    write: async ({ configuration, revision }) => {
      sent.push(configuration);
      return { configuration, revision: revision + 1 };
    },
    read: async () => null,
  });
  editor.replace("First edit");
  t.mock.timers.tick(1000);
  editor.replace("Final edit");
  t.mock.timers.tick(1399);
  assert.equal(sent.length, 0);
  t.mock.timers.tick(1);
  assert.equal(await editor.flush(), true);
  assert.deepEqual(sent, ["Final edit"]);
  editor.replace("Final edit");
  t.mock.timers.tick(1600);
  assert.deepEqual(sent, ["Final edit"]);
  editor.setOnline(false);
  editor.replace("Offline edit");
  t.mock.timers.tick(10_000);
  assert.equal(await editor.flush(), false);
  assert.equal(editor.snapshot().status, "offline");
  assert.equal(sent.length, 1);
  editor.setOnline(true);
  assert.equal(await editor.flush(), true);
  assert.deepEqual(sent, ["Final edit", "Offline edit"]);
});

test("retries transient failures twice and stops on authentication or policy errors", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const waitForTick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  for (const [type, expected, state] of [
    [new DraftRequestError("Unavailable", 503), 3, "error"],
    [new DraftRequestError("Sign in", 401), 1, "blocked"],
    [new DraftRequestError("Plan changed", 409, "policy-conflict"), 1, "error"],
  ] as const) {
    let count = 0;
    const editor = createDraftAutosave({
      draft: { configuration: "Original", revision: 1 }, retries: [1500, 3000],
      write: async () => { count++; throw type; }, read: async () => null,
    });
    editor.replace("Local edit");
    await editor.save();
    for (const ms of [1500, 3000, 15_000, 20_000]) {
      t.mock.timers.tick(ms);
      await waitForTick();
    }
    assert.equal(count, expected);
    assert.equal(editor.snapshot().status, state);
    assert.equal(editor.pending()?.configuration, "Local edit");
    editor.pause();
  }
});

test("a reloaded draft recognizes a confirmed lost response and protects newer server revisions", async () => {
  let writes = 0;
  const editor = createDraftAutosave({
    draft: { configuration: "Committed edit", revision: 2 },
    write: async ({ configuration, revision }) => {
      writes++;
      return { configuration, revision: revision + 1 };
    },
    read: async () => null,
  });
  assert.equal(editor.restore({ configuration: "Second edit", revision: 1, attempted: { configuration: "Committed edit", revision: 1 } }), true);
  assert.equal(editor.snapshot().revision, 2);
  assert.equal(await editor.flush(), true);
  assert.equal(writes, 1);
  assert.equal(editor.snapshot().revision, 3);

  assert.equal(editor.restore({ configuration: "Different offline edit", revision: 1 }), true);
  assert.equal(editor.snapshot().status, "conflict");
  assert.equal(await editor.flush(), false);
  assert.equal(writes, 1);
  const identifier = editor.copyIdentifier();
  assert.equal(editor.copyIdentifier(), identifier);
  assert.ok(identifier);
  assert.equal(editor.completeCopy("Different offline edit"), true);
  assert.equal(editor.snapshot().configuration, "Second edit");
});
