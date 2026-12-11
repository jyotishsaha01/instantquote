"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { issuedQuotationStatus, quotationStatusLabels, type FormalQuotation, type QuotationStatus } from "../domain/formal-quotation";
import { QuotationDocument } from "./quotation-document";
import { QuotationOutcomeEditor } from "./quotation-outcome";
import { QuotationRevisions } from "./quotation-revisions";
import { QuotationSharing } from "./quotation-sharing";
import { saveQuotationPdf } from "./quotation-file";

export function IssuedQuotation({ quotation, workspaceId, onRevision, working }: {
  quotation: FormalQuotation; workspaceId: string; onRevision: () => void; working: boolean;
}) {
  const url = `/api/workspaces/${workspaceId}/quotations/${quotation.id}`;
  const revision = `revision=${quotation.revision}`;
  const [status, setStatus] = useState<QuotationStatus>(() => issuedQuotationStatus({ ...quotation, acceptedAt: null, latest: true }));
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

  return <section className="quotation-issued" aria-label="Issued quotation">
    <div className="quotation-state-toolbar"><div><h2>{quotationStatusLabels[status]} quotation</h2><p>Version {quotation.revision}</p></div>
      <button type="button" className="button button-primary" disabled={working} onClick={onRevision}>Create revised quotation</button></div>
    <QuotationDocument quotation={quotation} status={status} logo={quotation.hasLogo ? url + "?asset=logo&" + revision : undefined} />
    <QuotationRevisions quotation={quotation} url={url} onStatus={setStatus} disabled={working} />
    <details className="panel quotation-other-actions"><summary>Sharing, PDF and business outcome</summary>
      <button type="button" className="button button-outline" disabled={downloading}
        onClick={() => void download()}><Download size={15} /> {downloading ? "Preparing PDF…" : "Download PDF"}</button>
      {downloadError && <p className="notice error-notice" role="alert">{downloadError}</p>}
      <QuotationSharing workspaceId={workspaceId} url={url + "/share?" + revision} quotation={quotation} />
      <QuotationOutcomeEditor workspaceId={workspaceId} quotation={quotation} />
    </details>
  </section>;
}
