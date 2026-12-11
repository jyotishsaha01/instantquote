"use client";

import { useState, type ReactNode } from "react";
import { enquiryStatusLabels, enquiryStatuses, isEnquiryStatus, type EnquiryFollowUp, type EnquiryStatus, type EnquiryStatusEvent } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

type FollowUpAction = "status" | "notes" | "history";

export function EnquiryFollowUpEditor({ url, initial, timeSettings, onSaved, children }: {
  url: string; initial: EnquiryFollowUp; timeSettings: WorkspaceTimeSettings; onSaved: (value: EnquiryFollowUp) => void;
  children: (fields: { status: ReactNode; notes: ReactNode }) => ReactNode;
}) {
  const [saved, setSaved] = useState(initial);
  const [notes, setNotes] = useState(initial.notes);
  const [pendingStatus, setPendingStatus] = useState<EnquiryStatus>();
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<FollowUpAction>();
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<EnquiryStatusEvent[]>();

  async function load(replaceSaved: boolean, target: FollowUpAction) {
    setBusy(true);
    setAction(target);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("The saved follow-up could not be loaded.");
      const result: { followUp: EnquiryFollowUp; history: EnquiryStatusEvent[] } = await response.json();
      if (replaceSaved) {
        if (notes === saved.notes) setNotes(result.followUp.notes);
        setSaved(result.followUp);
        onSaved(result.followUp);
        setConflict(false);
        setNotice("Latest follow-up loaded.");
      } else {
        setHistory(result.history);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The saved follow-up could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function save(update: EnquiryFollowUp, target: "status" | "notes") {
    if (busy || conflict) return;
    setBusy(true);
    setAction(target);
    setError("");
    setNotice("");
    if (target === "status") setPendingStatus(update.status);
    try {
      const response = await fetch(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
      });
      const result = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        throw new Error(result.error ?? "The follow-up could not be saved.");
      }
      setSaved(result.followUp);
      if (target === "notes") setNotes(result.followUp.notes);
      onSaved(result.followUp);
      setNotice(target === "status" ? "Status saved." : "Note saved.");
      setHistory(undefined);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The follow-up could not be saved.");
    } finally {
      setPendingStatus(undefined);
      setBusy(false);
    }
  }

  function feedback(target: FollowUpAction) {
    if (action !== target) return null;
    return <>
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {conflict && <button type="button" className="button button-outline" disabled={busy}
        onClick={() => void load(true, target)}>Reload saved follow-up</button>}
      <p role="status" className="muted">{busy && notice === "" ? "Working…" : notice}</p>
    </>;
  }

  return children({
    status: <div className="enquiry-status-control">
      <label className="input-field"><span>Enquiry status</span>
        <select value={pendingStatus ?? saved.status} disabled={busy || conflict} onChange={(event) => {
          const status = event.target.value;
          if (isEnquiryStatus(status) && status !== saved.status) void save({ ...saved, status }, "status");
        }}>
          {enquiryStatuses.map((status) => <option value={status} key={status}>{enquiryStatusLabels[status]}</option>)}
        </select>
      </label>
      {feedback("status")}
    </div>,
    notes: <section className="panel enquiry-detail-panel" aria-label="Enquiry follow-up">
      <h2>Private business notes</h2>
      <form onSubmit={(event) => { event.preventDefault(); void save({ ...saved, notes }, "notes"); }} className="space-y-3">
        <label className="input-field">
          <textarea aria-label="Private business notes" rows={3} maxLength={2000} value={notes} disabled={busy}
            onChange={(event) => setNotes(event.target.value)} />
        </label>
        <p className="muted">Only your workspace team can see these notes.</p>
        <div className="flex flex-wrap gap-2">
          <button className="button button-primary" disabled={busy || conflict}>Save note</button>
          <button type="button" className="button button-quiet" disabled={busy}
            onClick={() => history ? setHistory(undefined) : void load(false, "history")}>{history ? "Hide status history" : "Status history"}</button>
        </div>
      </form>
      {feedback("notes")}
      {feedback("history")}
      {history && <div className="space-y-2" aria-label="Recent status changes">
        {history.length ? <ol className="space-y-2">{history.map((entry) => <li key={entry.version}>
          <strong>{enquiryStatusLabels[entry.previousStatus]} → {enquiryStatusLabels[entry.status]}</strong>
          <p className="muted"><time dateTime={entry.changedAt}>{formatWorkspaceTimestamp(entry.changedAt, timeSettings)}</time>
            {" · "}{entry.changedByYou ? "You" : "Workspace teammate"}</p>
        </li>)}</ol> : <p className="muted">This enquiry has no recorded status changes yet.</p>}
      </div>}
    </section>,
  });
}
