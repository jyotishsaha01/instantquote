"use client";

import { useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { BrandIcon } from "../components/ui";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { groupPrefix, unavailableMatrixChoice } from "../domain/pricing-library";
import { RepeatableMeasurements } from "./repeatable-measurements";
import { tipAnswer, visibleQuoteFields } from "../domain/pricing-model";
import { defaultAnswers, estimateLabel, money, priceEstimate } from "../domain/quote";
import type { Answers, Currency, Quote } from "../domain/quote";
import type { PublicQuote } from "../domain/quote-publication";
import { enquiryEstimate } from "../domain/quote-enquiry";
import { useQuoteTraffic } from "./use-quote-traffic";
import type { QuoteEnquiryReceipt, QuoteEnquirySubmission } from "../domain/quote-enquiry";

type SampleEnquiry = { name: string; email: string; total: number; answers: { label: string; value: string }[] };

type SetupTest = {
  action: "pricing" | "enquiry";
  run: (answers: Answers) => Promise<Pick<QuoteEnquiryReceipt, "totalCents" | "currency" | "estimate">>;
};

export function QuoteForm({ quote: initialQuote, onEnquiry, publication, preview = false, setupTest }: {
  quote: Quote; onEnquiry?: (enquiry: SampleEnquiry) => void; publication?: { slug: string; version: number; embed?: boolean };
  preview?: boolean; setupTest?: SetupTest;
}) {
  const [changed, setChanged] = useState<Answers>({});
  const [tip, setTip] = useState("none");
  const [customTip, setCustomTip] = useState("");
  const [activePublication, setActivePublication] = useState<PublicQuote>();
  const [sampleSaved, setSampleSaved] = useState(false);
  const [receipt, setReceipt] = useState<QuoteEnquiryReceipt>();
  const [retrySubmission, setRetrySubmission] = useState<QuoteEnquirySubmission>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [verifiedEstimate, setVerifiedEstimate] = useState<Awaited<ReturnType<SetupTest["run"]>>>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const inFlight = useRef(false);
  const quote = activePublication?.quote ?? initialQuote;
  const theme = resolveBrandTheme(quote.color, quote.branding);
  const inputLocked = sending || Boolean(retrySubmission);
  const defaults = defaultAnswers(quote.fields);
  const answers = Object.fromEntries(quote.fields.map((field) => {
    const answer = changed[field.id];
    const valid = field.kind === "checkbox" ? typeof answer === "boolean"
      : typeof answer === "string" && (field.kind !== "select" || field.options.some((option) => option.id === answer));
    return [field.id, valid ? answer : defaults[field.id]];
  }));
  const library = quote.pricingModel?.library;
  const shownFields = visibleQuoteFields(quote.fields, answers, library);
  const groupRules = library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" ? [rule] : []) ?? [];
  const recurring = library?.rules.some((rule) => rule.enabled && rule.capability === "PC23");
  const measurementUnit = (id: string) => {
    const rule = library?.rules.find((entry) =>
      entry.enabled && entry.capability === "PC31" && (entry.length === id || entry.width === id));
    return rule?.capability === "PC31" ? rule.inputUnit : undefined;
  };
  const options = quote.pricingModel?.tip;
  const customAmount = customTip === "" ? 0 : parseDecimal(customTip, currencyDigits[quote.currency], options?.customMaximum ?? 0);
  const invalidTip = Boolean(options && tip === "custom" && customAmount === null);
  const visibleAnswers = Object.fromEntries(shownFields.map(({ id }) => [id, answers[id]]));
  for (const group of groupRules) {
    const key = groupPrefix + group.id;
    if (Object.hasOwn(changed, key)) visibleAnswers[key] = changed[key];
  }
  if (options && tip !== "none" && !invalidTip) visibleAnswers[tipAnswer] = tip === "custom" ? `custom:${customAmount}` : tip;
  const verified = quote.pricingModel && !invalidTip ? enquiryEstimate(quote, visibleAnswers) : null;
  const previewPrice = quote.pricingModel ? verified ? {
    total: verified.totalCents, lines: verified.lineItems, ...verified.estimate,
  } : null : priceEstimate(quote, visibleAnswers);
  const label = (cents: number) => money(cents, quote.currency, quote.locale);
  const set = (id: string, value: string | boolean) => {
    setChanged((current) => ({ ...current, [id]: value }));
    if (setupTest) setVerifiedEstimate(undefined);
  };
  const personalized = publication && Object.keys(changed).length > 0 && Boolean(verified ?? enquiryEstimate(quote, visibleAnswers));
  useQuoteTraffic(publication?.slug, activePublication?.version ?? publication?.version, Boolean(personalized || receipt));
  const Title = onEnquiry || publication ? "h1" : "h2";

  async function sendEnquiry(submission: QuoteEnquirySubmission) {
    if (!publication || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setRetrySubmission(undefined);
    setError("");
    try {
      const response = await fetch(`/api/public-quotes/${publication.slug}/enquiries`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission),
      });
      const result = await response.json();
      if (response.ok && result.receipt) {
        setReceipt(result.receipt);
        setName("");
        setEmail("");
      } else if (response.status === 409 && result.code === "stale") {
        const latest = result.publication as PublicQuote;
        const priorFields = new Map(quote.fields.map((field) => [field.id, field]));
        setChanged((edits) => Object.fromEntries(latest.quote.fields.flatMap((field) => {
          if (!Object.hasOwn(edits, field.id) || priorFields.get(field.id)?.kind !== field.kind) return [];
          const answer = edits[field.id];
          if (field.kind === "select" && !field.options.some(({ id }) => id === answer)) return [];
          return [[field.id, answer]];
        })));
        setActivePublication(latest);
        setTip("none");
        setCustomTip("");
        setConsent(false);
        setError(result.error);
      } else if (response.status >= 500 || response.ok) {
        throw new Error();
      } else {
        setError(result.error ?? "Check your details and try again.");
      }
    } catch {
      setRetrySubmission(submission);
      setError("We couldn’t confirm this enquiry. Retry the same submission to check whether it was received.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  async function testQuote(test: SetupTest) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError("");
    setVerifiedEstimate(undefined);
    try {
      setVerifiedEstimate(await test.run(visibleAnswers));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The test couldn’t be completed.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalidTip || !previewPrice) return;
    if (setupTest) { void testQuote(setupTest); return; }
    if (inputLocked || receipt || sampleSaved || !name.trim() || !email.trim()) return;
    const customer = new FormData(event.currentTarget);
    if (publication) {
      if (!consent || inFlight.current) return;
      void sendEnquiry({ version: activePublication?.version ?? publication.version, submissionKey: crypto.randomUUID(),
        name, email, answers: visibleAnswers, consent: true, website: String(customer.get("website") ?? "") });
      return;
    }
    if (!onEnquiry) return;
    const details = shownFields.map((field) => {
      const answer = answers[field.id];
      const value = field.kind === "select" ? field.options.find((option) => option.id === answer)?.label ?? ""
        : typeof answer === "boolean" ? (answer ? "Yes" : "No") : String(answer ?? "").trim();
      return { label: field.label, value };
    }).filter(({ value }) => value !== "");
    onEnquiry({ name: name.trim(), email: email.trim(), total: previewPrice.total ?? 0, answers: details });
    setSampleSaved(true);
  }

  return <section className="customer-card" data-branded={Boolean(quote.branding)} style={brandPresentation(theme) as CSSProperties}>
    {quote.cover && <img className="brand-cover" src={quote.cover} alt="" />}
    <div className="customer-brand"><BrandIcon logo={quote.logo} color={theme.primary} business={quote.business} /><strong>{quote.business.trim() || "Your business"}</strong></div>
    {receipt ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>Enquiry received</h1>
      {receipt.formalQuotationUrl ? <>
        <p>Your formal quotation from {quote.business} is ready. The total is <strong>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</strong>.</p>
        <a className="button brand-button" href={receipt.formalQuotationUrl}
          target={publication?.embed ? "_blank" : undefined} rel={publication?.embed ? "noopener noreferrer" : undefined}>View formal quotation <ArrowRight size={17} /></a>
      </> : <p>{quote.business} can review your enquiry.{receipt.totalCents !== null && <> Your saved estimate is <strong>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</strong>.</>}</p>}
      <p className="enquiry-reference">Reference {receipt.reference}</p>
    </div> : sampleSaved ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>Enquiry saved</h1><p>Your sample enquiry is now in the local workspace.</p>
      <button className="button button-outline" type="button" onClick={() => {
        setSampleSaved(false); setChanged({}); setName(""); setEmail("");
      }}>Start another quote</button>
    </div> : <>
      <Title>{quote.title.trim() || "Your service estimate"}</Title>
      <p className="customer-description">{quote.description || "Choose what you need to see your estimate."}</p>
      <form onSubmit={submit} className="customer-form">
        {shownFields.map((field) => <label key={field.id} className={field.kind === "checkbox" ? "check-field" : "input-field"}>
          {field.kind === "checkbox" ? <>
            <input type="checkbox" checked={answers[field.id] === true} required={field.required} disabled={inputLocked} onChange={(event) => set(field.id, event.target.checked)} />
            <span>{field.label || "Optional extra"}</span><span>{label(field.rate)}</span>
          </> : <>
            <span>{field.label || "Untitled field"}{(measurementUnit(field.id) || field.measure?.unit) && ` (${measurementUnit(field.id) ?? field.measure?.unit})`}</span>
            {field.kind === "date" && <small>Service date in {quote.timeZone ?? "the business time zone"}</small>}
            {field.kind === "select"
              ? <select value={String(answers[field.id] ?? "")} required={field.required} disabled={inputLocked} onChange={(event) => set(field.id, event.target.value)}>
                {field.options.length === 0 && <option value="">No options yet</option>}
                {field.options.map((option) => <option key={option.id} value={option.id}>{option.label || "Untitled option"}</option>)}
              </select>
              : <input type={field.kind === "quantity" ? "number" : field.kind === "date" ? "date" : "text"} min={field.kind === "quantity" ? 0 : undefined} max={field.kind === "quantity" ? 999 : undefined} step={field.kind === "quantity" ? (field.measure?.step ?? 1000) / 1000 : undefined} maxLength={field.kind === "text" ? 160 : undefined} required={field.required}
                value={String(answers[field.id] ?? "")} disabled={inputLocked} onChange={(event) => set(field.id, event.target.value)} />}
          </>}
        </label>)}
        {groupRules.map((group) => <RepeatableMeasurements key={group.id + ":" + (activePublication?.version ?? publication?.version ?? "")}
          rule={group} disabled={inputLocked} onChange={(value) => set(groupPrefix + group.id, value)} />)}
        {options && <div className="input-grid">
          <label className="input-field"><span>Voluntary tip</span><select disabled={inputLocked} value={tip} onChange={(event) => { setTip(event.target.value); setVerifiedEstimate(undefined); }}>
            <option value="none">No tip</option>
            {options.fixed.map((value) => <option key={value} value={`fixed:${value}`}>{label(value)}</option>)}
            {options.percentages.map((value) => <option key={value} value={`percent:${value}`}>{value / 100}% of pre-tax amount</option>)}
            {options.customMaximum > 0 && <option value="custom">Custom tip</option>}
          </select></label>
          {tip === "custom" && <label className="input-field"><span>Custom tip ({quote.currency})</span>
            <input inputMode="decimal" value={customTip} maxLength={13} disabled={inputLocked} aria-invalid={invalidTip}
              onChange={(event) => { setCustomTip(event.target.value); setVerifiedEstimate(undefined); }} />
            <small>{invalidTip ? `Use an amount from 0 to ${label(options.customMaximum)}.` : `Up to ${label(options.customMaximum)}.`}</small></label>}
        </div>}
        <div className="estimate" aria-live="polite">
          <div><span>{previewPrice?.outcome === "range" ? "Estimated range" : previewPrice?.outcome === "manual" ? "Quotation outcome" : "Estimated total"}</span>
            <strong>{previewPrice ? estimateLabel(previewPrice.total, quote.currency, previewPrice, quote.locale) : unavailableMatrixChoice(library, visibleAnswers) ? "This combination is unavailable" : "Complete the required details"}</strong></div>
          {previewPrice && previewPrice.total !== null && <>
            {recurring && <p>Price per visit.</p>}
            <details><summary>{previewPrice.outcome === "range" ? "View lower estimate breakdown" : "View breakdown"}</summary>
              {previewPrice.lines.map((line, index) => <div className="estimate-line" key={index}><span>{line.label}</span><span>{label(line.cents)}</span></div>)}
            </details>
            {previewPrice.depositCents !== undefined && <p><strong>Indicative deposit {label(previewPrice.depositCents)}</strong> · Included in the total. No payment is collected here.</p>}
            {previewPrice.tipCents !== undefined && <p>Voluntary tip {label(previewPrice.tipCents)} · Included in the total and excluded from tax and deposit.</p>}
          </>}
          {previewPrice?.outcome === "manual" && <p>The business will confirm the price after reviewing your enquiry.</p>}
        </div>
        {setupTest && <div className="enquiry-fields">
          {error && <p className="notice error-notice" role="alert">{error}</p>}
          {verifiedEstimate && <p className="notice" role="status">
            {setupTest.action === "pricing" ? "Pricing check passed." : "Test enquiry validated."} Verified result {estimateLabel(verifiedEstimate.totalCents, verifiedEstimate.currency, verifiedEstimate.estimate, quote.locale)}.
          </p>}
          <button className="button brand-button" type="submit" disabled={sending || !previewPrice}>
            {sending ? "Checking…" : setupTest.action === "pricing" ? "Verify estimate" : "Send test enquiry"} <ArrowRight size={17} />
          </button>
        </div>}
        {(onEnquiry || publication || preview) && <div className="enquiry-fields">
          {error && <div className="notice error-notice" role="alert"><span>{error}</span>
            {retrySubmission && <button type="button" className="button button-outline" onClick={() => void sendEnquiry(retrySubmission)}>Retry enquiry</button>}
          </div>}
          <label className="input-field"><span>{publication || preview ? "Your name" : "Sample name"}</span>
            <input name="name" value={name} onChange={(event) => setName(event.target.value)} autoComplete={publication ? "name" : "off"} maxLength={100} required disabled={inputLocked} /></label>
          <label className="input-field"><span>{publication || preview ? "Email address" : "Sample email"}</span>
            <input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete={publication ? "email" : "off"} maxLength={160} required disabled={inputLocked} /></label>
          {(publication || preview) && <>
            {publication && <input className="enquiry-website" name="website" aria-hidden="true" tabIndex={-1} autoComplete="off" />}
            <p className="muted">Your answers and contact details are shared with {quote.business} so they can respond to this enquiry.</p>
            <label className="check-field"><input type="checkbox" checked={consent} required disabled={inputLocked}
              onChange={(event) => setConsent(event.target.checked)} /> I agree to share my details for this enquiry</label>
          </>}
          <button className="button brand-button" type={preview ? "button" : "submit"} disabled={inputLocked || !previewPrice}>{sending ? "Sending…" : publication || preview ? theme.cta : "Send sample enquiry"} <ArrowRight size={17} /></button>
        </div>}
      </form>
      <p className="estimate-note"><ShieldCheck size={14} /> {publication || preview
        ? "This is an estimate. The business confirms the final price and any booking."
        : setupTest ? "This check is private to your workspace." : "This estimate is for demonstration."}</p>
    </>}
  </section>;
}
