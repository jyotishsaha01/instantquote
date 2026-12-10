"use client";

import { useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import type { FormEvent } from "react";
import { defaultQuotationValidity, type BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation, QuotationUsage } from "../domain/formal-quotation";
import { money } from "../domain/quote";
import type { WorkspaceEnquiry } from "../domain/quote-enquiry";
import { IssuedQuotationDetails } from "./issued-quotation-details";
import { QuotationOutcomeEditor } from "./quotation-outcome";
import { QuotationRevisions } from "./quotation-revisions";
import { QuotationSharing } from "./quotation-sharing";
import { saveQuotationPdf } from "./quotation-file";

type QuotationState = { quotation: FormalQuotation | null; usage: QuotationUsage };
const dateLabel = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function IssuedQuotation({ quotation: initial, workspaceId }: { quotation: FormalQuotation; workspaceId: string }) {
  const [quotation, setQuotation] = useState(initial);
  const url = `/api/workspaces/${workspaceId}/quotations/${quotation.id}`;
  const revision = `revision=${quotation.revision}`;
  const [revised, setRevised] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  async function download() {
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetch(url + "/pdf?" + revision, { cache: "no-store" });
      await saveQuotationPdf(response, `quotation-${quotation.id}-r${quotation.revision}.pdf`);
    } catch (problem) {
      setDownloadError(problem instanceof Error ? problem.message : "The PDF could not be downloaded. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  return <section className="enquiry-inbox-details" aria-label="Issued quotation">
    <IssuedQuotationDetails quotation={quotation} logoSrc={quotation.hasLogo ? url + "?asset=logo&" + revision : undefined}
      coverSrc={quotation.hasCover ? url + "?asset=cover&" + revision : undefined} />
    <div className="inline-actions"><button type="button" className="button button-primary" disabled={downloading}
      onClick={() => void download()}><Download size={15} /> {downloading ? "Preparing PDF…" : "Download PDF"}</button></div>
    {downloadError && <p className="notice error-notice" role="alert">{downloadError}</p>}
    {revised && <p role="status">Revision {quotation.revision} issued. A new customer link can now be created.</p>}
    <QuotationSharing key={`sharing-${quotation.revision}`} workspaceId={workspaceId} url={url + "/share?" + revision} quotation={quotation} />
    <QuotationOutcomeEditor key={`outcome-${quotation.revision}`} workspaceId={workspaceId} quotation={quotation} />
    <QuotationRevisions key={`revisions-${quotation.revision}`} url={url} quotation={quotation}
      onIssued={(latest) => { setQuotation(latest); setRevised(true); }} />
  </section>;
}

export function EnquiryQuotation({ workspaceId, enquiry, defaults }: {
  workspaceId: string; enquiry: WorkspaceEnquiry; defaults: Pick<BusinessProfile, "info" | "timeZone">;
}) {
  const url = `/api/workspaces/${workspaceId}/enquiries/${enquiry.reference}/quotation`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<QuotationState>();
  const [validUntil, setValidUntil] = useState(() => defaultQuotationValidity(defaults.info.validityDays, defaults.timeZone));
  const [terms, setTerms] = useState(defaults.info.terms);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const result: QuotationState & { defaults?: { terms?: string; validUntil?: string } } = await response.json();
      setState(result);
      if (result.defaults?.terms !== undefined) setTerms(result.defaults.terms);
      if (result.defaults?.validUntil) setValidUntil(result.defaults.validUntil);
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

  if (enquiry.estimate && enquiry.estimate.outcome !== "exact") {
    return <p className="notice">Review this enquiry before preparing a <Link className="text-link" href="/app/quotations">manual quotation</Link>.</p>;
  }

  return <div className="space-y-3">
    <button type="button" className="button button-outline" aria-expanded={open} disabled={busy}
      onClick={() => open ? setOpen(false) : void load()}>
      {open ? "Hide quotation" : "Formal quotation"}
    </button>
    {open && <>
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {busy && !state && <p role="status">Loading quotation…</p>}
      {state?.quotation ? <IssuedQuotation key={state.quotation.revision} quotation={state.quotation} workspaceId={workspaceId} /> :
        usage && <form className="space-y-3" onSubmit={issue}>
          <p>Review the saved estimate for {enquiry.name}. Issuing fixes the price and terms for this quotation.</p>
          <p><strong>{money(enquiry.totalCents ?? 0, enquiry.currency)} {enquiry.currency}</strong></p>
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
