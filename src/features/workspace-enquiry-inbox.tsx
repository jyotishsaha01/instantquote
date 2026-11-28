"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Inbox, RefreshCw } from "lucide-react";
import { EnquiryQuotation } from "./enquiry-quotation";
import { money } from "../domain/quote";
import type { EnquiryNotificationStatus, WorkspaceEnquiry } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

type EnquiryPage = { enquiries: WorkspaceEnquiry[]; nextCursor: string | null };
const notificationLabels: Record<EnquiryNotificationStatus, string> = {
  queued: "Queued",
  retrying: "Retry scheduled",
  sent: "Captured in local Mailpit",
  failed: "Delivery unconfirmed after retries",
  "missing-recipient": "Business contact email required",
};

async function loadEnquiries(workspaceId: string, before?: string, signal?: AbortSignal): Promise<EnquiryPage> {
  const response = await fetch(`/api/workspaces/${workspaceId}/enquiries${before ? `?before=${encodeURIComponent(before)}` : ""}`, { signal });
  if (!response.ok) throw new Error("Enquiries couldn’t be loaded.");
  return response.json();
}

export function WorkspaceEnquiryInbox({ workspaceId, timeSettings }: { workspaceId: string; timeSettings: WorkspaceTimeSettings }) {
  const [page, setPage] = useState<EnquiryPage>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    loadEnquiries(workspaceId, undefined, controller.signal).then(setPage).catch(() => {
      if (!controller.signal.aborted) setError("Enquiries couldn’t be loaded.");
    });
    return () => controller.abort();
  }, [workspaceId]);

  async function load(before?: string) {
    setBusy(true);
    setError("");
    try {
      const next = await loadEnquiries(workspaceId, before);
      setPage(before ? { enquiries: [...(page?.enquiries ?? []), ...next.enquiries], nextCursor: next.nextCursor } : next);
    } catch {
      setError("Enquiries couldn’t be loaded.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel enquiry-inbox">
    <header className="panel-heading"><div><h2>Customer enquiries</h2><p>Saved from your published quotations.</p></div>
      {page && <button type="button" className="button button-outline" disabled={busy} onClick={() => void load()}>
        <RefreshCw size={15} /> Refresh
      </button>}
    </header>
    {error && <div className="notice error-notice" role="alert">{error}
      <button type="button" className="button button-outline" disabled={busy} onClick={() => void load(page?.nextCursor ?? undefined)}>Retry loading</button>
    </div>}
    {!page && !error && <div className="table-empty" role="status">Loading enquiries…</div>}
    {page?.enquiries.length === 0 && <div className="table-empty"><Inbox size={25} /><strong>No customer enquiries yet</strong>
      <span>New submissions from your hosted or embedded quotations appear here.</span></div>}
    {page?.enquiries.map((item) => <details className="enquiry-inbox-item" key={item.reference}>
      <summary><span><strong>{item.name}</strong><small>{item.quoteTitle}</small></span>
        <span><strong>{money(item.totalCents, item.currency)}</strong>
          <small><time dateTime={item.createdAt}>{formatWorkspaceTimestamp(item.createdAt, timeSettings)}</time></small></span></summary>
      <div className="enquiry-inbox-details">
        <p><a href={`mailto:${item.email.split("@").map(encodeURIComponent).join("@")}`}>{item.email}</a></p>
        <p>Quotation version {item.quoteVersion} · Reference <span className="enquiry-reference">{item.reference}</span></p>
        <p><strong>Email notification</strong> · {item.notification ? notificationLabels[item.notification.status] : "Status unavailable"}
          {item.notification?.sentAt && <> · <time dateTime={item.notification.sentAt}>
            {formatWorkspaceTimestamp(item.notification.sentAt, timeSettings)}</time></>}
          {item.notification?.status === "missing-recipient" && <> · <Link href="/app/settings">Set business contact email for future alerts</Link></>}
        </p>
        {item.answers.length > 0 && <dl className="lead-answers">{item.answers.map((answer) =>
          <div key={answer.fieldId}><dt>{answer.label}</dt><dd>{answer.displayValue}</dd></div>)}</dl>}
        <dl className="lead-answers">{item.lineItems.map((line, index) =>
          <div key={index}><dt>{line.label}</dt><dd>{money(line.cents, item.currency)}</dd></div>)}</dl>
        <EnquiryQuotation workspaceId={workspaceId} enquiry={item} />
      </div>
    </details>)}
    {page?.nextCursor && <div className="enquiry-inbox-details"><button type="button" className="button button-outline" disabled={busy}
      onClick={() => void load(page.nextCursor ?? undefined)}>Show earlier enquiries</button></div>}
  </section>;
}
