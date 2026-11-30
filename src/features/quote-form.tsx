"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ArrowDownRight, ArrowRight, CheckCircle2, ShieldCheck, Waves } from "lucide-react";
import { BrandIcon } from "../components/ui";
import { TemplateArtwork } from "../components/template-artwork";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { portfolioJourney } from "../domain/industry-configs/portfolio-designs";
import { tradeTemplate } from "../domain/industry-configs/trades";
import { groupPrefix, unavailableMatrixChoice } from "../domain/pricing-library";
import { activeField, activeOptions, fieldPreset } from "../domain/field-library";
import { QuoteFieldInput } from "./quote-field-input";
import { RepeatableMeasurements } from "./repeatable-measurements";
import { previewConditionAnswers, retainConditionAnswers } from "../domain/quote-conditions";
import { activeTip, tipAnswer } from "../domain/pricing-model";
import { defaultAnswers, estimateLabel, money } from "../domain/quote";
import type { Answers, Currency, Quote } from "../domain/quote";
import type { PublicQuote } from "../domain/quote-publication";
import { enquiryEstimate } from "../domain/quote-enquiry";
import { useQuoteTraffic } from "./use-quote-traffic";
import type { QuoteEnquiryReceipt, QuoteEnquirySubmission } from "../domain/quote-enquiry";

type SampleEnquiry = { name: string; email: string; total: number; answers: { label: string; value: string }[] };

export type SetupTest = {
  action: "pricing" | "enquiry";
  run: (answers: Answers) => Promise<Pick<QuoteEnquiryReceipt, "totalCents" | "currency" | "estimate">>;
};

