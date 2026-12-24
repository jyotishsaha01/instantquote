"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FormEvent, MouseEvent } from "react";
import { ArrowDownRight, ArrowRight, CheckCircle2, ShieldCheck, Waves } from "lucide-react";
import { BrandIcon } from "../components/ui";
import { TemplateArtwork } from "../components/template-artwork";
import { brandPresentation, resolveBrandTheme } from "../domain/branding";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { portfolioJourney } from "../domain/industry-configs/portfolio-designs";
import { eleanorLucasDesign } from "../domain/industry-configs/wedding-photography";
import { quotationMonogram } from "../domain/quotation-popup";
import { tradeTemplate } from "../domain/industry-configs/trades";
import { groupPrefix, groupSummary, unavailableMatrixChoice } from "../domain/pricing-library";
import { activeField, activeOptions, fieldPreset } from "../domain/field-library";
import { EnquiryContactFields } from "./enquiry-contact-fields";
import { QuoteFieldInput } from "./quote-field-input";
import { RepeatableMeasurements } from "./repeatable-measurements";
import { previewConditionAnswers, retainConditionAnswers } from "../domain/quote-conditions";
import { activeTip, tipAnswer } from "../domain/pricing-model";
import { defaultAnswers, estimateLabel, money } from "../domain/quote";
import type { Answers, Currency, Quote } from "../domain/quote";
import { defaultUnavailable, quoteUnavailable, type PublicQuote, type QuoteUnavailable } from "../domain/quote-publication";
import { QuoteUnavailableMessage } from "./quote-unavailable";
import { enquiryContactIssue, enquiryContactSettings, enquiryEstimate, type EnquiryContactField, type EnquirySource } from "../domain/quote-enquiry";
import { previewContact, retainPreviewAnswers, type QuotePreviewResult } from "../domain/quote-preview";
import { useQuoteTraffic } from "./use-quote-traffic";
import type { QuoteEnquiryReceipt, QuoteEnquirySubmission } from "../domain/quote-enquiry";

type SampleEnquiry = { name: string; email: string; total: number; answers: { label: string; value: string }[] };
type EstimateIssue = { id: string; message: string };

export type SetupTest = {
  action: "pricing" | "enquiry";
  run: (answers: Answers) => Promise<Pick<QuoteEnquiryReceipt, "totalCents" | "currency" | "estimate">>;
};

type CustomerTest = {
  mode: "inspect" | "test";
  issue?: string | null;
  finish?: (result: QuotePreviewResult | null) => void;
};

