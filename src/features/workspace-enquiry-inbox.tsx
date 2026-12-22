"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowDownUp, CalendarDays, ChevronRight, CircleCheck, Download, Inbox, Search, UsersRound, Wallet, X } from "lucide-react";
import type { BusinessProfile } from "../domain/business-profile";
import { estimateLabel, money } from "../domain/quote";
import {
  enquiryLeadSources, enquirySourceLabels, enquiryStatusLabels, enquiryStatuses, isEnquiryDate,
  type EnquiryFollowUp, type EnquiryPage, type EnquirySummary, type WorkspaceEnquiry,
} from "../domain/quote-enquiry";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { EnquiryDetail, enquiryInitials } from "./enquiry-detail";

const emptyFilters = { q: "", status: "", source: "", from: "", until: "", order: "newest" };
type Filters = typeof emptyFilters;

function SummaryCards({ summary, locale }: { summary: EnquirySummary; locale: string }) {
  const formatCount = new Intl.NumberFormat(locale);
  const cards = [
    { label: "Total enquiries", icon: UsersRound, value: formatCount.format(summary.total) },
    { label: "New enquiries", icon: Inbox, value: formatCount.format(summary.newCount) },
    { label: "Open estimated value", icon: Wallet, value: summary.openValue.length
      ? summary.openValue.map(({ currency, minorUnits }) => <span key={currency}>{money(BigInt(minorUnits), currency, locale, "code")}</span>)
      : "—" },
    { label: "Won enquiries", icon: CircleCheck, value: formatCount.format(summary.wonCount) },
  ];
  return <section className="enquiry-metrics" aria-label="Workspace enquiry summary">
    {cards.map(({ label, icon: Icon, value }) => <article className="panel enquiry-metric" key={label}>
      <span className="enquiry-mark"><Icon size={17} aria-hidden="true" /></span>
      <h2>{label}</h2>
      <div className="enquiry-metric-value">{value}</div>
      {label === "Open estimated value" && summary.openValue.length > 0 && <small>Ranges use the lower estimate.</small>}
    </article>)}
  </section>;
}

