import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraftAutosave, DraftRequestError } from "../src/features/draft-autosave.ts";

test("retries the unconfirmed revision before saving newer edits", async () => {
  const initial = { configuration: { title: "Original" }, revision: 1 };
  const first = { title: "First edit" };
  const second = { title: "Newer edit" };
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
      return { ...draft, revision: draft.revision + 1 };
    },
    read: async () => initial,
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
