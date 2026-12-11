"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Inbox, RefreshCw, Search } from "lucide-react";
import { EnquiryFollowUpEditor } from "./enquiry-follow-up";
import type { BusinessProfile } from "../domain/business-profile";
import { EnquiryQuotation } from "./enquiry-quotation";
import { estimateLabel, money } from "../domain/quote";
import { enquiryStatusLabels, enquiryStatuses, type EnquiryFollowUp, type EnquiryNotificationStatus, type WorkspaceEnquiry } from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

type EnquiryPage = { enquiries: WorkspaceEnquiry[]; nextCursor: string | null };
type Filters = { search: string; status: string };
const notificationLabels: Record<EnquiryNotificationStatus, string> = {
  queued: "Queued",
  retrying: "Retry scheduled",
  sent: "Captured in local Mailpit",
  failed: "Delivery unconfirmed after retries",
  "missing-recipient": "Business contact email required",
};

async function loadEnquiries(workspaceId: string, filters: Filters, before?: string, signal?: AbortSignal): Promise<EnquiryPage> {
  const query = new URLSearchParams();
  if (filters.search) query.set("q", filters.search);
  if (filters.status) query.set("status", filters.status);
  if (before) query.set("before", before);
  const response = await fetch(`/api/workspaces/${workspaceId}/enquiries?${query}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Enquiries couldn’t be loaded.");
  return response.json();
}

export function WorkspaceEnquiryInbox({ workspaceId, timeSettings, canIssue }: {
  workspaceId: string; timeSettings: Pick<BusinessProfile, "locale" | "timeZone" | "info">; canIssue: boolean;
}) {
  const [page, setPage] = useState<EnquiryPage>();
  const [loadFailure, setLoadFailure] = useState<{ before?: string }>();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [filters, setFilters] = useState<Filters>({ search: "", status: "" });
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    loadEnquiries(workspaceId, filters, undefined, controller.signal).then(setPage).catch(() => {
      if (!controller.signal.aborted) setLoadFailure({});
    });
    return () => controller.abort();
  }, [workspaceId, filters]);

  async function load(before?: string) {
    setBusy(true);
    setLoadFailure(undefined);
    try {
      const next = await loadEnquiries(workspaceId, filters, before);
      setPage(before ? { enquiries: [...(page?.enquiries ?? []), ...next.enquiries], nextCursor: next.nextCursor } : next);
    } catch {
      setLoadFailure({ before });
    } finally {
      setBusy(false);
    }
  }

  function applyFilters() {
    setPage(undefined);
    setLoadFailure(undefined);
    setNotice("");
    setFilters({ search: search.trim(), status });
  }

  function saved(reference: string, followUp: EnquiryFollowUp) {
    setPage((current) => current && ({ ...current, enquiries: current.enquiries
      .map((item) => item.reference === reference ? { ...item, followUp } : item)
      .filter((item) => !filters.status || item.followUp.status === filters.status) }));
    if (filters.status && filters.status !== followUp.status) setNotice("Follow-up saved. This enquiry no longer matches the status filter.");
  }

  return <section className="panel enquiry-inbox">
    <header className="panel-heading"><div><h2>Customer enquiries</h2><p>Saved from your published quotations.</p></div>
      {page && <button type="button" className="button button-outline" disabled={busy} onClick={() => void load()}>
        <RefreshCw size={15} /> Refresh
      </button>}
    </header>
    <form className="lead-filters" onSubmit={(event) => { event.preventDefault(); applyFilters(); }}>
      <label className="search-field"><Search size={17} /><input aria-label="Search customer enquiries"
        placeholder="Search name, email, phone or quotation" maxLength={160} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <select aria-label="Filter customer enquiries by status" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">All statuses</option>{enquiryStatuses.map((value) => <option value={value} key={value}>{enquiryStatusLabels[value]}</option>)}
      </select>
      <button className="button button-outline" disabled={busy}>Apply filters</button>
    </form>
    {notice && <p role="status" className="notice">{notice}</p>}
    {loadFailure && <div className="notice error-notice" role="alert">Enquiries couldn’t be loaded.
      <button type="button" className="button button-outline" disabled={busy} onClick={() => void load(loadFailure.before)}>Retry loading</button>
    </div>}
    {!page && !loadFailure && <div className="table-empty" role="status">Loading enquiries…</div>}
    {page?.enquiries.length === 0 && <div className="table-empty"><Inbox size={25} />
      <strong>{filters.search || filters.status ? "No matching enquiries" : "No customer enquiries yet"}</strong>
      <span>{filters.search || filters.status ? "Try a different search or status." : "New submissions from your hosted or embedded quotations appear here."}</span></div>}
    {page?.enquiries.map((item) => <details className="enquiry-inbox-item" key={item.reference}>
      <summary><span><strong>{item.name}</strong><small>{item.quoteTitle}</small></span>
        <span><strong>{estimateLabel(item.totalCents, item.currency, item.estimate, timeSettings.locale)}</strong>
          <small>{enquiryStatusLabels[item.followUp.status]}</small>
          <small><time dateTime={item.createdAt}>{formatWorkspaceTimestamp(item.createdAt, timeSettings)}</time></small></span></summary>
      <div className="enquiry-inbox-details">
        {item.email && <p><a href={`mailto:${item.email.split("@").map(encodeURIComponent).join("@")}`}>{item.email}</a></p>}
        {item.phone && <p><a href={`tel:${item.phone}`}>{item.phone}</a></p>}
        {item.notes && <p className="whitespace-pre-wrap">{item.notes}</p>}
        <p>Quotation version {item.quoteVersion} · Reference <span className="enquiry-reference">{item.reference}</span></p>
        {item.notification && <p><strong>Email notification</strong> · {notificationLabels[item.notification.status]}
          {item.notification?.sentAt && <> · <time dateTime={item.notification.sentAt}>
            {formatWorkspaceTimestamp(item.notification.sentAt, timeSettings)}</time></>}
          {item.notification?.status === "missing-recipient" && <> · <Link href="/app/settings">Set business contact email for future alerts</Link></>}
        </p>}
        {item.answers.length > 0 && <dl className="lead-answers">{item.answers.map((answer) =>
          <div key={answer.fieldId}><dt>{answer.label}</dt><dd>{answer.displayValue}</dd></div>)}</dl>}
        <dl className="lead-answers">{item.lineItems.map((line, index) =>
          <div key={index}><dt>{line.label}</dt><dd>{money(line.cents, item.currency, timeSettings.locale)}</dd></div>)}</dl>
        <EnquiryFollowUpEditor url={`/api/workspaces/${workspaceId}/enquiries/${item.reference}/follow-up`}
          initial={item.followUp} timeSettings={timeSettings} onSaved={(details) => saved(item.reference, details)} />
        {canIssue ? <EnquiryQuotation workspaceId={workspaceId} enquiry={item} defaults={timeSettings} />
          : <Link href="/app/quotations" className="text-link">Prepare a quotation draft</Link>}
      </div>
    </details>)}
    {page?.nextCursor && <div className="enquiry-inbox-details"><button type="button" className="button button-outline" disabled={busy}
      onClick={() => void load(page.nextCursor ?? undefined)}>Show earlier enquiries</button></div>}
  </section>;
}