export function QuoteForm({ quote: initialQuote, onEnquiry, publication, preview = false, sample = false, setupTest }: {
  quote: Quote; onEnquiry?: (enquiry: SampleEnquiry) => void; publication?: { slug: string; version: number; embed?: boolean };
  preview?: boolean; sample?: boolean; setupTest?: SetupTest;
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
  const [marketing, setMarketing] = useState(false);
  const [contactStep, setContactStep] = useState(false);
  const contactHeading = useRef<HTMLHeadingElement>(null);
  const estimateId = useId();
  const optionsId = useId();
  const inFlight = useRef(false);
  const quote = activePublication?.quote ?? initialQuote;
  const tradeSample = sample && Boolean(tradeTemplate(quote.industry));
  const experience = quote.experience;
  const layout = experience?.layout ?? quote.design?.layout ?? "single";
  const theme = resolveBrandTheme(quote.color, quote.branding);
  function toContact() {
    setContactStep(true);
    requestAnimationFrame(() => contactHeading.current?.focus());
  }
  const inputLocked = sending || Boolean(retrySubmission);
  const defaults = defaultAnswers(quote.fields);
  const rawAnswers = Object.fromEntries(quote.fields.flatMap((field) => {
    const answer = changed[field.id];
    const valid = field.kind === "checkbox" ? typeof answer === "boolean" || (fieldPreset(field) === "yesNo" && answer === "")
      : typeof answer === "string" && (field.kind !== "select" || answer === "" || activeOptions(field).some((option) => option.id === answer));
    const value = valid ? answer : defaults[field.id];
    return value === undefined ? [] : [[field.id, value]];
  }));
  const library = quote.pricingModel?.library;
  const { answers, resolution } = previewConditionAnswers(quote, rawAnswers);
  const shownFields = tradeSample ? resolution.fields.filter((field) => fieldPreset(field) !== "address") : resolution.fields;
  useEffect(() => {
    setChanged((current) => retainConditionAnswers(quote, defaultAnswers(quote.fields), current));
  }, [quote]);
  const groupRules = library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" && resolution.allowsRule(rule.id) ? [rule] : []) ?? [];
  const recurring = library?.rules.some((rule) => rule.enabled && rule.capability === "PC23" && resolution.allowsRule(rule.id));
  const measurementUnit = (id: string) => {
    const rule = library?.rules.find((entry) =>
      entry.enabled && entry.capability === "PC31" && resolution.allowsRule(entry.id) && (entry.length === id || entry.width === id));
    return rule?.capability === "PC31" ? rule.inputUnit : undefined;
  };
  const options = !resolution.outcomes || resolution.outcomes.outcome === "exact" ? activeTip(quote.pricingModel) : null;
  const stepFlow = (publication || preview) && !setupTest && layout === "steps"
    && (Boolean(options) || groupRules.length > 0 || shownFields.some(({ kind }) => kind !== "content"));
  const customAmount = customTip === "" ? 0 : parseDecimal(customTip, currencyDigits[quote.currency], options?.customMaximum ?? 0);
  const invalidTip = Boolean(options && tip === "custom" && customAmount === null);
  const visibleAnswers = Object.fromEntries(shownFields.filter((field) => field.kind !== "content").map(({ id }) => [id, answers[id] ?? ""]));
  for (const group of groupRules) {
    const key = groupPrefix + group.id;
    if (Object.hasOwn(changed, key)) visibleAnswers[key] = changed[key];
  }
  if (options && tip !== "none" && !invalidTip) visibleAnswers[tipAnswer] = tip === "custom" ? `custom:${customAmount}` : tip;
  const verified = !invalidTip ? enquiryEstimate(quote, visibleAnswers, undefined, resolution) : null;
  const previewPrice = verified ? {
    total: verified.totalCents, lines: verified.lineItems, outcome: "exact" as const, ...verified.estimate,
  } : null;
  const estimateValue = previewPrice ? estimateLabel(previewPrice.total, quote.currency, previewPrice, quote.locale)
    : unavailableMatrixChoice(library, visibleAnswers) ? "This combination is unavailable" : "Complete the required details";
  const label = (cents: number) => money(cents, quote.currency, quote.locale);
  const set = (id: string, value: string | boolean) => {
    setChanged((current) => retainConditionAnswers(quote, defaults, { ...current, [id]: value }));
    if (setupTest) setVerifiedEstimate(undefined);
  };
  const personalized = publication && Object.keys(changed).length > 0 && Boolean(verified);
  useQuoteTraffic(publication?.slug, activePublication?.version ?? publication?.version, Boolean(personalized || receipt), publication?.embed);
  const showcase = quote.design?.frame === "showcase";
  const photoLed = showcase || quote.design?.frame === "portfolio";
  const journey = portfolioJourney(quote.industry, quote.design);
  const sectionFor = (field: Quote["fields"][number]) => field.kind !== "content" || field.label === "Service options"
    ? journey?.sections[field.id] : undefined;
  const fieldGroups = journey?.presentation ? shownFields.reduce<Array<{
    id: string;
    section?: { title: string; detail: string };
    fields: Quote["fields"];
  }>>((groups, field) => {
    const section = sectionFor(field);
    if (section || !groups.length) groups.push({ id: field.id, section, fields: [] });
    if (!section || field.kind !== "content") groups[groups.length - 1].fields.push(field);
    return groups;
  }, []) : undefined;
  function renderQuoteField(field: Quote["fields"][number]) {
    const optionDescriptions = journey?.optionDescriptions?.[field.id];
    const showCards = layout === "packages" && field.kind === "select" && !field.settings?.presentation;
    const displayedField = {
      ...field,
      ...(optionDescriptions && { options: field.options.map((option) => {
        const description = option.description ?? optionDescriptions[option.id];
        return description ? { ...option, description } : option;
      }) }),
      ...(showCards && { settings: { preset: fieldPreset(field), ...field.settings, presentation: "cards" as const } }),
    };
    return <QuoteFieldInput key={field.id + ":" + (activePublication?.version ?? publication?.version ?? "")}
      field={displayedField} value={answers[field.id] ?? ""} change={(value) => set(field.id, value)}
      quote={quote} disabled={inputLocked} unit={measurementUnit(field.id)} />;
  }
  const estimateAction = journey?.estimateAction ?? (showcase ? "Build your estimate" : undefined);
  const Title = onEnquiry || publication || (photoLed && sample) ? "h1" : "h2";
  const cover = experience?.showCover !== false && (quote.cover
    ? <img className="brand-cover" src={quote.cover} alt="" />
    : quote.design && <TemplateArtwork design={quote.design} />);
  const brand = <div className="customer-brand">{experience?.showLogo !== false
    && (showcase && !quote.logo ? <span className="quote-showcase-mark" aria-hidden="true"><Waves size={23} /></span>
      : <BrandIcon logo={quote.logo} color={theme.primary} business={quote.business} />)}
    <strong>{quote.business.trim() || "Your business"}</strong></div>;
  const introduction = <>
    {sample && <p className="sample-stamp">Sample quotation</p>}
    <Title>{quote.title.trim() || "Your service estimate"}</Title>
    <p className="customer-description">{quote.description || "Choose what you need to see your estimate."}</p>
  </>;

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
          if (!activeField(field) || !Object.hasOwn(edits, field.id) || priorFields.get(field.id)?.kind !== field.kind) return [];
          const answer = edits[field.id];
          if (field.kind === "select" && !activeOptions(field).some(({ id }) => id === answer)) return [];
          return [[field.id, answer]];
        })));
        setActivePublication(latest);
        setTip("none");
        setCustomTip("");
        setConsent(false);
        setMarketing(false);
        setContactStep(false);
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
    if (stepFlow && !contactStep) { toContact(); return; }
    if (inputLocked || receipt || sampleSaved || !name.trim() || !email.trim()) return;
    const customer = new FormData(event.currentTarget);
    if (publication) {
      if (!consent || inFlight.current) return;
      void sendEnquiry({ version: activePublication?.version ?? publication.version, submissionKey: crypto.randomUUID(),
        name, email, answers: visibleAnswers, consent: true, website: String(customer.get("website") ?? ""),
        ...(experience?.marketingOptIn && marketing && { marketingConsent: true as const }) });
      return;
    }
    if (!onEnquiry) return;
    const details = verified?.answers.map(({ label, displayValue }) => ({ label, value: displayValue })) ?? [];
    onEnquiry({ name: name.trim(), email: email.trim(), total: previewPrice.total ?? 0, answers: details });
    setSampleSaved(true);
  }

  return <section className="customer-card" data-branded={Boolean(quote.branding)} data-layout={layout}
    data-template-frame={quote.design?.frame} data-template-artwork={quote.design?.artwork}
    data-quote-composition={journey?.composition} data-quote-presentation={journey?.presentation}
    style={brandPresentation(theme) as CSSProperties}>
    {photoLed ? <header className="customer-portfolio-header" data-cover={Boolean(cover)}>
      <div className="customer-portfolio-intro">
        {brand}
        {!receipt && !sampleSaved && <>
          {introduction}
          {estimateAction && <a className={showcase ? "button quote-showcase-action" : "button quote-journey-action"} href={"#" + optionsId}>
            {estimateAction} <ArrowDownRight size={17} aria-hidden="true" />
          </a>}
        </>}
      </div>
      {cover}
    </header> : <>{cover}{brand}</>}
    {receipt ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>Enquiry received</h1>
      {receipt.formalQuotationUrl ? <>
        <p>Your formal quotation from {quote.business} is ready. The total is <strong>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</strong>.</p>
        <a className="button brand-button" href={receipt.formalQuotationUrl}
          target={publication?.embed ? "_blank" : undefined} rel={publication?.embed ? "noopener noreferrer" : undefined}>View formal quotation <ArrowRight size={17} /></a>
      </> : <p>{quote.business} can review your enquiry.{receipt.totalCents !== null && <> Your saved estimate is <strong>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</strong>.</>}</p>}
      {experience?.confirmation && <p>{experience.confirmation}</p>}
      <p className="enquiry-reference">Reference {receipt.reference}</p>
    </div> : sampleSaved ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>{tradeSample ? "Sample complete" : "Enquiry saved"}</h1>
      <p>{tradeSample ? "This sample creates no enquiry or booking. On a live form, the business reviews the request before responding."
        : "Your sample enquiry is now in the local workspace."}</p>
      <button className="button button-outline" type="button" onClick={() => {
        setSampleSaved(false); setChanged({}); setName(""); setEmail("");
      }}>Start another quote</button>
    </div> : <>
      {!photoLed && introduction}
      <form onSubmit={submit} className="customer-form" id={estimateAction ? optionsId : undefined}>
        {photoLed && <div className="customer-portfolio-quick-estimate">
          <span>{estimateValue}</span><a href={"#" + estimateId}>Estimate details</a>
        </div>}
        {stepFlow && <p className="quote-step-label">{contactStep ? "Step 2 of 2 · Send enquiry" : "Step 1 of 2 · Get your estimate"}</p>}
        <div className="quote-input-step" hidden={Boolean(stepFlow && contactStep)}>
        {fieldGroups ? fieldGroups.map(({ id, section, fields }) => <section className="quote-project-section" key={id}>
          {section && <header><h2>{section.title}</h2><p>{section.detail}</p></header>}
          <div className="quote-field-grid">{fields.map(renderQuoteField)}</div>
        </section>) : <div className="quote-field-grid">{shownFields.map((field) => {
          const section = sectionFor(field);
          return <Fragment key={field.id}>
            {section && <div className="quote-journey-heading"><h3>{section.title}</h3><p>{section.detail}</p></div>}
            {(!section || field.kind !== "content") && renderQuoteField(field)}
          </Fragment>;
        })}</div>}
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
        </div>
        {resolution.messages.length > 0 && <div className="space-y-1" aria-live="polite">
          {resolution.messages.map((message) => <p className="customer-disclaimer" key={message}>{message}</p>)}
        </div>}
        <div id={estimateId} tabIndex={photoLed ? -1 : undefined} className="estimate" aria-live="polite">
          <div><span>{journey?.estimateHeading ?? (previewPrice?.outcome === "range" ? "Estimated range" : previewPrice?.outcome === "manual" ? "Quotation outcome" : "Estimated total")}</span>
            <strong>{estimateValue}</strong></div>
          {previewPrice && previewPrice.total !== null && <>
            {journey && <p className="quote-journey-note">{journey.estimateNote}</p>}
            {recurring && <p>Price per visit.</p>}
            {experience?.summary !== "total" && <details><summary>{previewPrice.outcome === "range" ? "View lower estimate breakdown" : "View breakdown"}</summary>
              {previewPrice.lines.map((line, index) => <div className="estimate-line" key={index}><span>{line.label}</span><span>{label(line.cents)}</span></div>)}
            </details>}
            {previewPrice.depositCents !== undefined && <p><strong>Indicative deposit {label(previewPrice.depositCents)}</strong> · Included in the total. No payment is collected here.</p>}
            {previewPrice.tipCents !== undefined && <p>Voluntary tip {label(previewPrice.tipCents)} · Included in the total and excluded from tax and deposit.</p>}
          </>}
          {previewPrice?.outcome === "manual" && <p>{journey?.estimateNote ?? "The business will confirm the price after reviewing your enquiry."}</p>}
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
        {stepFlow && !contactStep && <button type="button" className="button brand-button" disabled={!previewPrice}
          onClick={toContact}>Continue to your details <ArrowRight size={17} /></button>}
        {tradeSample && <button type="button" className="button brand-button" disabled={!previewPrice} onClick={() => setSampleSaved(true)}>
          Finish sample <ArrowRight size={17} />
        </button>}
        {(onEnquiry || publication || preview) && (!stepFlow || contactStep) && <div className="enquiry-fields">
          {stepFlow && <><h3 ref={contactHeading} tabIndex={-1}>Your details</h3>
            <button type="button" className="text-link" onClick={() => setContactStep(false)}>Back to estimate</button></>}
          {error && <div className="notice error-notice" role="alert"><span>{error}</span>
            {retrySubmission && <button type="button" className="button button-outline" onClick={() => void sendEnquiry(retrySubmission)}>Retry enquiry</button>}
          </div>}
          <label className="input-field"><span>{publication || preview ? experience?.nameLabel || "Your name" : "Sample name"}</span>
            <input name="name" value={name} onChange={(event) => setName(event.target.value)} autoComplete={publication ? "name" : "off"} maxLength={100} required disabled={inputLocked} /></label>
          <label className="input-field"><span>{publication || preview ? experience?.emailLabel || "Email address" : "Sample email"}</span>
            <input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete={publication ? "email" : "off"} maxLength={160} required disabled={inputLocked} /></label>
          {(publication || preview) && <>
            {publication && <input className="enquiry-website" name="website" aria-hidden="true" tabIndex={-1} autoComplete="off" />}
            <p className="muted">{experience?.privacyNotice || `Your answers and contact details are shared with ${quote.business} so they can respond to this enquiry.`}</p>
            <label className="check-field"><input type="checkbox" checked={consent} required disabled={inputLocked}
              onChange={(event) => setConsent(event.target.checked)} /> I agree to share my details for this enquiry</label>
            {experience?.marketingOptIn && <label className="check-field"><input type="checkbox" checked={marketing} disabled={inputLocked}
              onChange={(event) => setMarketing(event.target.checked)} /> Send me occasional marketing updates (optional)</label>}
          </>}
          <button className="button brand-button" type={preview ? "button" : "submit"} disabled={inputLocked || !previewPrice}>{sending ? "Sending…" : publication || preview ? theme.cta : "Send sample enquiry"} <ArrowRight size={17} /></button>
        </div>}
      </form>
      {experience?.disclaimer && <p className="customer-disclaimer">{experience.disclaimer}</p>}
      <p className="estimate-note"><ShieldCheck size={14} /> {publication || preview
        ? "This is an estimate. The business confirms the final price and any booking."
        : setupTest ? "This check is private to your workspace." : sample ? "Illustrative prices only. This sample creates no enquiry or booking." : "This estimate is for demonstration."}</p>
    </>}
  </section>;
}
