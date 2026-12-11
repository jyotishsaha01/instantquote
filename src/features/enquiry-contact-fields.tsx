"use client";

import { enquiryNotesLimit, type EnquiryContactField, type enquiryContactSettings } from "../domain/quote-enquiry";
import type { CustomerExperience } from "../domain/quote-experience";

type Contact = { name: string; email: string; phone: string; notes: string };

export function EnquiryContactFields({ id, values, settings, experience, issue, locked, readOnly, change }: {
  id: string; values: Contact; settings: ReturnType<typeof enquiryContactSettings>; experience?: CustomerExperience;
  issue?: { fieldId: EnquiryContactField; error: string }; locked: boolean; readOnly: boolean;
  change: (field: keyof Contact, value: string) => void;
}) {
  const fields = [
    { key: "name", label: experience?.nameLabel || "Your name", type: "text", autocomplete: "name", max: 100, required: true },
    { key: "email", label: experience?.emailLabel || "Email address", type: "email", autocomplete: "email", max: 160, required: settings.emailRequired },
    ...(settings.phoneVisible ? [{ key: "phone", label: "Phone number", type: "tel", autocomplete: "tel", max: 32, required: settings.phoneRequired } as const] : []),
  ] as const;
  return <div className="enquiry-contact-inputs">
    {fields.map(({ key, label, autocomplete, type, max, required }) => <label className="input-field" key={key}>
      <span>{label} <small className="quote-field-requirement">{required ? "Required" : "Optional"}</small></span>
      <input name={readOnly ? undefined : key} id={id + "-" + key} value={values[key]} type={type} autoComplete={readOnly ? "off" : autocomplete}
        maxLength={max} required={required} readOnly={readOnly} disabled={locked} onChange={(event) => change(key, event.target.value)}
        aria-invalid={issue?.fieldId === key} aria-describedby={issue?.fieldId === key ? id + "-" + key + "-error" : undefined} />
      {issue?.fieldId === key && <small className="enquiry-field-error" id={id + "-" + key + "-error"} role="alert">{issue.error}</small>}
    </label>)}
    {!settings.emailRequired && !settings.phoneRequired && <p className="muted">Provide an email address or phone number so the business can reply.</p>}
    {settings.askNotes && <label className="input-field">
      <span>Anything else we should know? <small className="quote-field-requirement">Optional</small></span>
      <textarea name={readOnly ? undefined : "notes"} id={id + "-notes"} rows={3} maxLength={enquiryNotesLimit}
        value={values.notes} readOnly={readOnly} disabled={locked} onChange={(event) => change("notes", event.target.value)}
        aria-invalid={issue?.fieldId === "notes"} aria-describedby={issue?.fieldId === "notes" ? id + "-notes-error" : undefined} />
      {issue?.fieldId === "notes" && <small className="enquiry-field-error" id={id + "-notes-error"} role="alert">{issue.error}</small>}
    </label>}
  </div>;
}
