"use client";

import { useState } from "react";
import { issuedQuotationStatus, quotationStatusLabels, type FormalQuotation } from "../domain/formal-quotation";
import { CircleCheck, Mail, Phone } from "lucide-react";
import type { QuotationRevisionEntry } from "../domain/quotation-revision";
import { quotationMailto } from "../domain/quotation-share";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { QuotationDocument } from "./quotation-document";
import { QuotationOutcomeEditor } from "./quotation-outcome";
import { QuotationRevisions } from "./quotation-revisions";
import { QuotationSharing } from "./quotation-sharing";
import { QuotationPdfPanel } from "./quotation-pdf-panel";

export function IssuedQuotation({ quotation, workspaceId, onRevision, working, customerPhone, canSendEmail }: {
  quotation: FormalQuotation; workspaceId: string; onRevision: () => void; working: boolean; customerPhone?: string | null; canSendEmail?: boolean;
}) {
  const url = `/api/workspaces/${workspaceId}/quotations/${quotation.id}`;
  const revision = `revision=${quotation.revision}`;
  const [version, setVersion] = useState<QuotationRevisionEntry>();
  const status = version?.status ?? issuedQuotationStatus({ ...quotation, acceptedAt: null, latest: true });
  const customerEmail = quotation.customerEmail;
  return <section className="quotation-issued" aria-label="Issued quotation">
    <div className="quotation-state-toolbar"><div><h2>{quotationStatusLabels[status]} quotation</h2><p>Version {quotation.revision}</p></div>
      <button type="button" className="button button-primary" disabled={working} onClick={onRevision}>Create revised quotation</button></div>
    {version?.acceptedAt && <section className="panel quotation-acceptance-summary" aria-label="Customer acceptance">
      <span className="enquiry-mark"><CircleCheck size={20} aria-hidden="true" /></span>
      <div role="status"><h3>Quotation accepted</h3><p>{quotation.customerName} · Version {version.revision} · {money(version.totalCents, version.currency, quotation.locale)} {version.currency}</p>
        <p>Reference {quotation.id}</p>
        <p>Accepted <time dateTime={version.acceptedAt}>{formatWorkspaceTimestamp(version.acceptedAt, quotation)}</time></p></div>
      {customerEmail ? <a className="button button-outline" href={quotationMailto(customerEmail, `Quotation ${quotation.id} · Version ${version.revision}`)}>
        <Mail size={17} aria-hidden="true" /> Email customer</a> : customerPhone ? <a className="button button-outline" href={`tel:${customerPhone}`}>
        <Phone size={17} aria-hidden="true" /> Call customer</a> : null}
    </section>}
    <QuotationPdfPanel url={url + "/pdf"} quotation={quotation} />
    <QuotationDocument quotation={quotation} status={status} logo={quotation.hasLogo ? url + "?asset=logo&" + revision : undefined} />
    <QuotationRevisions quotation={quotation} url={url} onVersion={setVersion} disabled={working} workspaceId={workspaceId} />
    <details className="panel quotation-other-actions"><summary>Sharing and business outcome</summary>
      <QuotationSharing workspaceId={workspaceId} canSendEmail={canSendEmail} url={url + "/share?" + revision} quotation={quotation} />
      <QuotationOutcomeEditor workspaceId={workspaceId} quotation={quotation} />
    </details>
  </section>;
}