export function WorkspaceEnquiryInbox({ workspaceId, profile, canExport }: {
  workspaceId: string; profile: BusinessProfile; canExport: boolean;
}) {
  const reference = useSearchParams().get("reference");
  const initial = reference && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference) ? reference : "";
  const openReference = useRef(initial);
  const [search, setSearch] = useState(initial);
  const [dateOpen, setDateOpen] = useState(false);
  const [request, setRequest] = useState<{ filters: Filters; cursor: string | null }>({ filters: { ...emptyFilters, q: initial }, cursor: null });
  const [page, setPage] = useState<EnquiryPage>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<WorkspaceEnquiry>();
  const heading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const listView = useRef<HTMLDivElement>(null);
  const returningReference = useRef<string | undefined>(undefined);
  const { filters, cursor } = request;
  const dateError = Boolean((filters.from && !isEnquiryDate(filters.from))
    || (filters.until && !isEnquiryDate(filters.until)) || (filters.from && filters.until && filters.from > filters.until));
  const filtered = Boolean(filters.q || filters.status || filters.source || filters.from || filters.until);

  useEffect(() => {
    if (search.trim() === filters.q) return;
    const timer = window.setTimeout(() => setRequest((current) => ({
      filters: { ...current.filters, q: search.trim() }, cursor: null,
    })), 250);
    return () => window.clearTimeout(timer);
  }, [search, filters.q]);

  useEffect(() => {
    if (dateError) { setBusy(false); return; }
    const controller = new AbortController();
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (cursor) query.set("before", cursor);
    setBusy(true);
    setError(false);
    fetch(`/api/workspaces/${workspaceId}/enquiries?${query}`, { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("Enquiries couldn’t be loaded.");
        return response.json() as Promise<EnquiryPage>;
      }).then((next) => {
        if (controller.signal.aborted) return;
        if (openReference.current) {
          const matched = next.enquiries.find(({ reference }) => reference === openReference.current);
          openReference.current = "";
          if (matched) setSelected(matched);
        }
        setPage((previous) => cursor && previous ? {
          ...previous, enquiries: [...previous.enquiries, ...next.enquiries], nextCursor: next.nextCursor,
        } : next);
      }).catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [workspaceId, request, filters, cursor, dateError]);

  const selectedReference = selected?.reference;
  useEffect(() => {
    if (selectedReference) heading.current?.focus();
  }, [selectedReference]);

  useEffect(() => {
    if (selectedReference || busy || !returningReference.current) return;
    const row = listView.current?.querySelector<HTMLButtonElement>(
      `[data-enquiry-reference="${CSS.escape(returningReference.current)}"]`,
    );
    returningReference.current = undefined;
    (row ?? listHeading.current)?.focus();
  }, [selectedReference, busy]);

  function change(patch: Partial<Filters>) {
    setRequest(({ filters: original }) => ({ filters: { ...original, q: search.trim(), ...patch }, cursor: null }));
  }

  function reset() {
    setSearch("");
    setRequest({ filters: emptyFilters, cursor: null });
  }

  function saved(update: EnquiryFollowUp) {
    if (!selected) return;
    const { reference, followUp } = selected;
    setSelected({ ...selected, followUp: update });
    setPage((current) => current && ({ ...current, enquiries: current.enquiries.map((item) => item.reference === reference ? { ...item, followUp: update } : item) }));
    if (followUp.status !== update.status) setRequest({ filters, cursor: null });
  }

  return <div className="enquiry-dashboard">
    <div className="enquiry-list-view" ref={listView} hidden={Boolean(selected)}>
      <header className="view-heading enquiry-view-heading">
        <div className="enquiry-heading-title"><span className="enquiry-mark"><UsersRound size={24} aria-hidden="true" /></span>
          <div><h1 ref={listHeading} tabIndex={-1}>Customer enquiries</h1><p>{profile.name}</p></div>
        </div>
        {canExport && <a href={`/api/workspaces/${workspaceId}/export?kind=enquiries`} className="button button-outline" download>
          <Download size={17} aria-hidden="true" /> Export enquiries
        </a>}
      </header>
      {page?.summary && <SummaryCards summary={page.summary} locale={profile.locale} />}
      <section className="enquiry-results" aria-label="Customer enquiry list">
        <form className="panel enquiry-search" onSubmit={(event) => { event.preventDefault(); change({}); }}>
          <div className="enquiry-filter-row">
            <label className="search-field"><Search size={17} aria-hidden="true" /><input aria-label="Search customer enquiries"
              placeholder="Search name, email or reference" maxLength={160} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <select aria-label="Filter by status" value={filters.status} onChange={(event) => change({ status: event.target.value })}>
              <option value="">All statuses</option>{enquiryStatuses.map((value) => <option value={value} key={value}>{enquiryStatusLabels[value]}</option>)}
            </select>
            <select aria-label="Filter by source" value={filters.source} onChange={(event) => change({ source: event.target.value })}>
              <option value="">All sources</option>{enquiryLeadSources.map((value) => <option value={value} key={value}>{enquirySourceLabels[value]}</option>)}
            </select>
            <button type="button" className="button button-outline" aria-controls="enquiry-date-filters" aria-expanded={dateOpen}
              onClick={() => setDateOpen(!dateOpen)}><CalendarDays size={16} aria-hidden="true" /> {filters.from || filters.until ? "Date range set" : "Date range"}</button>
          </div>
          <div className="enquiry-date-fields" id="enquiry-date-filters" hidden={!dateOpen}>
            <label className="input-field"><span>From date</span><input type="date" max={filters.until || undefined} value={filters.from}
              aria-invalid={dateError} onChange={(event) => change({ from: event.target.value })} /></label>
            <label className="input-field"><span>Through date</span><input type="date" min={filters.from || undefined} value={filters.until}
              aria-invalid={dateError} onChange={(event) => change({ until: event.target.value })} /></label>
            {(filters.from || filters.until) && <button className="text-link" type="button" onClick={() => change({ from: "", until: "" })}>Clear dates</button>}
          </div>
          {dateError && <p className="error-notice notice" role="alert">Enter a valid date range. The start date must be on or before the end date.</p>}
        </form>
        <div className="enquiry-result-tools">
          <div role="status">{busy ? "Loading enquiries…" : !error && !dateError && `${page?.matchingCount ?? 0} ${page?.matchingCount === 1 ? "enquiry" : "enquiries"}`}</div>
          <div>
            {filtered && <button className="text-link" type="button" onClick={reset}><X size={14} aria-hidden="true" /> Clear filters</button>}
            <label className="enquiry-sort"><ArrowDownUp size={15} aria-hidden="true" />
              <select aria-label="Sort enquiries" value={filters.order} onChange={(event) => change({ order: event.target.value })}>
                <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
              </select>
            </label>
          </div>
        </div>
        {error && <div className="notice error-notice" role="alert">Enquiries couldn’t be loaded.
          <button type="button" className="button button-outline" onClick={() => setRequest({ ...request })}>Try again</button>
        </div>}
        {!dateError && (!busy || cursor) && (!error || cursor) && page && <>
          {page.enquiries.length === 0 ? <div className="panel enquiry-empty">
            <span className="enquiry-mark"><Inbox size={24} aria-hidden="true" /></span>
            <h2>{filtered ? "No matching enquiries" : "No customer enquiries yet"}</h2>
            <p>{filtered ? "Try another search or clear your filters." : "Enquiries will appear here when customers submit one from your published quotation."}</p>
            {filtered && <button type="button" className="button button-outline" onClick={reset}>Clear filters</button>}
          </div> : <ul className="enquiry-list">
            {page.enquiries.map((item) => <li key={item.reference}>
              <button type="button" className="panel enquiry-row" aria-label={`Open enquiry from ${item.name}`}
                data-enquiry-reference={item.reference} onClick={() => setSelected(item)}>
                <span className="enquiry-avatar" aria-hidden="true">{enquiryInitials(item.name, profile.locale)}</span>
                <span className="enquiry-row-main"><strong>{item.name}</strong><span>{item.quoteTitle}</span></span>
                <span className="enquiry-row-meta">{enquirySourceLabels[item.source ?? "unknown"]}
                  <time dateTime={item.createdAt}>{formatWorkspaceTimestamp(item.createdAt, profile)}</time></span>
                <span className="enquiry-row-amount"><strong>{estimateLabel(item.totalCents, item.currency, item.estimate, profile.locale)}</strong>
                  <span className="enquiry-pill" data-status={item.followUp.status}>{enquiryStatusLabels[item.followUp.status]}</span>
                </span>
                <ChevronRight className="enquiry-chevron" size={17} aria-hidden="true" />
              </button>
            </li>)}
          </ul>}
          {page.nextCursor && <button type="button" className="button button-outline enquiry-show-more" disabled={busy || error}
            onClick={() => setRequest({ filters, cursor: page.nextCursor })}>Show more enquiries</button>}
        </>}
      </section>
    </div>
    {selected && <EnquiryDetail key={selected.reference} item={selected} workspaceId={workspaceId} profile={profile}
      heading={heading} onSaved={saved} close={() => { returningReference.current = selected.reference; setSelected(undefined); }} />}
  </div>;
}
