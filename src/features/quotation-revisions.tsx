"use client";

import { History } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { FormalQuotation } from "../domain/formal-quotation";
import { manualQuotationTotal } from "../domain/manual-quotation";
import { quotationRevisionChange, quotationRevisionPricing, type QuotationRevisionEntry } from "../domain/quotation-revision";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { IssuedQuotationDetails } from "./issued-quotation-details";
import { saveQuotationPdf } from "./quotation-file";
import { QuotationPriceEditor, quotationPriceFields, readQuotationPriceFields, type QuotationPriceFields } from "./quotation-price-fields";

function RevisionEditor({ url, quotation, onIssued, close }: {
  url: string; quotation: FormalQuotation; onIssued: (quotation: FormalQuotation) => void; close: () => void;
}) {
  const [terms, setTerms] = useState(quotation.terms);
  const [validUntil, setValidUntil] = useState(quotation.validUntil);
  const [pricing, setPricing] = useState<QuotationPriceFields>();
  const [replacePricing, setReplacePricing] = useState(false);
  const [request, setRequest] = useState<{ key: string; body: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const price = replacePricing && pricing ? readQuotationPriceFields(pricing, quotation.currency) : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = quotationRevisionChange({ terms, validUntil, pricing: price });
    if (!fields || (replacePricing && !price)) {
      setError("Check the validity date, line items and amounts.");
      return;
    }
    setBusy(true);
    setError("");
    const body = JSON.stringify(fields);
    const requestId = request?.body === body ? request.key : crypto.randomUUID();
    setRequest({ key: requestId, body });
    try {
      const response = await fetch(url + "/revisions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: quotation.revision, requestId, ...fields }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The revision could not be issued.");
      onIssued(result.quotation);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The revision could not be issued.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="space-y-3" onSubmit={submit}>
    <fieldset className="space-y-3" disabled={busy}>
      <legend className="font-semibold">Revision {quotation.revision + 1}</legend>
      <p>Issuing this revision stops the previous customer link from working. You can share the new quotation after issuing.</p>
      <label className="input-field"><span>Valid through</span><input type="date" required value={validUntil}
        onChange={(event) => setValidUntil(event.target.value)} /></label>
      <label className="input-field"><span>Terms (optional)</span><textarea rows={3} maxLength={2000} value={terms}
        onChange={(event) => setTerms(event.target.value)} /></label>
      <label className="check-field"><input type="checkbox" checked={replacePricing} onChange={(event) => {
        setReplacePricing(event.target.checked);
        if (event.target.checked && !pricing) setPricing(quotationPriceFields(quotationRevisionPricing(quotation), quotation.currency));
      }} /> Revise line items, discount or tax</label>
      {replacePricing && pricing && <QuotationPriceEditor value={pricing} onChange={setPricing} />}
      <p><strong>Total · {replacePricing ? price ? money(manualQuotationTotal(price), quotation.currency) : "—"
        : money(quotation.totalCents, quotation.currency)} {quotation.currency}</strong></p>
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      <div className="inline-actions">
        <button type="submit" className="button button-primary">{busy ? "Issuing…" : "Issue revision"}</button>
        <button type="button" className="button button-quiet" onClick={close}>Cancel revision</button>
      </div>
    </fieldset>
  </form>;
}

export function QuotationRevisions({ url, quotation, onIssued }: {
  url: string; quotation: FormalQuotation; onIssued: (quotation: FormalQuotation) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<QuotationRevisionEntry[]>();
  const [next, setNext] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<FormalQuotation>();
  const [error, setError] = useState("");

  async function load(before?: number) {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + "/revisions" + (before ? "?before=" + before : ""), { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error();
      setHistory((prior) => before ? [...(prior ?? []), ...result.revisions] : result.revisions);
      setNext(result.next);
    } catch {
      setError("The revision history could not be loaded. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function view(revision: number, download = false) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + (download ? "/pdf" : "") + "?revision=" + revision, { cache: "no-store" });
      if (download) {
        await saveQuotationPdf(response, `quotation-${quotation.id}-r${revision}.pdf`);
      } else {
        if (!response.ok) throw new Error("This revision could not be opened.");
        setSelected((await response.json()).quotation);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This revision could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-3">
    <div className="inline-actions flex-wrap">
      {!editing && <button type="button" className="button button-outline" onClick={() => setEditing(true)}>Create revision</button>}
      <button type="button" className="button button-outline" aria-expanded={open} disabled={busy}
        onClick={() => { if (open) { setOpen(false); setSelected(undefined); } else void load(); }}>
        <History size={15} /> Revision history
      </button>
    </div>
    {editing && <RevisionEditor url={url} quotation={quotation} onIssued={onIssued} close={() => setEditing(false)} />}
    {open && <>
      {busy && <p role="status">Loading revision…</p>}
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      <ol className="space-y-2">{history?.map((entry, index) => <li key={entry.revision} className="flex flex-wrap items-center justify-between gap-3">
        <div><strong>Revision {entry.revision}{index === 0 ? " · Latest" : " · Superseded"}</strong>
          <p>{formatWorkspaceTimestamp(entry.issuedAt, quotation)}</p>
          {entry.acceptedAt && <p>Customer accepted · {formatWorkspaceTimestamp(entry.acceptedAt, quotation)}</p>}
        </div>
        {entry.revision !== quotation.revision && <button type="button" disabled={busy} className="button button-quiet"
          onClick={() => void view(entry.revision)}>View revision {entry.revision}</button>}
      </li>)}</ol>
      {next && <button type="button" disabled={busy} className="button button-quiet" onClick={() => void load(next)}>Older revisions</button>}
      {selected && <section className="enquiry-inbox-details" aria-label={`Quotation revision ${selected.revision}`}>
        <IssuedQuotationDetails quotation={selected} logoSrc={selected.hasLogo ? `${url}?asset=logo&revision=${selected.revision}` : undefined} />
        <button type="button" className="button button-outline" disabled={busy} onClick={() => void view(selected.revision, true)}>Download revision PDF</button>
      </section>}
    </>}
  </div>;
}
