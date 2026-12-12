"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Mail, Phone } from "lucide-react";
import { bookingKinds, bookingStatusLabels, bookingTimes, formatBookingDate, type BookingDashboard, type BookingRecord, type BookingStatus } from "../domain/booking";
import type { BusinessProfile } from "../domain/business-profile";
import { emailKinds,emailStates } from "../domain/transactional-email";
import { quotationMailto } from "../domain/quotation-share";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";

async function bookingResource<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Booking requests couldn’t be loaded.");
  return body;
}

export function WorkspaceBookings({ profile }: { profile: BusinessProfile }) {
  const url = `/api/workspaces/${profile.id}/bookings`;
  const requested = useSearchParams().get("booking");
  const initial = useRef(requested && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requested) ? requested : null);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<BookingDashboard>();
  const [record, setRecord] = useState<BookingRecord>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [cancel, setCancel] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const listFocus = useRef<HTMLHeadingElement>(null);
  const opening = useRef<AbortController | null>(null);
  const change = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = false;
    async function load(background = false) {
      if (active || (background && document.hidden)) return;
      active = true;
      try {
        const result = await bookingResource<BookingDashboard>(url + "?page=" + page, { signal: controller.signal });
        if (!controller.signal.aborted) setList(result);
      } catch (problem) {
        if (!controller.signal.aborted && !background) setError((problem as Error).message);
      } finally { active = false; }
    }
    void load();
    const revisit = () => { if (!record) void load(true); };
    const timer = window.setInterval(revisit, 15000);
    document.addEventListener("visibilitychange", revisit);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", revisit);
    };
  }, [url, page, refresh, Boolean(record)]);

  useEffect(() => () => { opening.current?.abort(); change.current?.abort(); }, []);
  useEffect(() => { if (record) heading.current?.focus(); }, [record?.id]);
  useEffect(() => {
    if (initial.current) {
      const id = initial.current;
      initial.current = null;
      void open(id);
    }
  }, [url]);

  async function open(id: string) {
    if (opening.current) return;
    const controller = new AbortController();
    opening.current = controller;
    setBusy(true);
    setError("");
    setCancel(false);
    try {
      const opened = await bookingResource<BookingRecord>(url + "?booking=" + id, { signal: controller.signal });
      if (!controller.signal.aborted) setRecord(opened);
    } catch (problem) {
      if (!controller.signal.aborted) setError((problem as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      opening.current = null;
    }
  }

  async function decide(status: Exclude<BookingStatus, "pending">) {
    if (!record || change.current) return;
    const controller = new AbortController();
    change.current = controller;
    setBusy(true);
    setError("");
    try {
      await bookingResource(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ booking: record.id, version: record.version, status }),
      });
      const current = await bookingResource<BookingRecord>(url + "?booking=" + record.id, { signal: controller.signal });
      if (!controller.signal.aborted) { setRecord(current); setCancel(false); setRefresh((count) => count + 1); }
    } catch (problem) {
      if (!controller.signal.aborted) setError((problem as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      change.current = null;
    }
  }

  return <div className="quotation-management view-stack workspace-bookings">
    <header className="view-heading">
      <div className="enquiry-heading-title"><span className="enquiry-mark"><CalendarDays size={24} aria-hidden="true" /></span><div>
        <h1 ref={listFocus} tabIndex={-1}>Booking requests</h1><p>{profile.name}</p>
      </div></div>
    </header>
    {error && <div role="alert" className="notice error-notice">{error} <button type="button" disabled={busy} className="text-link"
      onClick={() => { if (record) void open(record.id); else { setError(""); setRefresh((count) => count + 1); } }}>Reload</button></div>}
    {record ? <>
      <button type="button" disabled={busy} className="text-link quotation-back" onClick={() => {
        setError(""); setRecord(undefined); setCancel(false); listFocus.current?.focus();
      }}><ArrowLeft size={16} aria-hidden="true" /> All booking requests</button>
      <section className="panel booking-owner-detail" aria-label="Booking details">
        <div className="booking-owner-header">
          <div><h2 ref={heading} tabIndex={-1}>{record.customer}</h2><p>{record.title} · {bookingKinds[record.kind].label}</p></div>
          <strong className="enquiry-pill" role="status">{bookingStatusLabels[record.status]}</strong>
        </div>
        <dl className="booking-owner-facts">
          <div><dt>Booking reference</dt><dd>{record.id}</dd></div>
          <div><dt>{bookingKinds[record.kind].date}</dt><dd>{formatBookingDate(record.date, record.locale)}</dd></div>
          <div><dt>Time preference</dt><dd>{record.time ? bookingTimes[record.time] : "Any time"} · {record.timeZone.replaceAll("_", " ")}</dd></div>
          {record.location && <div><dt>{bookingKinds[record.kind].location}</dt><dd>{record.location}</dd></div>}
          {record.email && <div><dt>Email</dt><dd>{record.email}</dd></div>}
          {record.phone && <div><dt>Telephone</dt><dd>{record.phone}</dd></div>}
          <div><dt>Accepted quotation</dt><dd>{money(record.totalCents, record.currency, record.locale)} {record.currency} · Version {record.revision}</dd></div>
          <div><dt>Quotation reference</dt><dd><Link className="text-link" href={`/app/quotations?quote=${record.quotationId}`}>{record.quotationId}</Link></dd></div>
          {record.enquiryId && <div><dt>Original enquiry</dt><dd><Link className="text-link" href={`/app/leads?reference=${record.enquiryId}`}>{record.enquiryId}</Link></dd></div>}
          {record.notes && <div><dt>Additional information</dt><dd className="whitespace-pre-wrap">{record.notes}</dd></div>}
        </dl>
        {record.status === "pending" && <>
          <p className="notice">Check your actual availability before confirming this request.</p>
          <div className="inline-actions flex-wrap">
            <button type="button" className="button button-primary" disabled={busy} onClick={() => void decide("confirmed")}>Confirm booking</button>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => void decide("unavailable")}>Date unavailable</button>
          </div>
        </>}
        {record.status === "confirmed" && (cancel ? <>
          <p>Cancel this confirmed booking? The customer’s private quotation will show that it was cancelled.</p>
          <div className="inline-actions flex-wrap">
            <button type="button" className="button button-outline" disabled={busy} onClick={() => void decide("cancelled")}>Confirm cancellation</button>
            <button type="button" className="text-link" disabled={busy} onClick={() => setCancel(false)}>Keep booking</button>
          </div>
        </> : <button type="button" className="text-link justify-self-start" disabled={busy} onClick={() => setCancel(true)}>Cancel booking</button>)}
        {record.transactionalEmails?.length && <details><summary>Email notifications</summary>
          {record.transactionalEmails.map((job)=><p key={job.kind}>{emailKinds[job.kind]} · {emailStates[job.state]}</p>)}
        </details>}
        {(record.email || record.phone) && <div className="inline-actions flex-wrap">
          {record.email && <a className="button button-outline" href={quotationMailto(record.email, `Booking request ${record.id}`)}>
            <Mail size={17} aria-hidden="true" /> Email customer</a>}
          {record.phone && <a className="button button-outline" href={`tel:${record.phone}`}><Phone size={17} aria-hidden="true" /> Call customer</a>}
        </div>}
      </section>
      <section className="panel booking-owner-detail" aria-label="Booking history">
        <h2>Booking history</h2>
        <ol>{record.history.map((event) => <li key={event.version}><strong>{bookingStatusLabels[event.status]}</strong>
          <time dateTime={event.at}>{formatWorkspaceTimestamp(event.at, record)}</time></li>)}</ol>
      </section>
    </> : list ? <>
      <dl className="booking-owner-metrics">
        {([["Pending", list.pending], ["Confirmed", list.confirmed], ["Total", list.total]] as const).map(([label, count]) =>
          <div className="panel" key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
      </dl>
      <section className="panel quotation-list-panel" aria-label="Booking list">
        {list.total === 0 ? <p>No booking requests yet.</p> : <ul className="quotation-list">
          {list.requests.map((item) => <li key={item.id}>
            <span className="enquiry-mark"><CalendarDays size={17} aria-hidden="true" /></span>
            <div><strong>{item.customer}</strong><p>{item.title} · {formatBookingDate(item.date, item.locale)}</p>
              <p>{item.id}</p></div>
            <span className="enquiry-pill">{bookingStatusLabels[item.status]}</span>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => void open(item.id)}>View request</button>
          </li>)}
        </ul>}
        {(page > 1 || page * 20 < list.total) && <div className="inline-actions">
          {page > 1 && <button type="button" className="button button-outline" onClick={() => setPage(page - 1)}>Previous</button>}
          {page * 20 < list.total && <button type="button" className="button button-outline" onClick={() => setPage(page + 1)}>Next</button>}
        </div>}
      </section>
    </> : !error && <p role="status">Loading booking requests…</p>}
  </div>;
}
