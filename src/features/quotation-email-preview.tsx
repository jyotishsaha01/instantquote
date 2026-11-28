"use client";

import { useState } from "react";
import { defaultQuotationEmailTemplate, quotationEmailPlaceholders, renderQuotationEmail } from "../domain/quotation-email-template";

export function QuotationEmailPreview({ businessName }: { businessName: string }) {
  const [draft, setDraft] = useState(defaultQuotationEmailTemplate);
  const result = renderQuotationEmail(draft, {
    customer_name: "Alex Taylor", business_name: businessName, quotation_title: "Example service",
    quotation_total: "USD 125.00", valid_until: "December 15, 2026",
    quotation_link: "https://example.test/quotation#" + "A".repeat(43),
  });
  return <details className="panel space-y-3">
    <summary className="font-semibold cursor-pointer">Quotation email template preview</summary>
    <p>Edit a sample email using the placeholders below. This draft is not saved or sent.</p>
    <p className="break-words">Placeholders: {quotationEmailPlaceholders.map((key) => "{{" + key + "}}").join(", ")}</p>
    <label className="input-field"><span>Subject</span><input maxLength={200} value={draft.subject}
      onChange={(event) => setDraft({ ...draft, subject: event.target.value })} /></label>
    <label className="input-field"><span>Message</span><textarea rows={7} maxLength={4000} value={draft.body}
      onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
    <button type="button" className="button button-outline" onClick={() => setDraft(defaultQuotationEmailTemplate)}>Reset example</button>
    {result ? <div className="space-y-2" aria-label="Sample email preview">
      <p className="font-semibold break-words">{result.subject}</p>
      <p className="whitespace-pre-wrap break-words">{result.body}</p>
    </div> : <p role="status">Check the subject, allowed placeholders, required quotation link and message length.</p>}
  </details>;
}
