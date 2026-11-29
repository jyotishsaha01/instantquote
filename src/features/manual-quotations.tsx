"use client";

import Link from "next/link";
import { ArrowLeft, Library, Mail, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { currencies, defaultQuotationValidity, type BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation, QuotationUsage } from "../domain/formal-quotation";
import {
  manualQuotationDefaults, manualQuotationDraft, manualQuotationReady, manualQuotationTotal, type ManualQuotationDraft, type ManualQuotationRecord, type ManualQuotationSummary,
} from "../domain/manual-quotation";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { ServiceCatalogue } from "./service-catalogue";
import { IssuedQuotation } from "./enquiry-quotation";
import { QuotationPriceEditor, quotationPriceFields, readQuotationPriceFields, type QuotationPriceFields } from "./quotation-price-fields";

type DraftFields = Omit<ManualQuotationDraft, "items" | "discountCents" | "taxCents"> & { pricing: QuotationPriceFields };
type QuotationList = { quotations: ManualQuotationSummary[]; usage: QuotationUsage | null; hasMore: boolean };
type OpenQuotation = { id: string; record: ManualQuotationRecord; quotation?: never } | { id: string; quotation: FormalQuotation };

async function quotationRequest<T>(url: string, options?: { method: "PUT" | "POST"; body: unknown }, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store", signal,
    ...(options && { method: options.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The quotation could not be loaded. Try again.");
  return result;
}

function ManualQuotationEditor({ url, catalogueUrl, record, usage, canIssue, onSave, onIssue, onClose }: {
  url: string; catalogueUrl: string; record: ManualQuotationRecord; usage?: QuotationUsage | null; canIssue: boolean;
  onSave: (record: ManualQuotationRecord) => void; onIssue: (quotation: FormalQuotation) => void; onClose: () => void;
}) {
  const [fields, setFields] = useState<DraftFields>(() => {
    const { items, discountCents, taxCents, ...saved } = record.draft;
    return { ...saved, pricing: quotationPriceFields({ items, discountCents, taxCents }) };
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const { pricing, ...details } = fields;
  const price = readQuotationPriceFields(pricing);
  const draft = price ? manualQuotationDraft({ ...details, ...price }) : null;
  const atLimit = usage && usage.used >= usage.allowance;

  function setField<K extends keyof DraftFields>(key: K, value: DraftFields[K]) {
    setFields((previous) => ({ ...previous, [key]: value }));
    setNotice("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const issue = canIssue && button?.getAttribute("value") === "issue";
    setError("");
    setNotice("");
    if (!draft) {
      setError("Check the line quantities, amounts and contact details. Use up to two decimal places for prices.");
      return;
    }
    if (issue && !manualQuotationReady(draft)) {
      setError("Add a title, customer name, validity date and at least one described item. Keep the discount within the subtotal.");
      return;
    }
    setBusy(true);
    try {
      const saved = await quotationRequest<ManualQuotationRecord>(url, { method: "PUT", body: { draft, version: record.version } });
      onSave(saved);
      if (issue) {
        const result = await quotationRequest<{ quotation: FormalQuotation }>(url, { method: "POST", body: { version: saved.version } });
        onIssue(result.quotation);
      } else {
        setNotice("Draft saved.");
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} className="panel" aria-label="Manual quotation">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2>{record.version ? "Edit manual quotation" : "New manual quotation"}</h2>
      <button type="button" className="text-link" disabled={busy} onClick={onClose}><ArrowLeft size={16} /> All manual quotations</button>
    </div>
    <fieldset disabled={busy} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="input-field"><span>Quotation title</span><input maxLength={120} value={fields.title}
          onChange={(event) => setField("title", event.target.value)} /></label>
        <label className="input-field"><span>Customer name</span><input maxLength={120} value={fields.customerName}
          onChange={(event) => setField("customerName", event.target.value)} /></label>
        <label className="input-field"><span>Customer email (optional)</span><input type="email" maxLength={160} value={fields.customerEmail}
          onChange={(event) => setField("customerEmail", event.target.value)} /></label>
        <label className="input-field"><span>Currency</span><select value={fields.currency}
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
      <p><strong>{`Total · ${draft ? money(manualQuotationTotal(draft), fields.currency) : "—"} ${fields.currency}`}</strong></p>
      {atLimit && <p className="notice">The monthly Free limit has been reached. You can still save this draft.</p>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="inline-actions">
        <button type="submit" className="button button-outline">Save draft</button>
        {canIssue && <button type="submit" value="issue" disabled={atLimit ?? false} className="button button-primary">
          {busy ? "Saving…" : "Issue formal quotation"}
        </button>}
      </div>
    </fieldset>
  </form>;
}

export function ManualQuotations({ profile, canIssue }: { profile: BusinessProfile; canIssue: boolean }) {
  const url = `/api/workspaces/${profile.id}/quotations`;
  const catalogueUrl = `/api/workspaces/${profile.id}/services`;
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [list, setList] = useState<QuotationList>();
  const [selected, setSelected] = useState<OpenQuotation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const usage = list?.usage;

  useEffect(() => {
    const abort = new AbortController();
    void quotationRequest<QuotationList>(`${url}?page=${page}`, undefined, abort.signal)
      .then((result) => { if (!abort.signal.aborted) setList(result); })
      .catch(() => { if (!abort.signal.aborted) setError("Your quotations could not be loaded. Try again."); });
    return () => abort.abort();
  }, [url, page, refresh]);

  async function open(id: string) {
    setBusy(true);
    setError("");
    try {
      const result = await quotationRequest<(ManualQuotationRecord & { quotation?: never }) | { quotation: FormalQuotation }>(`${url}/${id}`);
      setSelected(result.quotation ? { id, quotation: result.quotation } : { id, record: result });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This quotation could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  function switchPage(value: number) {
    setList(undefined);
    setError("");
    setPage(value);
  }

  return <div className="view-stack">
    <div className="view-heading"><div><h1>Quotations</h1>
      <p>{canIssue ? "Create a formal quotation for a customer without setting up a public form."
        : "Prepare drafts for an owner or manager to issue."}</p></div>
      {!selected && !catalogueOpen && <div className="inline-actions flex-wrap">
        {canIssue && <>
          <Link href="/app/quotation-emails" className="button button-outline"><Mail size={17} /> Quotation emails</Link>
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setCatalogueOpen(true)}><Library size={17} /> Saved services</button>
        </>}
        <button type="button" className="button button-primary" disabled={busy} onClick={() => {
        setError("");
        setSelected({ id: crypto.randomUUID(), record: { draft: { ...manualQuotationDefaults(profile.currency),
          validUntil: defaultQuotationValidity(profile.info.validityDays, profile.timeZone), terms: profile.info.terms }, version: 0 } });
      }}><Plus size={17} /> New quotation</button></div>}
    </div>
    {usage && <p>{usage.used} of {usage.allowance} Free quotations used. Resets {new Intl.DateTimeFormat(profile.locale, {
      dateStyle: "medium", timeZone: "UTC",
    }).format(new Date(usage.resetsAt))} at 00:00 UTC.</p>}
    {error && <div className="notice error-notice" role="alert">{error} <button type="button" className="text-link"
      onClick={() => { setError(""); setRefresh((value) => value + 1); }}>Reload list</button></div>}
    {catalogueOpen ? <ServiceCatalogue url={catalogueUrl} currency={profile.currency} onClose={() => setCatalogueOpen(false)} /> : selected ? <>
      {selected.quotation ? <>
        <div><button type="button" className="text-link" onClick={() => setSelected(undefined)}><ArrowLeft size={16} /> All manual quotations</button></div>
        <section className="panel">
          <IssuedQuotation quotation={selected.quotation} workspaceId={profile.id} />
        </section>
      </> : <ManualQuotationEditor key={selected.id} url={`${url}/${selected.id}`} catalogueUrl={catalogueUrl} record={selected.record} usage={usage} canIssue={canIssue}
        onClose={() => setSelected(undefined)}
        onSave={(record) => {
          setSelected({ id: selected.id, record });
          setRefresh((value) => value + 1);
        }}
        onIssue={(quotation) => {
          setSelected({ id: selected.id, quotation });
          setRefresh((value) => value + 1);
        }} />}
    </> : <section className="panel" aria-label="Manual quotations">
      {!list && !error && <p role="status">Loading quotations…</p>}
      {list?.quotations.length === 0 && <p>No manual quotations yet.</p>}
      <ul className="divide-y">{list?.quotations.map((item) => <li key={item.id}
        className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0 break-words"><strong>{item.title || "Untitled quotation"}</strong>
          <p>{item.issuedAt ? "Issued" : "Draft"} · <time dateTime={item.issuedAt ?? item.updatedAt}>
            {formatWorkspaceTimestamp(item.issuedAt ?? item.updatedAt, profile)}</time></p>
        </div>
        <button type="button" className="button button-outline" disabled={busy}
          onClick={() => void open(item.id)}>{item.issuedAt ? "View quotation" : "Resume draft"}</button>
      </li>)}</ul>
      <div className="inline-actions">
        {page > 1 && <button type="button" className="button button-outline" onClick={() => switchPage(page - 1)}>Previous</button>}
        {list?.hasMore && <button type="button" className="button button-outline" onClick={() => switchPage(page + 1)}>Next</button>}
      </div>
    </section>}
  </div>;
}
