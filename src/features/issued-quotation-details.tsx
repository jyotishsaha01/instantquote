import type { CSSProperties } from "react";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import type { CustomerQuotation } from "../domain/quotation-share";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

export function IssuedQuotationDetails({ quotation, logoSrc, coverSrc }: {
  quotation: CustomerQuotation & { customerEmail?: string; businessEmail?: string }; logoSrc?: string; coverSrc?: string;
}) {
  const validity = new Intl.DateTimeFormat(quotation.locale, { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(quotation.validUntil));

  const theme = resolveBrandTheme(quotation.brandColor, quotation.branding);
  return <div className={quotation.branding ? "branded-quotation space-y-3 rounded-lg p-3" : "space-y-3"}
    style={brandPresentation(theme) as CSSProperties}>
    {coverSrc && <img src={coverSrc} alt="" className="brand-cover" />}
    <div className="flex items-start justify-between gap-4" style={{ borderInlineStart: "3px solid " + quotation.brandColor, paddingInlineStart: 10 }}>
      <div className="min-w-0">
        <strong>{quotation.businessName}</strong>
        <h2 className="text-xl font-semibold">{quotation.title}</h2>
        {quotation.businessEmail && <p>{quotation.businessEmail}</p>}
        {quotation.businessDetails?.address && <p className="whitespace-pre-line">{quotation.businessDetails.address}</p>}
        {quotation.businessDetails?.website && <p>{quotation.businessDetails.website}</p>}
        {quotation.businessDetails?.taxRegistration && <p>Tax registration {quotation.businessDetails.taxRegistration}</p>}
      </div>
      {logoSrc && <img src={logoSrc} alt="" width={56} height={56} className="shrink-0 rounded-lg object-contain" />}
    </div>
    <p><strong>Quotation reference</strong> · {quotation.id} · Revision {quotation.revision}</p>
    <p><strong>Prepared for</strong> · {quotation.customerName}{quotation.customerEmail && ` · ${quotation.customerEmail}`}</p>
    <p><strong>Issued</strong> · <time dateTime={quotation.issuedAt}>{formatWorkspaceTimestamp(quotation.issuedAt, quotation)}</time></p>
    <p><strong>Valid through</strong> · <time dateTime={quotation.validUntil}>{validity}</time></p>
    <dl className="lead-answers">{quotation.lines.map((line, index) =>
      <div key={index}><dt>{line.label}</dt><dd>{money(line.cents, quotation.currency, quotation.locale)}</dd></div>)}</dl>
    <p><strong>Total · {money(quotation.totalCents, quotation.currency, quotation.locale)} {quotation.currency}</strong></p>
    {quotation.estimateDetails?.depositCents !== undefined && <p>
      Indicative deposit · {money(quotation.estimateDetails.depositCents, quotation.currency, quotation.locale)}. Included in the total.
    </p>}
    {quotation.terms && <p className="whitespace-pre-wrap"><strong>Terms</strong><br />{quotation.terms}</p>}
  </div>;
}
