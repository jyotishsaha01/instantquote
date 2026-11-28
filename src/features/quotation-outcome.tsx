"use client";

import { useState, type FormEvent } from "react";
import type { FormalQuotation } from "../domain/formal-quotation";
import { isQuotationOutcome, quotationOutcomeLabels, type QuotationOutcome, type QuotationOutcomeState } from "../domain/quotation-outcome";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

export function QuotationOutcomeEditor({ workspaceId, quotation }: { workspaceId: string; quotation: FormalQuotation }) {
  const url = `/api/workspaces/${workspaceId}/quotations/${quotation.id}/outcome`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<QuotationOutcomeState>();
  const [draft, setDraft] = useState<QuotationOutcome>("open");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function request(input?: { status: QuotationOutcome; version: number; revision: number }) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, input ? {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      } : { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The quotation outcome is unavailable.");
      setState(result);
      setDraft(result.status);
      if (input) setNotice("Quotation outcome saved.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation outcome is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (state && !busy) void request({ status: draft, version: state.version, revision: quotation.revision });
  }

  return <div className="space-y-3">
    <button type="button" className="button button-outline" aria-expanded={open} disabled={busy}
      onClick={() => { setOpen(!open); if (!open) void request(); }}>Internal outcome{state && ` · ${quotationOutcomeLabels[state.status]}`}</button>
    {open && <>
      {busy && !state && <p role="status">Loading quotation outcome…</p>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {error && <button type="button" className="button button-quiet" disabled={busy} onClick={() => void request()}>Reload outcome</button>}
      {state && <>
        <form className="space-y-2" onSubmit={save}>
          <label className="input-field"><span>Quotation outcome</span>
            <select value={draft} disabled={busy} onChange={(event) => {
              if (isQuotationOutcome(event.target.value)) setDraft(event.target.value);
            }}>
              {Object.entries(quotationOutcomeLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
            </select>
          </label>
          <button className="button button-primary" disabled={busy}>Save outcome</button>
        </form>
        {notice && <p role="status">{notice}</p>}
        {state.history.length > 0 && <details>
          <summary>Outcome history</summary>
          <ol className="space-y-2 py-2">{state.history.map((entry) => <li key={entry.version}>
            <strong>{quotationOutcomeLabels[entry.previousStatus]} → {quotationOutcomeLabels[entry.status]}</strong>
            <p className="muted">Revision {entry.revision} · <time dateTime={entry.recordedAt}>
              {formatWorkspaceTimestamp(entry.recordedAt, quotation)}</time> · {entry.recordedByYou ? "You" : "Workspace teammate"}</p>
          </li>)}</ol>
        </details>}
      </>}
    </>}
  </div>;
}