export function QuoteForm({ quote: initialQuote, onEnquiry, publication: livePublication, preview = false, sample = false, setupTest, customerTest, popup = false }: {
  quote: Quote; onEnquiry?: (enquiry: SampleEnquiry) => void; publication?: { slug: string; version: number; embed?: boolean; attribution?: string; source?: EnquirySource };
  preview?: boolean; sample?: boolean; popup?: boolean; setupTest?: SetupTest; customerTest?: CustomerTest;
}) {
  const publication = customerTest || preview || sample || setupTest ? undefined : livePublication;
  const testing = customerTest?.mode === "test";
  const inspecting = customerTest?.mode === "inspect";
  const previewForm = preview || Boolean(customerTest);
  const [interactive, setInteractive] = useState(false);
  // A server-rendered form can become visible before React can retain edits.
  useEffect(() => { setInteractive(true); }, []);
  const [changed, setChanged] = useState<Answers>({});
  const [completedTest, setCompletedTest] = useState<Quote>();
  const [tip, setTip] = useState("none");
  const [customTip, setCustomTip] = useState("");
  const [activePublication, setActivePublication] = useState<PublicQuote>();
  const [unavailable, setUnavailable] = useState<QuoteUnavailable>();
  const [reviewRequired, setReviewRequired] = useState(false);
  const reviewNotice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reviewRequired) reviewNotice.current?.focus();
  }, [reviewRequired]);
  const [sampleSaved, setSampleSaved] = useState(false);
  const [receipt, setReceipt] = useState<QuoteEnquiryReceipt>();
  const [retrySubmission, setRetrySubmission] = useState<QuoteEnquirySubmission>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [verifiedEstimate, setVerifiedEstimate] = useState<Awaited<ReturnType<SetupTest["run"]>>>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [contactIssue, setContactIssue] = useState<ReturnType<typeof enquiryContactIssue>>();
  const [receiptName, setReceiptName] = useState("");
  const [previousEstimate, setPreviousEstimate] = useState<string>();
  const contactId = useId();
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [contactStep, setContactStep] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [rejectedField, setRejectedField] = useState<EstimateIssue>();
  const form = useRef<HTMLFormElement>(null);
  const estimateStep = useRef<HTMLHeadingElement>(null);
  const estimateSummary = useRef<HTMLDivElement>(null);
  const successHeading = useRef<HTMLHeadingElement>(null);
  const contactHeading = useRef<HTMLHeadingElement>(null);
  const estimateId = useId();
  const optionsId = useId();
  const inFlight = useRef(false);
  const quote = activePublication?.quote ?? initialQuote;
  const tradeSample = sample && Boolean(tradeTemplate(quote.industry));
  const experience = quote.experience;
  const contactSettings = enquiryContactSettings(experience, quote.fields);
  const contact = { name, email, phone: contactSettings.phoneVisible ? phone : "", notes: contactSettings.askNotes ? notes : "" };
  const finishTest = customerTest?.finish;
  const configuredLayout = experience?.layout ?? quote.design?.layout;
  const layout = configuredLayout ?? "single";
  const theme = resolveBrandTheme(quote.color, quote.branding);
  function toContact() {
    setContactStep(true);
    requestAnimationFrame(() => contactHeading.current?.focus());
  }
  const previousQuote = useRef(quote);
  const editing = customerTest && previousQuote.current !== quote ? retainPreviewAnswers(previousQuote.current, quote, changed) : changed;
  const testComplete = testing && completedTest === quote && !customerTest?.issue;
  const waitingForClient = Boolean(publication) && !interactive;
  const inputLocked = waitingForClient || inspecting || sending || Boolean(retrySubmission);
  const defaults = defaultAnswers(quote.fields);
  const rawAnswers = Object.fromEntries(quote.fields.flatMap((field) => {
    const answer = editing[field.id];
    const valid = field.kind === "checkbox" ? typeof answer === "boolean" || (fieldPreset(field) === "yesNo" && answer === "")
      : typeof answer === "string" && (field.kind !== "select" || answer === "" || activeOptions(field).some((option) => option.id === answer));
    const value = valid ? answer : defaults[field.id];
    return value === undefined ? [] : [[field.id, value]];
  }));
  const library = quote.pricingModel?.library;
  const { answers, resolution } = previewConditionAnswers(quote, rawAnswers);
  const shownFields = tradeSample ? resolution.fields.filter((field) => fieldPreset(field) !== "address") : resolution.fields;
  useEffect(() => {
    const previous = previousQuote.current;
    previousQuote.current = quote;
    setChanged((current) => previewForm ? retainPreviewAnswers(previous, quote, current)
      : retainConditionAnswers(quote, defaultAnswers(quote.fields), current));
    if (previous.currency !== quote.currency) {
      setTip("none");
      setCustomTip("");
    }
    if ((previous !== quote || customerTest?.issue) && completedTest) {
      setCompletedTest(undefined);
      finishTest?.(null);
    }
  }, [quote, previewForm, completedTest, finishTest, customerTest?.issue]);
  useEffect(() => {
    if (receipt) successHeading.current?.focus();
  }, [receipt]);
  const groupRules = library?.rules.flatMap((rule) => rule.enabled && rule.capability === "PC28" && resolution.allowsRule(rule.id) ? [rule] : []) ?? [];
  const recurring = library?.rules.some((rule) => rule.enabled && rule.capability === "PC23" && resolution.allowsRule(rule.id));
  const measurementUnit = (id: string) => {
    const rule = library?.rules.find((entry) =>
      entry.enabled && entry.capability === "PC31" && resolution.allowsRule(entry.id) && (entry.length === id || entry.width === id));
    return rule?.capability === "PC31" ? rule.inputUnit : undefined;
  };
  const options = !resolution.outcomes || resolution.outcomes.outcome === "exact" ? activeTip(quote.pricingModel) : null;
  const customerEnquiry = Boolean((publication || previewForm) && !setupTest);
  const stepFlow = customerEnquiry && layout !== "single";
  const editorialEnquiry = customerEnquiry && !popup && quote.design?.artwork === eleanorLucasDesign.artwork;
  const selectedTip = options && (tip === "none" || (tip === "custom" && options.customMaximum > 0)
    || options.fixed.some((amount) => tip === `fixed:${amount}`) || options.percentages.some((amount) => tip === `percent:${amount}`)) ? tip : "none";
  useEffect(() => {
    if ((previewForm || activePublication) && selectedTip === "none" && tip !== "none") {
      setTip("none");
      setCustomTip("");
    }
  }, [activePublication, previewForm, selectedTip, tip]);
  const customAmount = customTip === "" ? 0 : parseDecimal(customTip, currencyDigits[quote.currency], options?.customMaximum ?? 0);
  const invalidTip = Boolean(options && selectedTip === "custom" && customAmount === null);
  const visibleAnswers = Object.fromEntries(shownFields.filter((field) => field.kind !== "content").map(({ id }) => [id, answers[id] ?? ""]));
  for (const group of groupRules) {
    const key = groupPrefix + group.id;
    if (Object.hasOwn(editing, key)) visibleAnswers[key] = editing[key];
  }
  if (options && selectedTip !== "none" && !invalidTip) visibleAnswers[tipAnswer] = selectedTip === "custom" ? `custom:${customAmount}` : selectedTip;
  let invalidField: EstimateIssue | undefined;
  const verified = !invalidTip && !customerTest?.issue ? enquiryEstimate(quote, visibleAnswers, (id, message) => {
    invalidField = { id, message };
  }, resolution) : null;
  const previewPrice = verified ? {
    total: verified.totalCents, lines: verified.lineItems, outcome: "exact" as const, ...verified.estimate,
  } : null;
  const unavailableCombination = !previewPrice && unavailableMatrixChoice(library, visibleAnswers);
  const estimateValue = previewPrice ? estimateLabel(previewPrice.total, quote.currency, previewPrice, quote.locale)
    : customerTest?.issue || resolution.conflict ? "Estimate unavailable"
      : unavailableCombination ? "This combination is unavailable" : "Complete the required details";
  const estimateHeading = previewPrice?.outcome === "range" ? "Estimated range" : previewPrice?.outcome === "manual"
    ? "Quotation outcome" : undefined;
  const incompleteTest = Boolean(customerTest && !verified);
  useEffect(() => {
    if (incompleteTest && contactStep) setContactStep(false);
  }, [contactStep, incompleteTest]);
  const label = (cents: number) => money(cents, quote.currency, quote.locale);
  const set = (id: string, value: string | boolean) => {
    setChanged((current) => retainConditionAnswers(quote, defaults, { ...current, [id]: value }));
    if (rejectedField?.id === id) {
      setRejectedField(undefined);
      setError("");
    }
    if (setupTest) setVerifiedEstimate(undefined);
  };
  function focusField(id?: string) {
    requestAnimationFrame(() => {
      const entry = id && form.current?.querySelector(`[data-estimate-field="${CSS.escape(id)}"]`);
      const control = entry && entry.querySelector<HTMLElement>(":is(input, select, textarea, button):not(:disabled)");
      (control || estimateSummary.current)?.focus();
    });
  }
  function checkEstimate() {
    if (previewPrice) return true;
    const group = groupRules.find((rule) => groupSummary(rule, visibleAnswers[groupPrefix + rule.id]) === null);
    setValidationAttempted(true);
    focusField(invalidField?.id ?? (invalidTip ? tipAnswer : group ? groupPrefix + group.id : undefined));
    return false;
  }
  function backToEstimate() {
    setContactStep(false);
    requestAnimationFrame(() => estimateStep.current?.focus());
  }
  const personalized = publication && Object.keys(changed).length > 0 && Boolean(verified);
  useQuoteTraffic(publication?.slug, activePublication?.version ?? publication?.version, Boolean(personalized || receipt), publication?.embed, publication?.attribution);
  const showcase = quote.design?.frame === "showcase";
  const photoLed = !popup && (showcase || quote.design?.frame === "portfolio");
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
      ...(quote.design?.artwork === eleanorLucasDesign.artwork && field.id === "wedding-hours" && field.kind === "quantity"
        && field.measure?.unit === "hours" && !field.settings?.description && {
        settings: { preset: fieldPreset(field), ...field.settings, description: label(field.rate) + " per hour" },
      }),
    };
    return <QuoteFieldInput key={field.id + ":" + (activePublication?.version ?? publication?.version ?? "")}
      field={displayedField} value={answers[field.id] ?? ""} change={(value) => set(field.id, value)}
      quote={quote} disabled={inputLocked} unit={measurementUnit(field.id)}
      errorMessage={rejectedField?.id === field.id ? rejectedField.message
        : validationAttempted && invalidField?.id === field.id ? invalidField.message : undefined} />;
  }
  const estimateAction = journey?.estimateAction ?? (showcase ? "Build your estimate" : undefined);
  const Title = onEnquiry || publication || customerTest || (photoLed && sample) ? "h1" : "h2";
  function followPreviewAnchor(event: MouseEvent<HTMLAnchorElement>, id: string) {
    const destination = event.currentTarget.ownerDocument.getElementById(id);
    if (!destination) return;
    event.preventDefault();
    destination.focus({ preventScroll: true });
    destination.scrollIntoView({ block: "start" });
  }
  const cover = experience?.showCover !== false && (quote.cover
    ? <img className="brand-cover" src={quote.cover} alt="" />
    : quote.design && <TemplateArtwork design={quote.design} />);
  const mark = experience?.showLogo !== false
    && (showcase && !quote.logo ? <span className="quote-showcase-mark" aria-hidden="true"><Waves size={23} /></span>
      : quote.design?.artwork === eleanorLucasDesign.artwork && !quote.logo
        ? <span className="eleanor-monogram" aria-hidden="true">{quotationMonogram(quote.business)}</span>
        : <BrandIcon logo={quote.logo} color={theme.primary} business={quote.business} />);
  const brand = <div className="customer-brand">{mark}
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
    setError("");
    try {
      const response = await fetch(`/api/public-quotes/${publication.slug}/enquiries`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submission),
      });
      const result = await response.json();
      if (response.status >= 500 || (response.ok && !result.receipt)) throw new Error();
      setRetrySubmission(undefined);
      if (response.ok && result.receipt) {
        setReceiptName(submission.name.trim().split(/\s+/u)[0]);
        setReceipt(result.receipt);
        setName(""); setEmail(""); setPhone(""); setNotes("");
      } else if (response.status === 409 && result.code === "stale") {
        const latest = result.publication as PublicQuote;
        setChanged(retainPreviewAnswers(quote, latest.quote, submission.answers));
        setActivePublication(latest);
        setValidationAttempted(false);
        setRejectedField(undefined);
        setContactIssue(undefined);
        setPreviousEstimate(previewPrice ? estimateLabel(previewPrice.total, quote.currency, previewPrice, quote.locale) : undefined);
        setConsent(false);
        setMarketing(false);
        setContactStep(false);
        setReviewRequired(true);
      } else if (response.status === 404 && result.code === "unavailable") {
        setUnavailable(quoteUnavailable(result.unavailable) ?? defaultUnavailable);
      } else {
        const field = shownFields.find(({ id }) => id === result.fieldId);
        const replyField = (["name", "email", "phone", "notes", "consent"] as const).find((id) => result.contactField === id);
        if (replyField && typeof result.error === "string") {
          showContactIssue({ fieldId: replyField, error: result.error });
        } else if (field && typeof result.error === "string") {
          setRejectedField({ id: field.id, message: result.error });
          setContactStep(false);
          focusField(field.id);
        } else {
          setError(result.error ?? "Check your details and try again.");
        }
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

  function showContactIssue(issue: { fieldId: EnquiryContactField; error: string }) {
    setContactIssue(issue);
    requestAnimationFrame(() => document.getElementById(contactId + "-" + issue.fieldId)?.focus());
  }

  function changeContact(field: "name" | "email" | "phone" | "notes", value: string) {
    ({ name: setName, email: setEmail, phone: setPhone, notes: setNotes })[field](value);
    if (contactIssue?.fieldId === field) setContactIssue(undefined);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reviewRequired || unavailable) return;
    if (inputLocked) return;
    if (!previewPrice) { checkEstimate(); return; }
    if (testing) {
      if (stepFlow && !contactStep) { toContact(); return; }
      if (!consent || !verified || testComplete) return;
      setCompletedTest(quote);
      finishTest?.({ answers: visibleAnswers, totalCents: verified.totalCents, lineItems: verified.lineItems, estimate: verified.estimate });
      return;
    }
    if (customerTest || preview || sample) return;
    if (setupTest) { void testQuote(setupTest); return; }
    if (stepFlow && !contactStep) { toContact(); return; }
    if (inputLocked || receipt || sampleSaved) return;
    if (publication) {
      const issue = enquiryContactIssue({ ...contact, consent }, contactSettings);
      if (issue) { showContactIssue(issue); return; }
      setContactIssue(undefined);
      const customer = new FormData(event.currentTarget);
      void sendEnquiry({ version: activePublication?.version ?? publication.version, submissionKey: crypto.randomUUID(),
        ...contact, source: publication.source, attribution: publication.attribution, answers: visibleAnswers, consent: true, website: String(customer.get("website") ?? ""),
        ...(experience?.marketingOptIn && marketing && { marketingConsent: true as const }) });
      return;
    }
    if (!onEnquiry || !name.trim() || !email.trim()) return;
    const details = verified?.answers.map(({ label, displayValue }) => ({ label, value: displayValue })) ?? [];
    onEnquiry({ name: name.trim(), email: email.trim(), total: previewPrice.total ?? 0, answers: details });
    setSampleSaved(true);
  }

  const selectedPackage = verified?.answers.find(({ fieldId }) => quote.fields.some((field) => field.id === fieldId && fieldPreset(field) === "package"));
  const step = receipt || testComplete ? 2 : contactStep ? 1 : 0;
  const estimatePanel = (
    <div id={estimateId} ref={estimateSummary} tabIndex={-1} className="estimate">
          {contactStep && <div className="enquiry-summary-heading"><h3>Your quotation summary</h3>
        <button type="button" className="text-link" disabled={inputLocked} onClick={backToEstimate}>Edit my selections</button></div>}
      <div role="status" aria-atomic="true"><span>{estimateHeading ?? journey?.estimateHeading ?? "Estimated total"}</span>
            <strong>{estimateValue}</strong></div>
          {!previewPrice && (customerTest || validationAttempted) &&
            <p className="quote-estimate-hint">{customerTest?.issue || (invalidField
              ? (shownFields.find(({ id }) => id === invalidField?.id)?.label ?? "Check your answers") + ". " + invalidField.message
              : resolution.conflict ? "The business needs to review your selections."
                : unavailableCombination ? "Choose a different combination to continue."
                  : invalidTip ? "Enter a valid tip amount." : "Check your selections and measurements for this estimate.")}</p>}
          {previewPrice && previewPrice.total !== null && <>
            {journey && <p className="quote-journey-note">{journey.estimateNote}</p>}
            {recurring && <p>Price per visit.</p>}
            {experience?.summary !== "total" && <details open={contactStep || undefined}><summary>{previewPrice.outcome === "range" ? "View range breakdown" : "View breakdown"}</summary>
              <dl>{previewPrice.lines.map((line, index) => <div className="estimate-line" key={index}><dt>{line.label}</dt><dd>{label(line.cents)}</dd></div>)}
              {previewPrice.upperCents !== undefined && <>
                <div className="estimate-line estimate-line-total"><dt>Lower estimate</dt><dd>{label(previewPrice.total)}</dd></div>
                <div className="estimate-line"><dt>Range difference</dt><dd>{label(previewPrice.upperCents - previewPrice.total)}</dd></div>
                <div className="estimate-line estimate-line-total"><dt>Upper estimate</dt><dd>{label(previewPrice.upperCents)}</dd></div>
              </>}</dl>
            </details>}
            {previewPrice.depositCents !== undefined && <p><strong>Indicative deposit {label(previewPrice.depositCents)}</strong> · Included in the total. No payment is collected here.</p>}
            {previewPrice.tipCents !== undefined && <p>Voluntary tip {label(previewPrice.tipCents)} · Included in the total and excluded from tax and deposit.</p>}
          </>}
          {previewPrice?.outcome === "manual" && <p>{journey?.estimateNote ?? "The business will confirm the price after reviewing your enquiry."}</p>}
          {experience?.disclaimer && <p className="customer-disclaimer">{experience.disclaimer}</p>}
        </div>
  );

  if (unavailable) return <QuoteUnavailableMessage settings={unavailable} />;

  return <section className="customer-card" data-branded={Boolean(quote.branding)} data-layout={layout}
    data-template-frame={quote.design?.frame} data-template-artwork={quote.design?.artwork}
    data-enquiry-step={stepFlow ? step : undefined} data-editorial-enquiry={editorialEnquiry || undefined}
    data-quote-composition={journey?.composition} data-quote-presentation={journey?.presentation} data-popup={popup || undefined}
    style={brandPresentation(theme) as CSSProperties}>
    {editorialEnquiry ? <header className="enquiry-editorial-header">
      <p>{quote.title}</p>{mark}<h1>{quote.business}</h1>{quote.description && <p className="customer-description">{quote.description}</p>}
    </header> : photoLed ? <header className="customer-portfolio-header" data-cover={Boolean(cover)}>
      <div className="customer-portfolio-intro">
        {brand}
        {!receipt && !sampleSaved && !testComplete && <>
          {introduction}
          {estimateAction && <a className={showcase ? "button quote-showcase-action" : "button quote-journey-action"} href={"#" + optionsId}
            onClick={(event) => followPreviewAnchor(event, optionsId)}>
            {estimateAction} <ArrowDownRight size={17} aria-hidden="true" />
          </a>}
        </>}
      </div>
      {cover}
    </header> : <>{!popup && cover}{brand}</>}
    {stepFlow && <ol className="enquiry-steps" aria-label="Enquiry progress">
      {["Your quotation", "Your details", "Confirmation"].map((text, index) => <li key={text}
        aria-current={index === step ? "step" : undefined} data-complete={index < step}>
        <span aria-hidden="true">{index + 1}</span>{text}</li>)}
    </ol>}
    {testComplete ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>Test enquiry complete</h1>
      {previewPrice && <p>{estimateLabel(previewPrice.total, quote.currency, previewPrice, quote.locale)}</p>}
      {experience?.confirmation && <p>{experience.confirmation}</p>}
      <p>This test stays in preview.</p>
      <button className="button button-outline" type="button" onClick={() => {
        setCompletedTest(undefined);
        finishTest?.(null);
      }}>Edit test answers</button>
    </div> : receipt ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} aria-hidden="true" /><h2 tabIndex={-1} ref={successHeading}>Thank you{receiptName ? ", " + receiptName : ""}!</h2>
      <p>{experience?.confirmation || `${quote.business} has received your enquiry.`}</p>
      <dl className="enquiry-confirmation">
        <div><dt>Enquiry reference</dt><dd className="enquiry-reference">{receipt.reference}</dd></div>
        {selectedPackage && <div><dt>Selected package</dt><dd>{selectedPackage.displayValue}</dd></div>}
        <div><dt>{receipt.totalCents === null ? "Quotation outcome" : "Estimated amount"}</dt>
          <dd>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</dd></div>
        <div><dt>Status</dt><dd>{receipt.formalQuotationUrl ? "Formal quotation ready" : "Awaiting business response"}</dd></div>
      </dl>
      {receipt.formalQuotationUrl ? <>
        <p>Your formal quotation from {quote.business} is ready. The total is <strong>{estimateLabel(receipt.totalCents, receipt.currency, receipt.estimate, quote.locale)}</strong>.</p>
        <a className="button brand-button" href={receipt.formalQuotationUrl}
          target={publication?.embed ? "_blank" : undefined} rel={publication?.embed ? "noopener noreferrer" : undefined}>View formal quotation <ArrowRight size={17} /></a>
      </> : null}
    </div> : sampleSaved ? <div className="enquiry-success" role="status">
      <CheckCircle2 size={36} /><h1>{tradeSample ? "Sample complete" : "Enquiry saved"}</h1>
      <p>{tradeSample ? "This sample creates no enquiry or booking. On a live form, the business reviews the request before responding."
        : "Your sample enquiry is now in the local workspace."}</p>
      <button className="button button-outline" type="button" onClick={() => {
        setSampleSaved(false); setChanged({}); setName(""); setEmail("");
      }}>Start another quote</button>
    </div> : <>
      {!photoLed && !popup && !editorialEnquiry && introduction}
      <form onSubmit={submit} ref={form} noValidate={customerEnquiry} aria-busy={waitingForClient || undefined} className="customer-form" id={estimateAction ? optionsId : undefined} tabIndex={estimateAction ? -1 : undefined}>
        {(!stepFlow || !contactStep) && (photoLed || customerEnquiry || popup) && <div className="customer-portfolio-quick-estimate">
          <span>{popup && <small>{estimateHeading ?? "Estimated total"}</small>}{estimateValue}</span><a href={"#" + estimateId} onClick={(event) => followPreviewAnchor(event, estimateId)}>Estimate details</a>
        </div>}
        {stepFlow && !contactStep && <h2 className="sr-only" ref={estimateStep} tabIndex={-1}>Your quotation</h2>}
        {reviewRequired && <div className="notice enquiry-change-notice space-y-2" tabIndex={-1} ref={reviewNotice}>
          <p role="status">The business updated this quotation. Review the new estimate before continuing.</p>
          {previousEstimate && previousEstimate !== estimateValue && <dl className="enquiry-price-change">
            <div><dt>Previous estimate</dt><dd>{previousEstimate}</dd></div>
            <div><dt>Updated estimate</dt><dd>{estimateValue}</dd></div>
          </dl>}
          <button type="button" className="button button-outline" disabled={!previewPrice} onClick={() => setReviewRequired(false)}>Confirm updated estimate</button>
        </div>}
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
        {groupRules.map((group) => <RepeatableMeasurements key={group.id + ":" + group.inputUnit + ":" + group.max + ":" + (activePublication?.version ?? publication?.version ?? "")}
          rule={group} initial={editing[groupPrefix + group.id]} disabled={inputLocked} onChange={(value) => set(groupPrefix + group.id, value)}
          invalid={validationAttempted && groupSummary(group, visibleAnswers[groupPrefix + group.id]) === null} />)}
        {options && <div className="input-grid">
          <label className="input-field"><span>Voluntary tip</span><select disabled={inputLocked} value={selectedTip} onChange={(event) => { setTip(event.target.value); setVerifiedEstimate(undefined); }}>
            <option value="none">No tip</option>
            {options.fixed.map((value) => <option key={value} value={`fixed:${value}`}>{label(value)}</option>)}
            {options.percentages.map((value) => <option key={value} value={`percent:${value}`}>{value / 100}% of pre-tax amount</option>)}
            {options.customMaximum > 0 && <option value="custom">Custom tip</option>}
          </select></label>
          {selectedTip === "custom" && <label className="input-field" data-estimate-field={tipAnswer}><span>Custom tip ({quote.currency})</span>
            <input inputMode="decimal" value={customTip} maxLength={13} disabled={inputLocked} aria-invalid={invalidTip} aria-describedby={estimateId + "-tip"}
              onChange={(event) => { setCustomTip(event.target.value); setVerifiedEstimate(undefined); }} />
            <small id={estimateId + "-tip"} aria-live="polite">{invalidTip ? `Use an amount from 0 to ${label(options.customMaximum)}.` : `Up to ${label(options.customMaximum)}.`}</small></label>}
        </div>}
        </div>
        {resolution.messages.length > 0 && <div className="space-y-1" aria-live="polite">
          {resolution.messages.map((message) => <p className="customer-disclaimer" key={message}>{message}</p>)}
        </div>}
        {!(stepFlow && contactStep) && estimatePanel}
        {setupTest && <div className="enquiry-fields">
          {error && <p className="notice error-notice" role="alert">{error}</p>}
          {verifiedEstimate && <p className="notice" role="status">
            {setupTest.action === "pricing" ? "Pricing check passed." : "Test enquiry validated."} Verified result {estimateLabel(verifiedEstimate.totalCents, verifiedEstimate.currency, verifiedEstimate.estimate, quote.locale)}.
          </p>}
          <button className="button brand-button" type="submit" disabled={sending || !previewPrice}>
            {sending ? "Checking…" : setupTest.action === "pricing" ? "Verify estimate" : "Send test enquiry"} <ArrowRight size={17} />
          </button>
        </div>}
        {stepFlow && !contactStep && <button type="button" className="button brand-button" disabled={inputLocked || reviewRequired}
          onClick={() => { if (checkEstimate()) toContact(); }}>Continue <ArrowRight size={17} aria-hidden="true" /></button>}
        {tradeSample && <button type="button" className="button brand-button" disabled={!previewPrice} onClick={() => setSampleSaved(true)}>
          Finish sample <ArrowRight size={17} />
        </button>}
        {(onEnquiry || publication || previewForm) && (!stepFlow || contactStep) && <div className="enquiry-fields">
          <div className="enquiry-contact">
            {stepFlow && <h2 ref={contactHeading} tabIndex={-1}>Where should we send your quotation?</h2>}
            {(error || retrySubmission) && <div className="notice error-notice" role="alert"><span>{error || "Checking whether your enquiry was received…"}</span>
              {retrySubmission && <button type="button" className="button button-outline" disabled={sending}
                onClick={() => void sendEnquiry(retrySubmission)}>{sending ? "Retrying…" : "Retry enquiry"}</button>}
            </div>}
            {testing && <p className="muted">Fictional contact details for this test</p>}
            <EnquiryContactFields id={contactId} values={customerTest ? { ...previewContact, phone: "+12025550117", notes: "" } : contact}
              settings={customerEnquiry ? contactSettings : enquiryContactSettings({ contactMethod: "email-only" })}
              experience={experience} issue={contactIssue} locked={inputLocked} readOnly={Boolean(customerTest)} change={changeContact} />
          </div>
          {stepFlow && estimatePanel}
          <div className="enquiry-submit">
            {(publication || previewForm) && <>
              {publication && <input className="enquiry-website" name="website" aria-hidden="true" tabIndex={-1} autoComplete="off" />}
              <p className="muted">{experience?.privacyNotice || `Your answers and contact details are shared with ${quote.business} so they can respond to this enquiry.`}</p>
              <label className="check-field"><input id={contactId + "-consent"} type="checkbox" checked={consent} required disabled={inputLocked}
                aria-invalid={contactIssue?.fieldId === "consent"} aria-describedby={contactIssue?.fieldId === "consent" ? contactId + "-consent-error" : undefined}
                onChange={(event) => { setConsent(event.target.checked); if (contactIssue?.fieldId === "consent") setContactIssue(undefined); }} /> I agree to share my details for this enquiry</label>
              {contactIssue?.fieldId === "consent" && <small className="enquiry-field-error" id={contactId + "-consent-error"} role="alert">{contactIssue.error}</small>}
              {experience?.marketingOptIn && <label className="check-field"><input type="checkbox" checked={marketing} disabled={inputLocked}
                onChange={(event) => setMarketing(event.target.checked)} /> Send me occasional marketing updates (optional)</label>}
            </>}
            <div className="enquiry-submit-actions">
              <button className="button brand-button" type={preview && !customerTest ? "button" : "submit"} disabled={inputLocked || reviewRequired}>{testing ? "Complete test enquiry" : sending ? "Sending…" : publication || previewForm ? theme.cta : "Send sample enquiry"} <ArrowRight size={17} aria-hidden="true" /></button>
              {stepFlow && <button type="button" className="text-link" disabled={inputLocked} onClick={backToEstimate}>Back</button>}
            </div>
          </div>
        </div>}
      </form>
      <p className="estimate-note"><ShieldCheck size={14} /> {publication || previewForm
        ? "This is an estimate. The business confirms the final price and any booking."
        : setupTest ? "This check is private to your workspace." : sample ? "Illustrative prices only. This sample creates no enquiry or booking." : "This estimate is for demonstration."}</p>
    </>}
  </section>;
}
