"use client";

import { useState, type FormEvent } from "react";
import { enquiryStatusLabels, enquiryStatuses, isEnquiryStatus, type EnquiryFollowUp, type EnquiryStatusEvent } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

export function EnquiryFollowUpEditor({ url, initial, timeSettings, onSaved }: {
  url: string; initial: EnquiryFollowUp; timeSettings: WorkspaceTimeSettings; onSaved: (value: EnquiryFollowUp) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<EnquiryStatusEvent[]>();

  async function readFollowUp() {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("The saved follow-up could not be loaded.");
    return await response.json() as { followUp: EnquiryFollowUp; history: EnquiryStatusEvent[] };
  }

  async function load(replaceDraft: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await readFollowUp();
      setHistory(result.history);
      if (replaceDraft) {
        setDraft(result.followUp);
        onSaved(result.followUp);
        setConflict(false);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The saved follow-up could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
      });
      const result = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        throw new Error(result.error ?? "The follow-up could not be saved.");
      }
      setDraft(result.followUp);
      onSaved(result.followUp);
      setNotice("Follow-up saved.");
      if (history) setHistory(undefined);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The follow-up could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-3" aria-label="Enquiry follow-up">
    <h3 className="font-semibold">Follow-up</h3>
    <form onSubmit={save} className="space-y-3">
      <label className="input-field"><span>Enquiry status</span>
        <select value={draft.status} disabled={busy} onChange={(event) => {
          const status = event.target.value;
          if (isEnquiryStatus(status)) setDraft({ ...draft, status });
        }}>
          {enquiryStatuses.map((status) => <option value={status} key={status}>{enquiryStatusLabels[status]}</option>)}
        </select>
      </label>
      <label className="input-field"><span>Internal notes</span>
        <textarea rows={3} maxLength={2000} value={draft.notes} disabled={busy}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="button button-primary" disabled={busy || conflict}>Save follow-up</button>
        <button type="button" className="button button-outline" disabled={busy}
          onClick={() => history ? setHistory(undefined) : void load(false)}>{history ? "Hide status history" : "Status history"}</button>
        {conflict && <button type="button" className="button button-outline" disabled={busy}
          onClick={() => void load(true)}>Reload saved follow-up</button>}
      </div>
    </form>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {history && <div className="space-y-2" aria-label="Recent status changes">
      {history.length ? <ol className="space-y-2">{history.map((entry) => <li key={entry.version}>
        <strong>{enquiryStatusLabels[entry.previousStatus]} → {enquiryStatusLabels[entry.status]}</strong>
        <p className="muted"><time dateTime={entry.changedAt}>{formatWorkspaceTimestamp(entry.changedAt, timeSettings)}</time>
          {" · "}{entry.changedByYou ? "You" : "Workspace teammate"}</p>
      </li>)}</ol> : <p className="muted">This enquiry has no recorded status changes yet.</p>}
    </div>}
  </section>;
}
