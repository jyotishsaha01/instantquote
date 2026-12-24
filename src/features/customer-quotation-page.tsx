"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Check, CircleCheck, Clock, Download, FileText, Mail, MessageCircle, Phone } from "lucide-react";
import { quotationMailto, quotationShareToken, type CustomerQuotation, type SharedQuotationDocument } from "../domain/quotation-share";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { quotationPdfAppearance } from "../domain/quotation-pdf-settings";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { CustomerBooking } from "./customer-booking";
import { saveQuotationPdf } from "./quotation-file";

type ViewState = { status: "loading" | "unavailable" | "error" } |
  { status: "ready"; document: SharedQuotationDocument; token: string; assets?: Partial<Record<"logo" | "cover", string>> };
type Action = "view" | "logo" | "cover" | "pdf" | "accept";

function fetchQuotation(token: string, action: Action, signal: AbortSignal, quotation?: CustomerQuotation) {
  return fetch("/api/public-quotations/access", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, action, ...(quotation && {
      revision: quotation.revision, totalCents: quotation.totalCents, currency: quotation.currency, acknowledged: true,
    }) }),
    credentials: "omit", cache: "no-store", signal,
  });
}

export function CustomerQuotationPage() {
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let request: AbortController | undefined;
    const assets: Partial<Record<"logo" | "cover", string>> = {};
    let timer: number | undefined;

    function reset() {
      request?.abort();
      for (const asset of ["logo", "cover"] as const) {
        if (assets[asset]) URL.revokeObjectURL(assets[asset]);
        delete assets[asset];
      }
      if (timer !== undefined) window.clearTimeout(timer);
    }

    async function load() {
      reset();
      setView({ status: "loading" });
      const token = window.location.hash.slice(1);
      if (!quotationShareToken.test(token)) {
        setView({ status: "unavailable" });
        return;
      }
      const controller = new AbortController();
      request = controller;

      try {
        const response = await fetchQuotation(token, "view", controller.signal);
        if (!response.ok) {
          if (!controller.signal.aborted) setView({ status: response.status === 404 ? "unavailable" : "error" });
          return;
        }
        const issued: SharedQuotationDocument = await response.json();
        if (controller.signal.aborted) return;
        setView({ status: "ready", document: issued, token });
        // After the acceptance deadline, read again for the server's expired state.
        const deadline = Date.parse(issued.status === "active" ? issued.expiresAt : issued.viewUntil);
        const delay = deadline - issued.serverTime;
        const boundedDelay = Math.min(Math.max(delay, 500), 2_147_000_000);
        timer = window.setTimeout(load, boundedDelay);
        await Promise.allSettled((["logo", "cover"] as const).map(async (asset) => {
          if (!(asset === "logo" ? issued.quotation.hasLogo : issued.quotation.hasCover) || controller.signal.aborted) return;
          const response = await fetchQuotation(token, asset, controller.signal);
          if (!response.ok || response.headers.get("content-type") !== "image/webp") return;
          const image = await response.blob();
          if (!controller.signal.aborted) assets[asset] = URL.createObjectURL(image);
        }));
        if (!controller.signal.aborted) setView((current) => current.status === "ready" && current.token === token
          ? { ...current, assets: { ...assets } } : current);
      } catch {
        if (!controller.signal.aborted) setView({ status: "error" });
      }
    }

    function restore(event: PageTransitionEvent) { if (event.persisted) void load(); }
    void load();
    window.addEventListener("hashchange", load);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("hashchange", load);
      window.removeEventListener("pageshow", restore);
      reset();
    };
  }, [retry]);

  if (view.status === "ready") return <CustomerDocument key={view.token} issued={view.document} token={view.token} assets={view.assets}
    onUnavailable={() => setView({ status: "unavailable" })} />;
  return <main className="private-quotation-shell">
    <section className="panel private-quote-unavailable" aria-labelledby="customer-quotation-title">
      <h1 id="customer-quotation-title">Quotation</h1>
      {view.status === "loading" && <p role="status">Loading quotation…</p>}
      {view.status === "unavailable" && <p role="status">This quotation link is unavailable. Ask the business for a new link.</p>}
      {view.status === "error" && <>
        <p role="alert">The quotation could not be loaded. Try again.</p>
        <button type="button" className="button button-outline" onClick={() => setRetry((count) => count + 1)}>Try again</button>
      </>}
    </section>
  </main>;
}

