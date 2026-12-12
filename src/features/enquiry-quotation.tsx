"use client";

import { useState } from "react";
import { issuedQuotationStatus, quotationStatusLabels, type FormalQuotation, type QuotationStatus } from "../domain/formal-quotation";
import { QuotationDocument } from "./quotation-document";
import { QuotationOutcomeEditor } from "./quotation-outcome";
import { QuotationRevisions } from "./quotation-revisions";
import { QuotationSharing } from "./quotation-sharing";
import { QuotationPdfPanel } from "./quotation-pdf-panel";

export function IssuedQuotation({ quotation, workspaceId, onRevision, working }: {
  quotation: FormalQuotation; workspaceId: string; onRevision: () => void; working: boolean;
}) {
  const url = `/api/workspaces/${workspaceId}/quotations/${quotation.id}`;
  const revision = `revision=${quotation.revision}`;
  const [status, setStatus] = useState<QuotationStatus>(() => issuedQuotationStatus({ ...quotation, acceptedAt: null, latest: true }));
  return <section className="quotation-issued" aria-label="Issued quotation">
    <div className="quotation-state-toolbar"><div><h2>{quotationStatusLabels[status]} quotation</h2><p>Version {quotation.revision}</p></div>
      <button type="button" className="button button-primary" disabled={working} onClick={onRevision}>Create revised quotation</button></div>
    <QuotationPdfPanel url={url + "/pdf"} quotation={quotation} />
    <QuotationDocument quotation={quotation} status={status} logo={quotation.hasLogo ? url + "?asset=logo&" + revision : undefined} />
    <QuotationRevisions quotation={quotation} url={url} onStatus={setStatus} disabled={working} />
    <details className="panel quotation-other-actions"><summary>Sharing and business outcome</summary>
      <QuotationSharing workspaceId={workspaceId} url={url + "/share?" + revision} quotation={quotation} />
      <QuotationOutcomeEditor workspaceId={workspaceId} quotation={quotation} />
    </details>
  </section>;
}
