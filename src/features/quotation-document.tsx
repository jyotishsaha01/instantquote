import type { CSSProperties } from "react";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { quotationStatusLabels, type FormalQuotation, type QuotationStatus } from "../domain/formal-quotation";
import { money } from "../domain/quote";
import { quotationMonogram } from "../domain/quotation-popup";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

export function QuotationDocument({ quotation, logo, status }: { quotation: FormalQuotation; logo?: string; status: QuotationStatus }) {
  const theme = resolveBrandTheme(quotation.brandColor, quotation.branding);
  const amount = (cents: number) => money(cents, quotation.currency, quotation.locale);
  const validity = new Intl.DateTimeFormat(quotation.locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(quotation.validUntil));
  return <article className="quotation-paper" aria-label="Quotation document" style={brandPresentation(theme) as CSSProperties}>
    <header className="quotation-letterhead">
      {logo ? <img src={logo} alt="" width={64} height={64} /> : <span className="quotation-monogram" aria-hidden="true">{quotationMonogram(quotation.businessName)}</span>}
      <strong>{quotation.businessName}</strong>
      {quotation.industry && <span className="quotation-paper-segment">{quotation.industry}</span>}
      {quotation.businessEmail && <span>{quotation.businessEmail}</span>}
    </header>
    <div className="quotation-paper-heading"><div>
      <p className="quotation-paper-label">Prepared for</p>
      <strong>{quotation.customerName}</strong>
      {quotation.customerEmail && <p>{quotation.customerEmail}</p>}
    </div><div>
      <p className="quotation-paper-label">Quotation · Version {quotation.revision}</p>
      <span className="quotation-paper-ref">{quotation.id}</span>
      <p><strong>{quotationStatusLabels[status]}</strong></p>
    </div></div>
    <h2>{quotation.title}</h2>
    <div className="quotation-paper-dates">
      {quotation.issuedAt && <span>Issued <time dateTime={quotation.issuedAt}>{formatWorkspaceTimestamp(quotation.issuedAt, quotation)}</time></span>}
      <span>Valid through <time dateTime={quotation.validUntil}>{validity}</time></span>
    </div>
    <table className="quotation-paper-lines"><thead><tr><th scope="col">Description</th><th scope="col">Amount</th></tr></thead>
      <tbody>{quotation.lines.map((line, index) => <tr key={index}><td>{line.label}</td><td>{amount(line.cents)}</td></tr>)}</tbody>
    </table>
    <div className="quotation-paper-total"><span>Quotation total <small>{quotation.currency}</small></span><strong>{amount(quotation.totalCents)}</strong></div>
    {quotation.estimateDetails?.depositCents !== undefined && <p>Indicative deposit of {amount(quotation.estimateDetails.depositCents)} is included in the total.</p>}
    {quotation.terms && <section className="quotation-paper-terms"><h3>Terms and conditions</h3><p>{quotation.terms}</p></section>}
  </article>;
}