function QuotationFacts({ quotation, withValidity = false }: { quotation: CustomerQuotation; withValidity?: boolean }) {
  return <dl className="private-quote-facts">
    <div><dt>Quotation reference</dt><dd>{quotation.id}</dd></div>
    <div><dt>Version</dt><dd>{quotation.revision}</dd></div>
    {withValidity
      ? <div><dt>Valid through</dt><dd><time dateTime={quotation.validUntil}>{new Intl.DateTimeFormat(quotation.locale,
        { dateStyle: "medium", timeZone: "UTC" }).format(new Date(quotation.validUntil))}</time></dd></div>
      : <div><dt>Quotation total</dt><dd>{money(quotation.totalCents, quotation.currency, quotation.locale)} {quotation.currency}</dd></div>}
  </dl>;
}

function QuotationContact({ quotation, options, heading }: {
  quotation: CustomerQuotation; options: SharedQuotationDocument["options"]; heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [message, setMessage] = useState(`Hello, I’d like to discuss quotation ${quotation.id}, version ${quotation.revision}. Thank you.`);
  const [feedback, setFeedback] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const subject = `Quotation ${quotation.id} · Version ${quotation.revision}`;
  const canMessage = Boolean(options.email || options.whatsapp);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message || subject);
      setFeedback(canMessage ? "Message copied." : "Quotation reference copied.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback(canMessage ? "Copy the selected message, or use the contact options above." : "You can select and copy the reference above.");
    }
  }

  return <section className="private-quote-card private-quote-contact" aria-labelledby="quote-contact-heading">
    <h2 id="quote-contact-heading" tabIndex={-1} ref={heading}>Discuss with us</h2>
    <p>Quotation {quotation.id} · Version {quotation.revision}</p>
    <div className="private-quote-actions">
      {options.email && <a className="button private-quote-outline" href={quotationMailto(options.email, subject, message)}>
        <Mail size={17} aria-hidden="true" /> Email</a>}
      {options.whatsapp && <a className="button private-quote-outline" target="_blank" rel="noreferrer"
        href={`https://wa.me/${options.whatsapp.slice(1)}?text=${encodeURIComponent(message.toWellFormed())}`}>
        <MessageCircle size={17} aria-hidden="true" /> WhatsApp</a>}
      {options.phone && <a className="button private-quote-outline" href={`tel:${options.phone}`}>
        <Phone size={17} aria-hidden="true" /> Call {options.phone}</a>}
    </div>
    {canMessage && <label className="private-quote-message">Your message
      <textarea ref={field} rows={3} maxLength={500} value={message} onChange={(event) => { setMessage(event.target.value); setFeedback(""); }} />
    </label>}
    <button type="button" className="private-quote-link" onClick={() => void copy()}>{canMessage ? "Copy message" : "Copy quotation reference"}</button>
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

