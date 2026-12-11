"use client";

import type { FieldPreset } from "../domain/field-library";
import { fieldLimit, newQuoteField } from "../domain/field-library";
import { quoteLayouts, type CustomerExperience } from "../domain/quote-experience";
import type { Quote } from "../domain/quote";

const contactFields = [
  { preset: "shortText", label: "Company name", id: "contact-company" },
  { preset: "address", label: "Service address", id: "contact-address" },
  { preset: "date", label: "Preferred date", id: "contact-date" },
  { preset: "longText", label: "Service requirements", id: "contact-requirements" },
] as const;

export function QuoteCustomerSettings({ quote, change }: {
  quote: Quote; change: (patch: Partial<Quote>) => void;
}) {
  const settings = quote.experience ?? {};
  const update = (patch: Partial<CustomerExperience>) => change({ experience: { ...settings, ...patch } });
  const longText = (key: "privacyNotice" | "disclaimer" | "confirmation" | "formalTerms", label: string, maxLength: number) =>
    <label className="input-field"><span>{label}</span><textarea rows={2} maxLength={maxLength} value={settings[key] ?? ""}
      onChange={(event) => update({ [key]: event.target.value })} /></label>;
  return <div className="space-y-4">
    <div className="input-grid">
      <label className="input-field"><span>Customer layout</span>
        <select value={settings.layout ?? quote.design?.layout ?? "single"} onChange={(event) => update({ layout: event.target.value as CustomerExperience["layout"] })}>
          {Object.entries(quoteLayouts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      <label className="input-field"><span>Estimate summary</span>
        <select value={settings.summary ?? "breakdown"} onChange={(event) => update({ summary: event.target.value as CustomerExperience["summary"] })}>
          <option value="breakdown">Total and price breakdown</option><option value="total">Total only</option>
        </select></label>
    </div>
    <details className="space-y-3"><summary>Contact questions</summary>
      <p>Every enquiry includes a name and a way to reply. Add only the other details you need.</p>
      <div className="input-grid">
        <label className="input-field"><span>Required contact method</span>
          <select value={settings.contactMethod ?? "email"} onChange={(event) => update({ contactMethod: event.target.value as CustomerExperience["contactMethod"] })}>
            <option value="email">Email, with optional phone</option><option value="email-only">Email only</option>
            <option value="phone">Phone, with optional email</option><option value="either">Email or phone</option>
          </select></label>
        <label className="check-field"><input type="checkbox" checked={settings.askNotes ?? false}
          onChange={(event) => update({ askNotes: event.target.checked })} /> Ask for an optional message</label>
        <label className="input-field"><span>Name label</span><input placeholder="Your name" maxLength={45} value={settings.nameLabel ?? ""}
          onChange={(event) => update({ nameLabel: event.target.value })} /></label>
        <label className="input-field"><span>Email label</span><input placeholder="Email address" maxLength={45} value={settings.emailLabel ?? ""}
          onChange={(event) => update({ emailLabel: event.target.value })} /></label>
      </div>
      <div className="inline-actions flex-wrap">
        {contactFields.map(({ id, label, preset }) => {
          const added = quote.fields.some((field) => field.id === id);
          return <button type="button" key={id} className="button button-outline" disabled={added || quote.fields.length >= fieldLimit}
            onClick={() => {
              const field = newQuoteField(preset as Exclude<FieldPreset, "repeat">, quote.fieldRegion?.countryCode ?? quote.countryCode ?? "", id, () => crypto.randomUUID());
              change({ fields: [...quote.fields, { ...field, label }] });
            }}>{added ? label + " added" : "Add " + label.toLowerCase()}</button>;
        })}
      </div>
    </details>
    <details className="space-y-3"><summary>Privacy and confirmation</summary>
      {longText("privacyNotice", "Enquiry privacy notice", 350)}
      <label className="check-field"><input type="checkbox" checked={settings.marketingOptIn === true}
        onChange={(event) => update({ marketingOptIn: event.target.checked })} /> Offer a separate, optional marketing checkbox</label>
      {longText("confirmation", "Confirmation after the enquiry is saved", 250)}
      {longText("disclaimer", "Additional estimate disclaimer", 350)}
    </details>
    <details className="space-y-3"><summary>Formal quotation defaults</summary>
      <p>These values are editable when issuing a quotation from an enquiry. Automatic issuance has its own settings.</p>
      <label className="input-field"><span>Default validity in days</span><input type="number" min={1} max={365}
        defaultValue={settings.validityDays ?? ""} key={settings.validityDays ?? ""}
        onBlur={(event) => {
          if (event.target.validity.valid) update({ validityDays: event.target.value ? Number(event.target.value) : undefined });
        }} /></label>
      {longText("formalTerms", "Default quotation terms", 2000)}
    </details>
  </div>;
}
