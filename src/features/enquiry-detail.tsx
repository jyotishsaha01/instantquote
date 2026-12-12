"use client";

import { useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Mail, Phone } from "lucide-react";
import type { BusinessProfile } from "../domain/business-profile";
import { estimateLabel, money } from "../domain/quote";
import { emailKinds,emailStates } from "../domain/transactional-email";
import { enquirySourceLabels, normalizeEnquiryPhone, type EnquiryFollowUp, type EnquiryNotificationStatus, type WorkspaceEnquiry } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { EnquiryFollowUpEditor } from "./enquiry-follow-up";

const notificationLabels: Record<EnquiryNotificationStatus, string> = {
  queued: "Queued",
  retrying: "Retry scheduled",
  sent: "Captured in local Mailpit",
  failed: "Delivery unconfirmed after retries",
  "missing-recipient": "Business contact email required",
};

export function enquiryInitials(name: string, locale: string) {
  return name.trim().split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase(locale);
}

export function EnquiryDetail({ item, workspaceId, profile, heading, onSaved, close }: {
  item: WorkspaceEnquiry; workspaceId: string; profile: BusinessProfile;
  heading: RefObject<HTMLHeadingElement | null>; onSaved: (data: EnquiryFollowUp) => void; close: () => void;
}) {
  const [feedback, setFeedback] = useState("");
  const phoneField = item.answers.find((answer) => answer.fieldId === "contact-phone");
  const phone = item.phone ?? (typeof phoneField?.value === "string" ? normalizeEnquiryPhone(phoneField.value) : null);
  const timestamp = formatWorkspaceTimestamp(item.createdAt, profile);
  const source = enquirySourceLabels[item.source ?? "unknown"];
  const estimate = estimateLabel(item.totalCents, item.currency, item.estimate, profile.locale);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(label + " copied.");
    } catch {
      setFeedback("Select the " + label.toLowerCase() + " and copy it manually.");
    }
  }

  return <EnquiryFollowUpEditor url={`/api/workspaces/${workspaceId}/enquiries/${item.reference}/follow-up`}
    initial={item.followUp} timeSettings={profile} onSaved={onSaved}>
    {({ status, notes }) => <section className="enquiry-detail-view" aria-label="Enquiry detail">
      <button type="button" className="text-link enquiry-back" onClick={close}><ArrowLeft size={17} aria-hidden="true" /> All enquiries</button>
      <header className="panel enquiry-detail-header">
        <span className="enquiry-avatar" aria-hidden="true">{enquiryInitials(item.name, profile.locale)}</span>
        <div>
          <h1 tabIndex={-1} ref={heading}>{item.name}</h1>
          <span className="enquiry-reference">{item.reference}</span>
          <time dateTime={item.createdAt}>{timestamp}</time>
        </div>
        <div className="enquiry-detail-amount"><small>Original estimate</small><strong>{estimate}</strong>{item.totalCents !== null && <small>{item.currency}</small>}</div>
      </header>
      {status}

      <div className="enquiry-detail-grid">
        <section className="panel enquiry-detail-panel">
          <h2>Customer details</h2>
          <div className="enquiry-contact-list">
            {item.email && <div className="enquiry-contact-row">
              <div><span>Email address</span><strong>{item.email}</strong></div>
              <div>
                <a className="button button-outline" href={`mailto:${item.email.split("@").map(encodeURIComponent).join("@")}`}><Mail size={15} aria-hidden="true" /> Email</a>
                <button className="button button-outline" type="button" aria-label="Copy email address" onClick={() => void copy(item.email!, "Email address")}><Copy size={15} aria-hidden="true" /></button>
              </div>
            </div>}
            {phone && <div className="enquiry-contact-row">
              <div><span>Phone number</span><strong>{phone}</strong></div>
              <div>
                <a className="button button-outline" href={`tel:${phone}`}><Phone size={15} aria-hidden="true" /> Call</a>
                <button className="button button-outline" type="button" aria-label="Copy phone number" onClick={() => void copy(phone, "Phone number")}><Copy size={15} aria-hidden="true" /></button>
              </div>
            </div>}
            <div className="enquiry-contact-row"><div><span>Enquiry reference</span><strong>{item.reference}</strong></div>
              <button className="button button-outline" type="button" aria-label="Copy enquiry reference" onClick={() => void copy(item.reference, "Enquiry reference")}>
                <Copy size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
          {feedback && <p className="muted" role="status">{feedback}</p>}
          <dl className="enquiry-detail-data">
            <div><dt>Quotation form</dt><dd>{item.quoteTitle} · Version {item.quoteVersion}</dd></div>
            <div><dt>Source</dt><dd>{source}</dd></div>
          </dl>
        </section>

        <section className="panel enquiry-detail-panel enquiry-estimate-panel">
          <h2>Original estimate</h2>
          {item.lineItems.length > 0 && <dl className="enquiry-detail-data enquiry-price-lines">{item.lineItems.map((line, index) =>
            <div key={index}><dt>{line.label}</dt><dd>{money(line.cents, item.currency, profile.locale)}</dd></div>)}</dl>}
          <div className="enquiry-detail-total"><span>{item.totalCents === null ? "Pricing outcome" : item.estimate?.upperCents === undefined ? "Estimated total" : "Estimated range"}</span>
            <strong>{estimate}</strong></div>
          {(item.answers.length > 0 || item.notes) && <div className="enquiry-requirements">
            <h3>Submitted requirements</h3>
            <dl className="enquiry-detail-data">{item.answers.map((answer) =>
              <div key={answer.fieldId}><dt>{answer.label}</dt><dd>{answer.displayValue}</dd></div>)}
              {item.notes && <div><dt>Customer message</dt><dd className="whitespace-pre-wrap">{item.notes}</dd></div>}
            </dl>
          </div>}
        </section>

        {notes}

        <section className="panel enquiry-detail-panel">
          <h2>Quotation history</h2>
          <Link href={`/app/quotations?enquiry=${item.reference}`} className="button button-outline">Manage quotation</Link>
          {item.transactionalEmails?.length ? <details>
            <summary>Email notifications</summary>
            {item.transactionalEmails.map((job)=><p key={job.kind}>{emailKinds[job.kind]} · {emailStates[job.state]}</p>)}
          </details> : item.notification && <details>
            <summary>Email notification</summary>
            <p>{item.notification.status === "queued" || item.notification.status === "retrying" ? "Previous notification intent" : notificationLabels[item.notification.status]}
              {item.notification.sentAt && <> · <time dateTime={item.notification.sentAt}>{formatWorkspaceTimestamp(item.notification.sentAt, profile)}</time></>}
              {item.notification.status === "missing-recipient" && <> · <Link className="text-link" href="/app/settings">Set business contact email</Link></>}
            </p>
          </details>}
        </section>
      </div>
    </section>}
  </EnquiryFollowUpEditor>;
}
