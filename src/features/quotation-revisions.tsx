"use client";

import { FileText, History } from "lucide-react";
import { useEffect, useState } from "react";
import { quotationStatusLabels, type FormalQuotation, type QuotationStatus } from "../domain/formal-quotation";
import type { QuotationRevisionEntry } from "../domain/quotation-revision";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { QuotationDocument } from "./quotation-document";

export function QuotationRevisions({ url, quotation, onStatus, disabled }: {
  url: string; quotation: Pick<FormalQuotation,"revision" | "locale" | "timeZone">; onStatus?: (status: QuotationStatus) => void; disabled?: boolean;
}) {
  const [history, setHistory] = useState<QuotationRevisionEntry[]>();
  const [cursor, setCursor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<{ quotation: FormalQuotation; status: QuotationStatus }>();
  const [error, setError] = useState("");

  async function load(before?: number, signal?: AbortSignal) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + "/revisions" + (before ? "?before=" + before : ""), { cache: "no-store", signal });
      if (!response.ok) throw new Error();
      const result: { revisions: QuotationRevisionEntry[]; next: number | null } = await response.json();
      if (signal?.aborted) return;
      setHistory((prior) => before ? [...(prior ?? []), ...result.revisions] : result.revisions);
      setCursor(result.next);
      const entry = result.revisions.find(({ revision }) => revision === quotation.revision);
      if (entry) onStatus?.(entry.status);
    } catch {
      if (!signal?.aborted) setError("Version history couldn’t be loaded. Try again.");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [url, quotation.revision]);

  async function view(entry: QuotationRevisionEntry) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + "?revision=" + entry.revision, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const result = await response.json();
      setSelected({ quotation: result.quotation, status: entry.status });
    } catch {
      setError("This version couldn’t be opened. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel quotation-history" aria-label="Version history">
    <h2><History size={19} aria-hidden="true" /> Version history</h2>
    {busy && <p role="status">Loading versions…</p>}
    {error && <p className="notice error-notice" role="alert">{error} <button type="button" className="text-link" onClick={() => void load()}>Retry</button></p>}
    <ol>{history?.map((entry) => <li key={entry.revision}>
      <span className="enquiry-mark"><FileText size={17} aria-hidden="true" /></span>
      <div><strong>Version {entry.revision}</strong><p>{quotationStatusLabels[entry.status]} · {formatWorkspaceTimestamp(entry.issuedAt, quotation)}</p>
        {entry.acceptedAt && <p>Accepted {formatWorkspaceTimestamp(entry.acceptedAt, quotation)}</p>}</div>
      <strong>{money(entry.totalCents, entry.currency, quotation.locale)}</strong>
      <button type="button" className="text-link" disabled={disabled || busy}
        onClick={() => void view(entry)}>View<span className="sr-only"> version {entry.revision}</span></button>
    </li>)}</ol>
    {cursor && <button type="button" disabled={disabled || busy} className="button button-outline" onClick={() => void load(cursor)}>Earlier versions</button>}
    {selected && <div className="quotation-historical">
      <button type="button" className="text-link" onClick={() => setSelected(undefined)}>Close version {selected.quotation.revision}</button>
      <QuotationDocument quotation={selected.quotation} status={selected.status}
        logo={selected.quotation.hasLogo ? `${url}?asset=logo&revision=${selected.quotation.revision}` : undefined} />
      <a className="button button-outline" href={`${url}/pdf?revision=${selected.quotation.revision}`} download>Download version PDF</a>
    </div>}
  </section>;
}
