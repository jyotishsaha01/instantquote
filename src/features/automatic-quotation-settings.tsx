"use client";

import { useState } from "react";
import type { AutomaticQuotationSettings } from "../domain/automatic-quotation";
import { parseManualPrice } from "../domain/manual-quotation";
import { currencyDigits, minorDecimal } from "../domain/currency";
import type { Currency } from "../domain/quote";

export function AutomaticQuotationEditor({ settings, currency, onChange }: {
  settings?: AutomaticQuotationSettings; currency: Currency; onChange: (value?: AutomaticQuotationSettings) => void;
}) {
  const [maximum, setMaximum] = useState(settings?.maxTotalCents == null ? "" : minorDecimal(settings.maxTotalCents, currencyDigits[currency]));
  const [invalidMaximum, setInvalidMaximum] = useState(false);

  return <section className="space-y-3" aria-label="Automatic quotation issuance">
    <h3 className="font-semibold">Automatic quotation issuance</h3>
    <label className="check-field">
      <input type="checkbox" checked={Boolean(settings)} onChange={(event) => {
        setMaximum("");
        setInvalidMaximum(false);
        onChange(event.target.checked ? { validityDays: 14, maxTotalCents: null, terms: "", acceptanceEnabled: false } : undefined);
      }} /> Issue formal quotations automatically
    </label>
    {settings && <>
      <p>Publishes a formal quotation in the customer’s confirmation after an eligible enquiry. Each issue uses one of the workspace’s monthly quotations.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="input-field"><span>Validity in calendar days</span><select value={settings.validityDays}
          onChange={(event) => onChange({ ...settings, validityDays: Number(event.target.value) })}>
          {Array.from({ length: 90 }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{day}</option>)}
        </select></label>
        <label className="input-field"><span>Maximum amount ({currency}, optional)</span><input inputMode="decimal" value={maximum}
          aria-invalid={invalidMaximum || undefined}
          onChange={(event) => {
            const raw = event.target.value;
            const amount = parseManualPrice(raw, currency);
            setMaximum(raw);
            setInvalidMaximum(amount === null);
            if (amount !== null) onChange({ ...settings, maxTotalCents: raw ? amount : null });
          }}
          onBlur={() => {
            if (invalidMaximum) {
              setMaximum(settings.maxTotalCents == null ? "" : minorDecimal(settings.maxTotalCents, currencyDigits[currency]));
              setInvalidMaximum(false);
            }
          }} /></label>
      </div>
      {invalidMaximum && <p className="notice error-notice" role="alert">Use the decimal precision supported by {currency}.</p>}
      <label className="input-field"><span>Automatic quotation terms</span><textarea rows={3} maxLength={2000}
        value={settings.terms} onChange={(event) => onChange({ ...settings, terms: event.target.value })} /></label>
      <label className="check-field"><input type="checkbox" checked={settings.acceptanceEnabled}
        onChange={(event) => onChange({ ...settings, acceptanceEnabled: event.target.checked })} /> Allow online acceptance</label>
      <p className="muted">Publish to update the live form. Enquiries still reach your inbox if an automatic quotation cannot be issued.</p>
    </>}
  </section>;
}
