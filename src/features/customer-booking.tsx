"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, CalendarDays, CircleCheck, Clock, FileText, MapPin, UserRound } from "lucide-react";
import {
  bookingDetails, bookingKinds, bookingStatusLabels, bookingTimes, formatBookingDate,
  type BookingDetails, type BookingOffer, type BookingRequest, type BookingTime,
} from "../domain/booking";
import { money } from "../domain/quote";
import type { CustomerQuotation } from "../domain/quotation-share";

type BookingResult = { request?: BookingRequest; offer?: BookingOffer; error?: string; field?: string };

function send(token: string, signal: AbortSignal, details?: BookingDetails) {
  return fetch("/api/public-quotations/booking", {
    method: "POST", credentials: "omit", cache: "no-store", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, ...(details && { details }) }),
  });
}

export function CustomerBooking({ token, quotation, discuss }: {
  token: string; quotation: CustomerQuotation; discuss?: () => void;
}) {
  const [result, setResult] = useState<BookingResult>();
  const [details, setDetails] = useState<BookingDetails>({ date: "", time: null, location: null, notes: null });
  const [step, setStep] = useState<"invite" | "details" | "review" | "received">("invite");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badDate, setBadDate] = useState(false);
  const [retry, setRetry] = useState(0);
  const nextAction = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const submit = useRef<AbortController | null>(null);
  const returnFocus = useRef(false);
  const { offer, request } = result ?? {};

  useEffect(() => {
    const controller = new AbortController();
    let active = false;
    async function load(initial = false) {
      if (active || (!initial && document.hidden)) return;
      active = true;
      try {
        const response = await send(token, controller.signal);
        if (response.status === 404) {
          if (!controller.signal.aborted) setResult({});
          return;
        }
        if (!response.ok) throw new Error();
        const value: BookingResult = await response.json();
        if (!controller.signal.aborted) setResult((current) => current?.request && value.request &&
          current.request.version > value.request.version ? current : value);
        if (initial && !controller.signal.aborted) setError("");
      } catch {
        if (initial && !controller.signal.aborted) setError("Booking options couldn’t be checked. Try again.");
      } finally { active = false; }
    }
    if (!request) void load(true);
    const working = request?.status === "pending" || request?.status === "confirmed";
    const refresh = () => { if (working) void load(); };
    const timer = working ? window.setInterval(refresh, 15000) : undefined;
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [token, retry, request?.status]);

  useEffect(() => () => submit.current?.abort(), []);
  useEffect(() => {
    if (step !== "invite") (badDate ? dateField.current : heading.current)?.focus();
    else if (returnFocus.current) nextAction.current?.focus();
  }, [step, badDate]);

  async function submitRequest() {
    if (submit.current || !offer) return;
    const controller = new AbortController();
    submit.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await send(token, controller.signal, details);
      const saved: BookingResult = await response.json();
      if (controller.signal.aborted) return;
      if (saved.request && (response.ok || response.status === 409)) {
        setResult(saved);
        setStep("received");
        return;
      }
      if (saved.field === "date") {
        setBadDate(true);
        setStep("details");
      }
      setError(saved.error ?? "The request couldn’t be saved. Try again.");
    } catch {
      if (!controller.signal.aborted) setError("The request couldn’t be saved. Try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      submit.current = null;
    }
  }

  if (!offer && !request) return error ? <section className="private-quote-card">
    <p role="alert">{error}</p><button type="button" className="private-quote-link" onClick={() => setRetry((count) => count + 1)}>Retry booking options</button>
  </section> : null;

  if (request) {
    const label = request.status === "pending" ? "Request received!" : request.status === "confirmed" ? "Your booking is confirmed!"
      : request.status === "unavailable" ? "Let’s find another date" : "Booking cancelled";
    return <section className="private-quote-card private-quote-thanks customer-booking" aria-label="Booking status" data-booking-status={request.status}>
      {request.status === "confirmed" || request.status === "pending" ? <CircleCheck className="private-quote-success" size={35} aria-hidden="true" /> : <CalendarDays size={31} aria-hidden="true" className="private-quote-success" />}
      <h2 ref={heading} tabIndex={-1}>{label}</h2>
      <p role="status">{bookingStatusLabels[request.status]}</p>
      <p>{request.status === "pending" ? "The business will review your preferred date and follow up to confirm availability."
        : request.status === "confirmed" ? "The business has confirmed your booking."
          : request.status === "unavailable" ? "The business couldn’t accommodate that date. Get in touch to discuss an alternative."
            : "Get in touch with the business if you have any questions."}</p>
      <dl className="private-quote-facts">
        <div><dt>Booking reference</dt><dd>{request.id}</dd></div>
        <div><dt>{request.status === "confirmed" ? "Booking date" : bookingKinds[request.kind].date}</dt><dd>{formatBookingDate(request.date, quotation.locale)}</dd></div>
        <div><dt>Time preference</dt><dd>{request.time ? bookingTimes[request.time] : "Any time"}</dd></div>
      </dl>
      {discuss && <div className="private-quote-actions">
        <button type="button" className="button private-quote-outline" onClick={discuss}>Discuss with us</button>
      </div>}
    </section>;
  }

  if (!offer) return null;
  const settings = offer.settings;
  const labels = bookingKinds[settings.kind];
  const wedding = settings.kind === "wedding";

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offer) return;
    const validated = bookingDetails(details);
    if (!validated || validated.date < offer.today) {
      setBadDate(true);
      dateField.current?.focus();
      setError("Enter a valid date and check the optional details.");
      return;
    }
    setDetails(validated);
    setError("");
    setStep("review");
  }

  if (step === "invite") return <section className="private-quote-card private-quote-status customer-booking" aria-label="Request a booking">
    <CalendarDays size={23} aria-hidden="true" />
    <h2>{wedding ? "Let’s plan your special day" : labels.label}</h2>
    <p>Share your preferred date and the business will check availability.</p>
    <div className="private-quote-actions">
      <button ref={nextAction} type="button" className="button brand-button" onClick={() => {
        setDetails({ date: offer.preferredDate ?? "", time: null, location: offer.preferredLocation ?? null, notes: null });
        setStep("details");
      }}>Request a booking</button>
    </div>
  </section>;

  return <section className="private-quote-card customer-booking" aria-labelledby="booking-request-title">
    <h2 ref={heading} id="booking-request-title" tabIndex={-1}>{step === "review" ? "Review your booking request"
      : wedding ? "Tell us about your special day" : labels.label}</h2>
    {step === "details" ? <form className="customer-booking-fields" onSubmit={review}>
      <div className="customer-booking-grid">
        <label className="input-field"><span>{labels.date}</span>
          <input ref={dateField} required type="date" value={details.date} min={offer.today} max="9999-12-31"
            aria-invalid={badDate || undefined} aria-describedby="booking-time-zone"
            onChange={(event) => { setDetails({ ...details, date: event.target.value }); setBadDate(false); setError(""); }} />
        </label>
        {settings.time && <label className="input-field"><span>Time preference (optional)</span>
          <select value={details.time ?? ""} onChange={(event) => setDetails({ ...details, time: event.target.value as BookingTime || null })}>
            <option value="">Any time</option>
            {Object.entries(bookingTimes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>}
      </div>
      <p id="booking-time-zone">Service time zone · {quotation.timeZone.replaceAll("_", " ")}</p>
      {settings.location && <label className="input-field"><span>{labels.location} (optional)</span>
        <input value={details.location ?? ""} maxLength={160} onChange={(event) => setDetails({ ...details, location: event.target.value })} /></label>}
      {settings.notes && <label className="input-field"><span>Additional information (optional)</span>
        <textarea value={details.notes ?? ""} rows={3} maxLength={500} onChange={(event) => setDetails({ ...details, notes: event.target.value })} /></label>}
      <div className="private-quote-status"><Clock size={19} aria-hidden="true" /><div><strong>A little note about availability</strong>
        <p>The business will check your preferred date and confirm separately.</p></div></div>
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      <div className="private-quote-actions">
        <button type="submit" className="button brand-button">Review booking request</button>
        <button type="button" className="private-quote-link" onClick={() => { setError(""); setBadDate(false); returnFocus.current = true; setStep("invite"); }}>
          <ArrowLeft size={16} aria-hidden="true" /> Go back</button>
      </div>
    </form> : <>
      <dl className="customer-booking-review">
        <div><UserRound size={17} aria-hidden="true" /><dt>Customer</dt><dd>{quotation.customerName}</dd></div>
        <div><CalendarDays size={17} aria-hidden="true" /><dt>{labels.date}</dt><dd>{formatBookingDate(details.date, quotation.locale)}</dd></div>
        <div><Clock size={17} aria-hidden="true" /><dt>Time preference</dt><dd>{details.time ? bookingTimes[details.time] : "Any time"} · {quotation.timeZone.replaceAll("_", " ")}</dd></div>
        {details.location && <div><MapPin size={17} aria-hidden="true" /><dt>{labels.location}</dt><dd>{details.location}</dd></div>}
        <div><FileText size={17} aria-hidden="true" /><dt>Accepted quotation</dt>
          <dd>{quotation.title} · Version {quotation.revision} · {money(quotation.totalCents, quotation.currency, quotation.locale)} {quotation.currency}</dd></div>
      </dl>
      {details.notes && <p className="whitespace-pre-wrap">{details.notes}</p>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      <div className="private-quote-actions">
        <button type="button" className="button brand-button" disabled={busy} onClick={() => void submitRequest()}>
          {busy ? "Submitting request…" : "Submit booking request"}</button>
        <button type="button" className="private-quote-link" disabled={busy} onClick={() => { setError(""); setStep("details"); }}>
          <ArrowLeft size={16} aria-hidden="true" /> Edit details</button>
      </div>
    </>}
  </section>;
}
