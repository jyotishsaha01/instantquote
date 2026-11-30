"use client";

import { useState, useSyncExternalStore } from "react";
import { useWorkspaceContext } from "./workspace";
import { hasUnsavedDraft } from "./draft-autosave";

export function DraftRecoveryControls({ privateTemplate, resetHistory }: { privateTemplate: boolean; resetHistory: () => void }) {
  const { draftEditor, recovery, prepareDraftExit } = useWorkspaceContext();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const saved = useSyncExternalStore(draftEditor!.subscribe, draftEditor!.snapshot, draftEditor!.serverSnapshot);
  const local = useSyncExternalStore(recovery?.subscribe ?? emptySubscription, recovery?.snapshot ?? noRecovery, recovery?.serverSnapshot ?? noRecovery);
  const { status } = saved;

  async function restore(id: string) {
    setBusy(true);
    try {
      if (await recovery?.recover(id)) {
        resetHistory();
        setMessage("Unsaved edits restored on this device.");
      } else setMessage("These edits couldn’t be restored. Resolve the current draft first or reload the editor.");
    } catch {
      setMessage("These edits couldn’t be restored. They may still be available on this device.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    setBusy(true);
    setMessage("");
    try {
      draftEditor!.copyIdentifier();
      await recovery?.checkpoint();
      const result = await draftEditor!.recoverCopy();
      if (result.complete) window.location.assign(`/app/builder?form=${result.id}`);
      else setMessage("A separate draft was saved. Your newer edits are still here.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The separate draft couldn’t be saved. Your edits are still here.");
    } finally {
      setBusy(false);
    }
  }

  const offline = status === "offline";
  const indicator = {
    idle: "Changes save automatically.", pending: "Unsaved changes", saving: "Saving…",
    saved: privateTemplate ? "Template saved." : "Draft saved.",
    offline: local?.protected ? "Offline. Edits are kept on this device." : "Offline. Unsaved edits are open in this tab.",
    error: "Save failed.", conflict: "This draft has newer saved changes.",
    blocked: "Saving is unavailable.", unavailable: "The saved draft couldn’t be loaded.", loading: "Loading saved draft…",
  }[status];

  return <div className="space-y-2">
    <p className="draft-status" role="status">{indicator} {message}</p>
    {(status === "error" || status === "conflict" || status === "blocked" || status === "unavailable") && <div className="notice error-notice space-y-2">
      {status !== "unavailable" && <p>{status === "conflict"
        ? "Open the latest saved draft or keep your edits in a separate draft." : saved.error}</p>}
      {status !== "unavailable" && <p>{local?.protected ? "Your edits are kept on this device." : "Your edits are still open in this tab."}</p>}
      <div className="inline-actions flex-wrap">
        {status === "error" && <button type="button" className="button button-outline" onClick={() => void draftEditor!.save()}>Retry save</button>}
        {status === "conflict" && <button type="button" className="button button-primary" disabled={busy} onClick={() => void copy()}>
          {busy ? "Saving copy…" : "Save edits as a separate draft"}
        </button>}
        {(status === "conflict" || status === "unavailable") && <button type="button" className="button button-outline" disabled={busy} onClick={async () => {
          if (status === "conflict" && !window.confirm("Discard your unsaved edits and open the latest saved draft?")) return;
          if (await draftEditor!.loadLatest()) { resetHistory(); setMessage(""); }
        }}>{status === "conflict" ? "Open latest saved draft" : "Retry loading"}</button>}
        {status === "blocked" && saved.signIn && <button type="button" className="button button-outline" onClick={async () => {
          if (await prepareDraftExit?.() || window.confirm("Sign in again and leave without saving your latest edits?"))
            window.location.assign("/login?next=" + encodeURIComponent(location.pathname + location.search));
        }}>Sign in again</button>}
      </div>
    </div>}
    {offline && !local?.protected && <p className="notice">Keep this tab open to avoid losing edits.</p>}
    {local && local.entries.length > 0 && <section className="notice space-y-2" aria-label="Unsaved draft recovery">
      <p><strong>Unsaved edits found on this device</strong></p>
      <p>Recovery copies are available for up to 24 hours.</p>
      <ul className="space-y-2">
        {local.entries.map(({ id, at }) => <li key={id} className="inline-actions flex-wrap">
          <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString()}</time>
          <button type="button" className="button button-outline" disabled={busy || hasUnsavedDraft(status) || status === "loading" || status === "unavailable"}
            onClick={() => void restore(id)}>Restore edits</button>
          <button type="button" className="text-link" disabled={busy} onClick={() => {
            if (window.confirm("Discard this recovery copy?")) recovery?.discard(id);
          }}>Discard</button>
        </li>)}
      </ul>
    </section>}
  </div>;
}

const emptySubscription = () => () => undefined;
const noRecovery = () => undefined;
