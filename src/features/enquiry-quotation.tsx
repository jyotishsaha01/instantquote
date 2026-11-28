"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import type { FormEvent } from "react";
import type { FormalQuotation, QuotationUsage } from "../domain/formal-quotation";
import { money } from "../domain/quote";
import type { WorkspaceEnquiry } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

type QuotationState = { quotation: FormalQuotation | null; usage: QuotationUsage };
const dateLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function IssuedQuotation({ quotation, url }: { quotation: FormalQuotation; url: string }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  async function download() {
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetch(url + "/pdf", { cache: "no-store" });
      if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.error ?? "The PDF could not be downloaded. Try again.");
      }
      if (response.headers.get("content-type") !== "application/pdf") throw new Error("Sign in again to download this PDF.");
      const href = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `quotation-${quotation.id}-r${quotation.revision}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (problem) {
      setDownloadError(problem instanceof Error ? problem.message : "The PDF could not be downloaded. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  return <section className="enquiry-inbox-details" aria-label="Issued quotation">
    {quotation.hasLogo && <img src={url + "?asset=logo"} alt="" width={56} height={56} className="rounded-lg object-contain" />}
    <div style={{ borderInlineStart: "3px solid " + quotation.brandColor, paddingInlineStart: 10 }}>
      <strong>{quotation.businessName}</strong>
      <h3>{quotation.title}</h3>
      {quotation.businessEmail && <p>{quotation.businessEmail}</p>}
    </div>
    <p><strong>Quotation reference</strong> · {quotation.id}</p>
    <p><strong>Prepared for</strong> · {quotation.customerName} · {quotation.customerEmail}</p>
    <p><strong>Issued</strong> · <time dateTime={quotation.issuedAt}>{formatWorkspaceTimestamp(quotation.issuedAt, quotation)}</time></p>
    <p><strong>Valid through</strong> · <time dateTime={quotation.validUntil}>{dateLabel.format(new Date(quotation.validUntil))}</time></p>
    <dl className="lead-answers">{quotation.lines.map((line, index) =>
      <div key={index}><dt>{line.label}</dt><dd>{money(line.cents, quotation.currency)}</dd></div>)}</dl>
    <p><strong>Total · {money(quotation.totalCents, quotation.currency)} {quotation.currency}</strong></p>
    {quotation.terms && <p className="whitespace-pre-wrap"><strong>Terms</strong><br />{quotation.terms}</p>}
    <div className="inline-actions"><button type="button" className="button button-primary" disabled={downloading}
      onClick={() => void download()}><Download size={15} /> {downloading ? "Preparing PDF…" : "Download PDF"}</button></div>
    {downloadError && <p className="notice error-notice" role="alert">{downloadError}</p>}
  </section>;
}

export function EnquiryQuotation({ workspaceId, enquiry }: { workspaceId: string; enquiry: WorkspaceEnquiry }) {
  const url = `/api/workspaces/${workspaceId}/enquiries/${enquiry.reference}/quotation`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<QuotationState>();
  const [validUntil, setValidUntil] = useState("");
  const [terms, setTerms] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setState(await response.json());
    } catch {
      setError("The quotation could not be loaded. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function issue(event: FormEvent) {
    event.preventDefault();
    if (!state || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validUntil, terms }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.usage) setState({ ...state, usage: result.usage });
        throw new Error(result.error ?? "The quotation could not be issued.");
      }
      setState({ ...state, quotation: result.quotation });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation could not be issued.");
    } finally {
      setBusy(false);
    }
  }

  const usage = state?.usage;
  const atLimit = Boolean(usage && usage.used >= usage.allowance);

  return <div className="space-y-3">
    <button type="button" className="button button-outline" aria-expanded={open} disabled={busy}
      onClick={() => open ? setOpen(false) : void load()}>
      {open ? "Hide quotation" : "Formal quotation"}
    </button>
    {open && <>
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {busy && !state && <p role="status">Loading quotation…</p>}
      {state?.quotation ? <IssuedQuotation quotation={state.quotation} url={url} /> :
        usage && <form className="space-y-3" onSubmit={issue}>
          <p>Review the saved estimate for {enquiry.name}. Issuing fixes the price and terms for this quotation.</p>
          <p><strong>{money(enquiry.totalCents, enquiry.currency)} {enquiry.currency}</strong></p>
          <p>{usage.used} of {usage.allowance} Free quotations used this month. Resets {dateLabel.format(new Date(usage.resetsAt))} at 00:00 UTC.</p>
          {atLimit && <p className="notice" role="status">The monthly Free limit has been reached. You can issue a new quotation after the reset.</p>}
          <label className="input-field"><span>Valid through</span>
            <input type="date" required value={validUntil} onChange={(event) => setValidUntil(event.target.value)} />
          </label>
          <label className="input-field"><span>Terms (optional)</span>
            <textarea rows={3} maxLength={2000} value={terms} onChange={(event) => setTerms(event.target.value)} />
          </label>
          <button type="submit" className="button button-primary" disabled={busy || atLimit}>
            {busy ? "Issuing…" : "Issue formal quotation"}
          </button>
        </form>}
      {error && !busy && <button type="button" className="button button-quiet" onClick={() => void load()}>Reload quotation</button>}
    </>}
  </div>;
}
