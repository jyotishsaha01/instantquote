"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Download, FileText, Library, Mail, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from "react";
import { currencies, defaultQuotationValidity, type BusinessProfile } from "../domain/business-profile";
import { quotationStatusLabels, type FormalQuotation, type QuotationUsage } from "../domain/formal-quotation";
import {
  manualQuotationDefaults, manualQuotationDraft, manualQuotationReady, manualQuotationTotal, type ManualQuotationDraft, type ManualQuotationRecord, type ManualQuotationSummary, type QuotationEnquiry,
} from "../domain/manual-quotation";
import { estimateLabel, money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { ServiceCatalogue } from "./service-catalogue";
import { createDraftAutosave, DraftRequestError, hasUnsavedDraft } from "./draft-autosave";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";
import { defaultQuotationPdf, quotationPdfSettings, type QuotationPdfSettings } from "../domain/quotation-pdf-settings";
import { QuotationPdfPanel } from "./quotation-pdf-panel";
import { QuotationDocument } from "./quotation-document";
import { enquiryStatusLabels } from "../domain/quote-enquiry";
import { QuotationRevisions } from "./quotation-revisions";
import { IssuedQuotation } from "./enquiry-quotation";
import { QuotationPriceEditor, quotationPriceFields, readQuotationPriceFields, type QuotationPriceFields } from "./quotation-price-fields";

type DraftFields = Omit<ManualQuotationDraft, "items" | "discountCents" | "taxCents"> & { pricing: QuotationPriceFields };
type QuotationList = { quotations: ManualQuotationSummary[]; usage: QuotationUsage | null; hasMore: boolean };
type OpenQuotation = { id: string; record: ManualQuotationRecord; quotation?: never } | { id: string; quotation: FormalQuotation; enquiry?: QuotationEnquiry };
type QuotationReview = { quotation: FormalQuotation; version: number; review: string };

async function quotationRequest<T>(url: string, options?: { method: "PUT" | "POST" | "DELETE"; body: unknown }, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store", signal,
    ...(options && { method: options.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new DraftRequestError(result?.error || "The quotation could not be loaded. Try again.", response.status);
  if (!result) throw new Error("Couldn’t confirm the quotation change. Try again.");
  return result;
}

type DraftSwitchGuard = RefObject<(() => Promise<boolean>) | undefined>;

function fieldsFromDraft({ items, discountCents, taxCents, ...details }: ManualQuotationDraft): DraftFields {
  return { ...details, pricing: quotationPriceFields({ items, discountCents, taxCents }, details.currency) };
}

function draftFromFields({ pricing, ...details }: DraftFields) {
  const price = readQuotationPriceFields(pricing, details.currency);
  return price ? manualQuotationDraft({ ...details, ...price }) : null;
}

function EnquirySummary({ enquiry, locale }: { enquiry: QuotationEnquiry; locale: string }) {
  return <section className="panel quotation-enquiry-summary" aria-label="Original enquiry">
    <div><h2>{enquiry.name}</h2>
      <p>{[enquiry.email, enquiry.phone].filter(Boolean).join(" · ")}</p>
      <p className="quotation-paper-ref">Enquiry {enquiry.reference}</p>
      <p>Lead status · {enquiryStatusLabels[enquiry.status]}</p>
    </div>
    <div><span>Original customer estimate</span><strong>{estimateLabel(enquiry.totalCents, enquiry.currency, enquiry.estimate, locale)}</strong>
      <span>{enquiry.currency}</span></div>
    <p>Customer details and saved selections come from {enquiry.title}. The original estimate stays with the enquiry.</p>
    {(enquiry.answers.length > 0 || enquiry.notes) && <details><summary>Submitted requirements</summary>
      <dl>{enquiry.answers.map((answer) => <div key={answer.fieldId}><dt>{answer.label}</dt><dd>{answer.displayValue}</dd></div>)}
        {enquiry.notes && <div><dt>Customer message</dt><dd>{enquiry.notes}</dd></div>}</dl>
    </details>}
  </section>;
}

function ManualQuotationEditor({ url, catalogueUrl, record, profile, usage, canIssue, canDelete, switchGuard, onIssue, onClose }: {
  url: string; catalogueUrl: string; record: ManualQuotationRecord; profile: BusinessProfile; usage?: QuotationUsage | null;
  canIssue: boolean; canDelete: boolean; switchGuard: DraftSwitchGuard;
  onIssue: (quotation: FormalQuotation) => void; onClose: () => void;
}) {
  const [fields, setFields] = useState(() => fieldsFromDraft(record.draft));
  const [editor] = useState(() => createDraftAutosave({
    draft: record.version ? { configuration: record.draft, revision: record.version } : null,
    write: async ({ configuration, revision }) => {
      const saved = await quotationRequest<ManualQuotationRecord>(url, { method: "PUT", body: { draft: configuration, version: revision } });
      return { configuration: saved.draft, revision: saved.version };
    },
    read: async () => {
      const saved = await quotationRequest<ManualQuotationRecord>(url);
      if (!saved.draft) throw new Error("This quotation has already been issued.");
      return { configuration: saved.draft, revision: saved.version };
    },
  }));
  const saved = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.serverSnapshot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<QuotationReview>();
  const [pdfOptions, setPdfOptions] = useState<QuotationPdfSettings>();
  const pdfChanged = Boolean(pdfOptions && JSON.stringify(quotationPdfSettings(pdfOptions)) !==
    JSON.stringify(quotationPdfSettings(review?.quotation.pdf ?? defaultQuotationPdf)));
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewing = Boolean(review);
  useEffect(() => { if (reviewing) reviewHeading.current?.focus(); }, [reviewing]);
  const draft = draftFromFields(fields);
  const invalid = draft === null;
  const atLimit = !record.base && usage && usage.used >= usage.allowance;
  const shouldWarn = useCallback(() => invalid || busy || hasUnsavedDraft(editor.snapshot().status), [editor, invalid, busy]);
  useUnsavedDraftWarning(shouldWarn);

  useEffect(() => {
    switchGuard.current = async () => !invalid && !busy && await editor.flush();
    return () => { switchGuard.current = undefined; };
  }, [editor, invalid, busy, switchGuard]);

  function setField<K extends keyof DraftFields>(key: K, value: DraftFields[K]) {
    const next = { ...fields, [key]: value };
    setFields(next);
    setError("");
    const normalized = draftFromFields(next);
    if (normalized) editor.replace(normalized);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const requestReview = button?.getAttribute("value") === "review";
    setError("");
    if (!draft) {
      setError("Check the line quantities, amounts and contact details. Use the decimal precision supported by the selected currency.");
      return;
    }
    if (requestReview && !manualQuotationReady(draft)) {
      setError("Add a title, customer name, validity date and at least one described item. Keep the discount within the subtotal.");
      return;
    }
    setBusy(true);
    try {
      const current = editor.snapshot();
      if (current.status === "idle") editor.replace(draft);
      if (!await editor.flush()) return;
      if (requestReview) {
        const result = await quotationRequest<QuotationReview>(url + "?preview=1");
        if (result.version !== editor.snapshot().revision) {
          setError("The draft changed in another tab. Load the saved draft before reviewing.");
          setReviewedVersion(result.version);
          return;
        }
        setReview(result);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!review || !canIssue || busy || pdfChanged) return;
    setBusy(true);
    setError("");
    try {
      const result = await quotationRequest<{ quotation: FormalQuotation }>(url, {
        method: "POST", body: { version: review.version, review: review.review },
      });
      onIssue(result.quotation);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation could not be issued. Your draft is saved.");
    } finally {
      setBusy(false);
    }
  }

  async function savePdfAppearance() {
    if (!pdfOptions || !draft || busy) return;
    const pdf = quotationPdfSettings(pdfOptions);
    if (!pdf) { setError("Check the PDF appearance settings before saving."); return; }
    setBusy(true);
    setError("");
    try {
      const next = { ...draft, pdf };
      editor.replace(next);
      if (!await editor.flush()) {
        setError(editor.snapshot().error ?? "The PDF appearance could not be saved.");
        return;
      }
      const latest = await quotationRequest<QuotationReview>(url + "?preview=1");
      if (latest.version !== editor.snapshot().revision) {
        setError("This draft changed in another tab. Open the latest version before approving.");
        setReviewedVersion(latest.version);
        setReview(undefined);
        return;
      }
      setFields((current) => ({ ...current, pdf }));
      setReview(latest);
      setPdfOptions(undefined);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The PDF appearance could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Permanently delete this unissued quotation draft?")) return;
    setBusy(true);
    setError("");
    try {
      await quotationRequest(url, { method: "DELETE", body: { version: saved.revision, confirm: true } });
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The draft could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function loadLatest() {
    if (!window.confirm("Discard your unsaved changes and load the saved draft?")) return;
    if (!await editor.loadLatest()) return;
    const latest = editor.snapshot().configuration;
    if (latest) setFields(fieldsFromDraft(latest));
    setError("");
    setReviewedVersion(undefined);
    setPdfOptions(undefined);
  }

  async function close() {
    const safe = !invalid && await editor.flush();
    if (safe || window.confirm("Return to quotations without saving your latest changes?")) onClose();
  }

  function draftTotal() {
    if (!draft) return;
    const subtotal = draft.items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0);
    if (draft.discountCents > subtotal) return;
    const amount = (value: number) => money(value, fields.currency, profile.locale);
    return <dl className="quotation-editor-total" aria-label="Live quotation total">
      <div><dt>Subtotal</dt><dd>{amount(subtotal)}</dd></div>
      <div><dt>Discount</dt><dd>{draft.discountCents > 0 ? "−" : ""}{amount(draft.discountCents)}</dd></div>
      <div><dt>Tax</dt><dd>{amount(draft.taxCents)}</dd></div>
      <div><dt>Total · {fields.currency}</dt><dd>{amount(manualQuotationTotal(draft))}</dd></div>
    </dl>;
  }

  return <div className="quotation-workflow">
    {record.enquiry && <EnquirySummary enquiry={record.enquiry} locale={profile.locale} />}
    {review ? <section className="quotation-review" aria-label="Review quotation">
      <div className="quotation-state-toolbar"><div><h2 ref={reviewHeading} tabIndex={-1}>Review quotation</h2><p>Draft · Version {review.quotation.revision}</p></div>
        <div className="inline-actions flex-wrap">
          <button type="button" className="button button-outline" disabled={busy} onClick={() => { setReview(undefined); setError(""); }}>Edit quotation</button>
          {canIssue && <button type="button" className="button button-primary" disabled={busy || Boolean(atLimit) || pdfChanged}
            onClick={() => void approve()}>{busy ? "Issuing…" : "Approve and issue"}</button>}
        </div>
      </div>
      {atLimit && <p className="notice">The monthly Free limit has been reached. Your draft is saved.</p>}
      {error && <p className="notice error-notice" role="alert">{error}</p>}
      {!canIssue && <p className="notice">An owner or manager can approve and issue this quotation.</p>}
      <QuotationPdfPanel url={url + "/pdf"} quotation={review.quotation}
        draft={{ review: review.review, settings: pdfOptions ?? review.quotation.pdf ?? defaultQuotationPdf,
          change: setPdfOptions, changed: pdfChanged, busy, save: () => void savePdfAppearance() }} />
      <QuotationDocument quotation={review.quotation} status="draft" logo={review.quotation.hasLogo ? url + "?preview=1&asset=logo" : undefined} />
    </section> : <form onSubmit={save} className="panel quotation-editor" aria-label="Prepare quotation">
    <div className="quotation-state-toolbar">
      <div><h2>{record.base ? "Prepare revised quotation" : "Prepare quotation"}</h2><p>Draft · Version {(record.base?.revision ?? 0) + 1}</p></div>
      <button type="button" className="text-link" disabled={busy || saved.status === "loading"} onClick={() => void close()}><ArrowLeft size={16} /> All quotations</button>
    </div>
    <fieldset disabled={busy || saved.status === "loading"} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="input-field"><span>Quotation title</span><input readOnly={Boolean(record.base)} maxLength={120} value={fields.title}
          onChange={(event) => setField("title", event.target.value)} /></label>
        <label className="input-field"><span>Customer name</span><input readOnly={Boolean(record.base)} maxLength={120} value={fields.customerName}
          onChange={(event) => setField("customerName", event.target.value)} /></label>
        <label className="input-field"><span>Customer email (optional)</span><input type="email" readOnly={Boolean(record.base)} maxLength={160} value={fields.customerEmail}
          onChange={(event) => setField("customerEmail", event.target.value)} /></label>
        <label className="input-field"><span>Currency</span><select disabled={Boolean(record.base)} value={fields.currency}
          onChange={(event) => setField("currency", event.target.value as DraftFields["currency"])}>
          {currencies.map((currency) => <option key={currency}>{currency}</option>)}
        </select></label>
      </div>
      <QuotationPriceEditor catalogue={canIssue ? { url: catalogueUrl, currency: fields.currency } : undefined}
        value={fields.pricing} onChange={(pricing) => setField("pricing", pricing)} />
      <div>
        <label className="input-field"><span>Valid through</span><input type="date" value={fields.validUntil}
          onChange={(event) => setField("validUntil", event.target.value)} /></label>
      </div>
      <label className="input-field"><span>Terms (optional)</span><textarea rows={3} maxLength={2000} value={fields.terms}
        onChange={(event) => setField("terms", event.target.value)} /></label>
      {draftTotal() ?? <p className="notice">Check the pricing before reviewing the total.</p>}
      {atLimit && <p className="notice">The monthly Free limit has been reached. You can still save this draft.</p>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {saved.error && <p role="alert" className="notice error-notice">{saved.error}</p>}
      <p role="status">{invalid ? "Check contact details, quantities, and prices before autosave can continue."
        : saved.status === "saving" || saved.status === "pending" ? "Saving draft…"
        : saved.status === "saved" ? "Draft saved." : saved.status === "loading" ? "Loading saved draft…"
        : saved.status === "idle" ? "Changes save automatically." : "Your latest edits are still in this tab."}</p>
      <div className="inline-actions flex-wrap">
        {saved.status === "conflict" || reviewedVersion ? <button type="button" className="button button-outline" onClick={() => void loadLatest()}>Load saved draft</button>
          : <button type="submit" className="button button-outline" disabled={invalid}>{saved.status === "error" ? "Retry save" : "Save draft"}</button>}
        <button type="submit" value="review" disabled={invalid || saved.status === "conflict" || Boolean(reviewedVersion)} className="button button-primary">
          {busy ? "Saving…" : "Review quotation"}
        </button>
        {canDelete && saved.status === "saved" && !invalid && <button type="button" className="button button-outline team-remove"
          onClick={() => void remove()}><Trash2 size={16} /> Delete draft</button>}
      </div>
    </fieldset>
  </form>}
  {record.base && <QuotationRevisions quotation={recordBase(record, profile)}
    url={url.slice(0, url.lastIndexOf("/") + 1) + record.base.id} />}
  </div>;
}

function recordBase(record: ManualQuotationRecord, profile: BusinessProfile) {
  return { revision: record.base?.revision ?? 1, locale: profile.locale, timeZone: profile.timeZone };
}

export function ManualQuotations({ profile, canIssue, canExport, canDelete, canSendEmail, switchGuard }: {
  profile: BusinessProfile; canIssue: boolean; canExport: boolean; canDelete: boolean; canSendEmail?: boolean; switchGuard: DraftSwitchGuard;
}) {
  const url = `/api/workspaces/${profile.id}/quotations`;
  const catalogueUrl = `/api/workspaces/${profile.id}/services`;
  const searchParams = useSearchParams();
  const enquiry = searchParams.get("enquiry");
  const requestedQuote = searchParams.get("quote");
  const quote = requestedQuote && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedQuote) ? requestedQuote : null;
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [list, setList] = useState<QuotationList>();
  const [selected, setSelected] = useState<OpenQuotation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState({ search: "", status: "" });
  const usage = list?.usage;

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (filter.search) query.set("q", filter.search);
    if (filter.status) query.set("status", filter.status);
    if (selected || catalogueOpen || ((enquiry || quote) && busy)) return;
    let checking = false;
    async function load(background = false) {
      if (checking || (background && document.hidden)) return;
      checking = true;
      try {
        const result = await quotationRequest<QuotationList>(`${url}?${query}`, undefined, abort.signal);
        if (!abort.signal.aborted) setList(result);
      } catch {
        if (!abort.signal.aborted && !background) setError("Your quotations could not be loaded. Try again.");
      } finally { checking = false; }
    }
    void load();
    const recheck = () => { if (canIssue) void load(true); };
    const timer = canIssue ? window.setInterval(recheck, 12000) : undefined;
    document.addEventListener("visibilitychange", recheck);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [url, page, refresh, filter, selected, catalogueOpen, canIssue, enquiry, quote, busy]);

  const read = useCallback(async (id: string, signal?: AbortSignal): Promise<OpenQuotation> => {
    const result = await quotationRequest<(ManualQuotationRecord & { quotation?: never }) | { quotation: FormalQuotation; enquiry?: QuotationEnquiry }>(
      `${url}/${id}`, undefined, signal);
    return result.quotation ? { id, quotation: result.quotation, enquiry: result.enquiry } : { id, record: result };
  }, [url]);

  useEffect(() => {
    if (!enquiry && !quote) return;
    const controller = new AbortController();
    setBusy(true);
    setError("");
    const opening = quote ? read(quote, controller.signal) : quotationRequest<{ id: string }>(url,
      { method: "POST", body: { enquiry } }, controller.signal).then(({ id }) => read(id, controller.signal));
    void opening
      .then((record) => { if (!controller.signal.aborted) setSelected(record); })
      .catch((problem: unknown) => {
        if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "This quotation could not be opened.");
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [enquiry, quote, read, url]);

  async function open(id: string) {
    setBusy(true);
    setError("");
    try { setSelected(await read(id)); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "This quotation could not be opened."); }
    finally { setBusy(false); }
  }

  async function createRevision(quotation: FormalQuotation) {
    setBusy(true);
    setError("");
    try {
      const { id } = await quotationRequest<{ id: string }>(url, {
        method: "POST", body: { quotation: quotation.id, revision: quotation.revision },
      });
      setSelected(await read(id));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The revision draft could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setSelected(undefined);
    setError("");
    if (enquiry || quote) window.history.replaceState(null, "", "/app/quotations");
    setRefresh((value) => value + 1);
  }

  function switchPage(value: number) {
    setList(undefined);
    setError("");
    setPage(value);
  }

  function applyFilter(status: string) {
    switchPage(1);
    setFilter({ search: search.trim(), status });
  }

  return <div className="quotation-management view-stack">
    <header className="view-heading">
      <div className="enquiry-heading-title"><span className="enquiry-mark"><FileText size={24} aria-hidden="true" /></span><div>
        <h1>Quotation management</h1><p>{profile.name}</p>
      </div></div>
      {!selected && !catalogueOpen && !busy && <div className="inline-actions flex-wrap">
        {canExport && <a href={`/api/workspaces/${profile.id}/export?kind=quotations`} className="button button-outline" download>
          <Download size={17} /> Export quotations
        </a>}
        <button type="button" className="button button-primary" onClick={() => {
          setError("");
          setSelected({ id: crypto.randomUUID(), record: { draft: { ...manualQuotationDefaults(profile.currency),
            validUntil: defaultQuotationValidity(profile.info.validityDays, profile.timeZone), terms: profile.info.terms }, version: 0 } });
        }}><Plus size={17} /> New quotation</button></div>}
    </header>
    {error && <div className="notice error-notice" role="alert">{error} <button type="button" className="text-link"
      onClick={() => { setError(""); setRefresh((value) => value + 1); }}>Reload list</button></div>}
    {catalogueOpen ? <ServiceCatalogue url={catalogueUrl} currency={profile.currency} onClose={() => setCatalogueOpen(false)} /> : selected ? <>
      {selected.quotation ? <>
        <button type="button" className="text-link quotation-back" onClick={close}><ArrowLeft size={16} /> All quotations</button>
        {selected.enquiry && <EnquirySummary enquiry={selected.enquiry} locale={profile.locale} />}
        <IssuedQuotation key={selected.quotation.revision} quotation={selected.quotation} workspaceId={profile.id} working={busy} customerPhone={selected.enquiry?.phone} canSendEmail={canSendEmail}
          onRevision={() => void createRevision(selected.quotation)} />
      </> : <ManualQuotationEditor key={selected.id} url={`${url}/${selected.id}`} catalogueUrl={catalogueUrl} record={selected.record}
        profile={profile} usage={usage} canIssue={canIssue} canDelete={canDelete} switchGuard={switchGuard}
        onClose={close}
        onIssue={(quotation) => {
          setSelected({ id: quotation.id, quotation, enquiry: selected.record.enquiry });
          setRefresh((value) => value + 1);
        }} />}
    </> : <section className="panel quotation-list-panel" aria-label="Quotations">
      <form className="quotation-filters" onSubmit={(event) => { event.preventDefault(); applyFilter(filter.status); }}>
        <label className="search-field"><Search size={17} aria-hidden="true" /><input aria-label="Search quotations" maxLength={160}
          placeholder="Search customer, quotation or reference" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select aria-label="Filter quotations by status" value={filter.status} onChange={(event) => applyFilter(event.target.value)}>
          <option value="">All statuses</option>
          {(canIssue ? ["draft", "issued", "accepted", "expired"] as const : ["draft"] as const).map((status) =>
            <option value={status} key={status}>{quotationStatusLabels[status]}</option>)}
        </select>
        <button className="button button-outline" type="submit">Search</button>
      </form>
      {busy || (!list && !error) ? <p role="status">Loading quotations…</p> : <>
        {list?.quotations.length === 0 && <p>{filter.search || filter.status ? "No quotations match those filters." : "No quotations yet. Create one here or start from an enquiry."}</p>}
        <ul className="quotation-list">{list?.quotations.map((item) => <li key={item.id}>
          <span className="enquiry-mark"><FileText size={17} aria-hidden="true" /></span>
          <div><strong>{item.title || "Untitled quotation"}</strong><p>
            {item.customer && `${item.customer} · `}{quotationStatusLabels[item.status]} · Version {item.revision}</p>
            <time dateTime={item.updatedAt}>{formatWorkspaceTimestamp(item.updatedAt, profile)}</time></div>
          <strong>{item.totalCents === null ? "—" : money(item.totalCents, item.currency, profile.locale)}</strong>
          <button type="button" className="button button-outline" disabled={busy}
            onClick={() => void open(item.id)}>{item.issuedAt ? "View quotation" : "Resume draft"}</button>
        </li>)}</ul>
        <div className="inline-actions">
          {page > 1 && <button type="button" className="button button-outline" onClick={() => switchPage(page - 1)}>Previous</button>}
          {list?.hasMore && <button type="button" className="button button-outline" onClick={() => switchPage(page + 1)}>Next</button>}
        </div>
      </>}
      {canIssue && <div className="quotation-list-links">
        <button type="button" className="text-link" disabled={busy} onClick={() => setCatalogueOpen(true)}><Library size={16} /> Saved services</button>
        <Link href="/app/quotation-emails" className="text-link"><Mail size={16} /> {canSendEmail ? "Email notifications" : "Quotation email template"}</Link>
        {usage && <span>{usage.used} of {usage.allowance} Free quotations used this month</span>}
      </div>}
    </section>}
  </div>;
}