function CustomerDocument({ issued, token, assets, onUnavailable }: {
  issued: SharedQuotationDocument; token: string; assets?: Partial<Record<"logo" | "cover", string>>; onUnavailable: () => void;
}) {
  const { quotation } = issued;
  const [decision, setDecision] = useState({ status: issued.status, acceptedAt: issued.acceptedAt, acceptanceEnabled: issued.options.acceptanceEnabled });
  const [step, setStep] = useState<"quotation" | "confirm" | "thanks">("quotation");
  const [checked, setChecked] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [pdf, setPdf] = useState("");
  const [busy, setBusy] = useState<"view-pdf" | "download" | "accept" | null>(null);
  const [error, setError] = useState("");
  const action = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const accept = useRef<HTMLButtonElement>(null);
  const contact = useRef<HTMLHeadingElement>(null);
  const pdfHeading = useRef<HTMLHeadingElement>(null);
  const pdfButton = useRef<HTMLButtonElement>(null);
  const restorePdfFocus = useRef(false);
  const focusAccept = useRef(false);

  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);
  useEffect(() => {
    if (step !== "quotation") heading.current?.focus();
    else if (focusAccept.current) {
      (accept.current ?? heading.current)?.focus();
      focusAccept.current = false;
    }
  }, [step]);
  useEffect(() => { if (showContact) contact.current?.focus(); }, [showContact]);
  useLayoutEffect(() => {
    if (pdf) pdfHeading.current?.focus();
    else if (restorePdfFocus.current) {
      restorePdfFocus.current = false;
      pdfButton.current?.focus();
    }
  }, [pdf]);

  async function act(next: NonNullable<typeof busy>) {
    if (action.current || (next === "accept" && !checked)) return;
    const controller = new AbortController();
    action.current = controller;
    setBusy(next);
    setError("");
    try {
      const response = await fetchQuotation(token, next === "accept" ? "accept" : "pdf", controller.signal, next === "accept" ? quotation : undefined);
      if (controller.signal.aborted) return;
      if (response.status === 404 && next === "accept") { onUnavailable(); return; }
      if (next === "download") {
        await saveQuotationPdf(response, `quotation-${quotation.id}-r${quotation.revision}.pdf`);
      } else if (next === "view-pdf") {
        if (!response.ok || response.headers.get("content-type") !== "application/pdf") throw new Error("The PDF could not be opened. Try again.");
        const blob = await response.blob();
        if (!controller.signal.aborted) setPdf(URL.createObjectURL(blob));
      } else {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 409) {
          if (result.code === "expired" || result.code === "superseded") {
            setDecision({ ...decision, status: result.code });
            focusAccept.current = true;
            setStep("quotation");
            return;
          }
          if (result.code === "disabled") {
            setDecision({ ...decision, acceptanceEnabled: false });
            focusAccept.current = true;
            setStep("quotation");
            setError("Online acceptance is unavailable. Contact the business to discuss this quotation.");
            return;
          }
        }
        if (!response.ok || typeof result.acceptedAt !== "string") {
          throw new Error(result.error ?? "The quotation could not be accepted. Try again.");
        }
        setDecision({ ...decision, status: "accepted", acceptedAt: result.acceptedAt });
        setShowContact(false);
        setStep("thanks");
      }
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "The request could not be completed. Try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(null);
      action.current = null;
    }
  }

  function discuss() {
    if (showContact) contact.current?.focus();
    else setShowContact(true);
  }

  const hasContact = Boolean(issued.options.email || issued.options.phone || issued.options.whatsapp);
  const theme = resolveBrandTheme(quotation.brandColor, quotation.branding);
  const brand = quotationPdfAppearance(quotation);
  const wedding = Boolean(brand.tagline);
  const initials = quotation.businessName.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0]).join("");
  const accepted = decision.status === "accepted";
  const canAccept = decision.status === "active" && decision.acceptanceEnabled;
  const firstName = quotation.customerName.trim().split(/\s+/)[0];
  const discussButton = hasContact && <button type="button" className="button private-quote-outline" onClick={discuss}>
    <MessageCircle size={17} aria-hidden="true" /> Discuss with us</button>;
  const pdfActions = <div className="private-quote-actions">
    <button ref={pdfButton} type="button" className="button private-quote-outline" disabled={busy !== null}
      onClick={() => pdf ? pdfHeading.current?.focus() : void act("view-pdf")}><FileText size={17} aria-hidden="true" />
      {busy === "view-pdf" ? "Opening PDF…" : "View PDF"}</button>
    <button type="button" className="button private-quote-outline" disabled={busy !== null} onClick={() => void act("download")}>
      <Download size={17} aria-hidden="true" /> {busy === "download" ? "Preparing PDF…" : "Download PDF"}</button>
  </div>;

  return <main className="private-quotation-shell" style={brandPresentation(theme) as CSSProperties} data-wedding={wedding}>
    <article className="private-quote-document" aria-labelledby="customer-quotation-title">
      <header className="private-quote-brand">
        {assets?.logo ? <img className="private-quote-logo" src={assets.logo} alt="" /> :
          <span className="private-quote-monogram" aria-hidden="true">{wedding && quotation.businessName === "Eleanor & Lucas" ? "E&L" : initials}</span>}
        <p>{quotation.businessName}</p>
        {brand.industry && <span>{brand.industry}</span>}
        {brand.tagline && <em>{brand.tagline}</em>}
      </header>
      {assets?.cover && step === "quotation" && <img className="private-quote-cover" src={assets.cover} alt="" />}
      <div className="private-quote-content">
        {step === "quotation" && <>
          <header className="private-quote-intro">
            <p>Prepared exclusively for {quotation.customerName}</p>
            <h1 id="customer-quotation-title" ref={heading} tabIndex={-1}>{quotation.title}</h1>
          </header>
          <QuotationFacts quotation={quotation} withValidity />
          {decision.status !== "active" && <div className="private-quote-status" role="status">
            {accepted ? <CircleCheck size={21} aria-hidden="true" /> : <Clock size={21} aria-hidden="true" />}
            <div><strong>{accepted ? "Quotation already accepted" : decision.status === "expired" ? "This quotation has expired" : "A newer quotation is available"}</strong>
              <p>{accepted && decision.acceptedAt ? <>Accepted on <time dateTime={decision.acceptedAt}>
                {formatWorkspaceTimestamp(decision.acceptedAt, quotation)}</time>.</>
                : decision.status === "expired" ? "Contact the business if you’d like an updated quotation."
                : "Contact the business for the latest version. This copy is available for your records."}</p></div>
          </div>}
          {issued.introduction && <p className="private-quote-copy whitespace-pre-wrap">{issued.introduction}</p>}
          <section className="private-quote-card" aria-label="Itemized pricing">
            <h2>Your quotation</h2>
            <dl className="private-quote-items">{quotation.lines.map((line, index) => <div key={index}>
              <dt>{line.itemLabel ?? line.label}{line.quantity !== undefined && line.unitCents !== undefined &&
                <small>{line.quantity} × {money(line.unitCents, quotation.currency, quotation.locale)}</small>}</dt>
              <dd>{money(line.cents, quotation.currency, quotation.locale)}</dd>
            </div>)}</dl>
            <div className="private-quote-total"><span>Total quotation amount</span>
              <strong>{money(quotation.totalCents, quotation.currency, quotation.locale)} <small>{quotation.currency}</small></strong></div>
            {quotation.estimateDetails?.depositCents !== undefined && <p className="private-quote-deposit">
              Indicative deposit · {money(quotation.estimateDetails.depositCents, quotation.currency, quotation.locale)}. Included in the total.</p>}
          </section>
          {quotation.terms && <section className="private-quote-terms">
            <h2>Quotation terms</h2><p className="whitespace-pre-wrap">{quotation.terms}</p>
          </section>}
          <div className="private-quote-actions">
            {canAccept && <button ref={accept} type="button" className="button brand-button" disabled={busy !== null} onClick={() => {
              setChecked(false); setShowContact(false); setPdf(""); setError(""); setStep("confirm");
            }}><Check size={18} aria-hidden="true" /> Accept quotation</button>}
            {discussButton}
          </div>
          {pdfActions}
          {quotation.businessDetails && <footer className="private-quote-business">
            {quotation.businessDetails.address && <p className="whitespace-pre-line">{quotation.businessDetails.address}</p>}
            {quotation.businessDetails.website && <p>{quotation.businessDetails.website}</p>}
            {quotation.businessDetails.taxRegistration && <p>Tax registration {quotation.businessDetails.taxRegistration}</p>}
          </footer>}
        </>}
        {step === "confirm" && <section className="private-quote-card private-quote-confirm">
          <h1 id="customer-quotation-title" ref={heading} tabIndex={-1}>Confirm your acceptance</h1>
          <p>Review the version and total for {quotation.customerName}.</p>
          <QuotationFacts quotation={quotation} />
          {quotation.terms && <details><summary>Read the quotation terms</summary><p className="whitespace-pre-wrap">{quotation.terms}</p></details>}
          <label className="private-quote-check"><input type="checkbox" checked={checked} disabled={busy === "accept"}
            onChange={(event) => setChecked(event.target.checked)} /> I have reviewed the quotation and its terms</label>
          <div className="private-quote-actions">
            <button type="button" className="button brand-button" disabled={!checked || busy !== null} onClick={() => void act("accept")}>
              <Check size={17} aria-hidden="true" /> {busy === "accept" ? "Recording acceptance…" : "Confirm acceptance"}</button>
            <button type="button" className="private-quote-link" disabled={busy !== null} onClick={() => {
              focusAccept.current = true; setError(""); setStep("quotation");
            }}><ArrowLeft size={16} aria-hidden="true" /> Go back</button>
          </div>
        </section>}
        {step === "thanks" && <section className="private-quote-card private-quote-thanks">
          <CircleCheck className="private-quote-success" size={39} aria-hidden="true" />
          <h1 id="customer-quotation-title" ref={heading} tabIndex={-1}>Thank you, {firstName}!</h1>
          <p>Your quotation acceptance has been recorded.</p>
          <QuotationFacts quotation={quotation} />
          <p><strong>Accepted</strong>{decision.acceptedAt && <> · <time dateTime={decision.acceptedAt}>
            {formatWorkspaceTimestamp(decision.acceptedAt, quotation)}</time></>}</p>
          <div className="private-quote-actions">{discussButton}</div>
          {pdfActions}
        </section>}
        {accepted && <CustomerBooking token={token} quotation={quotation} discuss={hasContact ? discuss : undefined} />}
        {error && <p role="alert" className="notice error-notice">{error}</p>}
        {pdf && <section className="private-quote-card private-quote-pdf">
          <h2 tabIndex={-1} ref={pdfHeading}>Issued quotation PDF</h2>
          <div className="private-quote-actions">
            <a className="button private-quote-outline" href={pdf} target="_blank" rel="noreferrer">Open PDF in a new tab</a>
            <button type="button" className="private-quote-link" onClick={() => { restorePdfFocus.current = true; setPdf(""); }}>Close PDF</button>
          </div>
          <iframe title="Issued quotation PDF" src={pdf} />
        </section>}
        {showContact && hasContact && <QuotationContact quotation={quotation} options={issued.options} heading={contact} />}
      </div>
    </article>
  </main>;
}
