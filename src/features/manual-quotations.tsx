"use client";

import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { currencies, type BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation, QuotationUsage } from "../domain/formal-quotation";
import {
  manualQuotationDefaults, manualQuotationDraft, manualQuotationReady, manualQuotationTotal, maxManualQuotationItems,
  parseManualPrice, type ManualQuotationDraft, type ManualQuotationRecord, type ManualQuotationSummary,
} from "../domain/manual-quotation";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { IssuedQuotation } from "./enquiry-quotation";

type DraftFields = Omit<ManualQuotationDraft, "items" | "discountCents" | "taxCents"> & {
  items: { key: string; label: string; quantity: string; unitPrice: string }[];
  discount: string; tax: string;
};
type QuotationList = { quotations: ManualQuotationSummary[]; usage: QuotationUsage; hasMore: boolean };
type OpenQuotation = { id: string; record: ManualQuotationRecord; quotation?: never } | { id: string; quotation: FormalQuotation };

function priceText(cents: number) {
  return cents ? (cents / 100).toFixed(2) : "";
}

function itemFields(label = "", quantity = 1, unitCents = 0) {
  return { key: crypto.randomUUID(), label, quantity: String(quantity), unitPrice: priceText(unitCents) };
}

function inputDraft({ items, discount, tax, ...fields }: DraftFields) {
  return manualQuotationDraft({
    ...fields,
    items: items.map(({ label, quantity, unitPrice }) => ({
      label, quantity: /^\d{1,4}$/.test(quantity) ? Number(quantity) : null, unitCents: parseManualPrice(unitPrice),
    })),
    discountCents: parseManualPrice(discount), taxCents: parseManualPrice(tax),
  });
}

async function quotationRequest<T>(url: string, options?: { method: "PUT" | "POST"; body: unknown }, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store", signal,
    ...(options && { method: options.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The quotation could not be loaded. Try again.");
  return result;
}

function ManualQuotationEditor({ url, record, usage, onSave, onIssue, onClose }: {
  url: string; record: ManualQuotationRecord; usage?: QuotationUsage;
  onSave: (record: ManualQuotationRecord) => void; onIssue: (quotation: FormalQuotation) => void; onClose: () => void;
}) {
  const [fields, setFields] = useState<DraftFields>(() => {
    const { items, discountCents, taxCents, ...saved } = record.draft;
    return { ...saved, items: items.map(({ label, quantity, unitCents }) => itemFields(label, quantity, unitCents)),
      discount: priceText(discountCents), tax: priceText(taxCents) };
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const draft = inputDraft(fields);
  const atLimit = usage && usage.used >= usage.allowance;

  function setField<K extends keyof DraftFields>(key: K, value: DraftFields[K]) {
    setFields((previous) => ({ ...previous, [key]: value }));
    setNotice("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const issue = button?.getAttribute("value") === "issue";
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
      <div className="space-y-3">
        <h3 className="font-semibold">Line items</h3>
        {fields.items.map(({ key, ...item }, index) => {
          const update = (change: Partial<typeof item>) => setField("items", fields.items.map((line) =>
            line.key === key ? { ...line, ...change } : line));
          return <div key={key} className="grid items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,0.65fr)_minmax(0,1fr)_auto]">
            <label className="input-field"><span>Description</span><input aria-label={`Item ${index + 1} description`} maxLength={120}
              value={item.label} onChange={(event) => update({ label: event.target.value })} /></label>
            <label className="input-field"><span>Quantity</span><input aria-label={`Item ${index + 1} quantity`} inputMode="numeric"
              value={item.quantity} onChange={(event) => update({ quantity: event.target.value })} /></label>
            <label className="input-field"><span>Unit price</span><input aria-label={`Item ${index + 1} unit price`} inputMode="decimal"
              value={item.unitPrice} onChange={(event) => update({ unitPrice: event.target.value })} /></label>
            <button type="button" className="button button-quiet" aria-label={`Remove item ${index + 1}`}
              onClick={() => setField("items", fields.items.filter((line) => line.key !== key))}><Trash2 size={16} /></button>
          </div>;
        })}
        <button type="button" className="button button-outline" disabled={fields.items.length >= maxManualQuotationItems}
          onClick={() => setField("items", [...fields.items, itemFields()])}><Plus size={16} /> Add line item</button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="input-field"><span>Discount amount</span><input inputMode="decimal" value={fields.discount}
          onChange={(event) => setField("discount", event.target.value)} /></label>
        <label className="input-field"><span>Tax amount</span><input inputMode="decimal" value={fields.tax}
          onChange={(event) => setField("tax", event.target.value)} /></label>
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
        <button type="submit" value="issue" disabled={atLimit} className="button button-primary">
          {busy ? "Saving…" : "Issue formal quotation"}
        </button>
      </div>
    </fieldset>
  </form>;
}

export function ManualQuotations({ profile }: { profile: BusinessProfile }) {
  const url = `/api/workspaces/${profile.id}/quotations`;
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
      <p>Create a formal quotation for a customer without setting up a public form.</p></div>
      {!selected && <button type="button" className="button button-primary" disabled={busy} onClick={() => {
        setError("");
        setSelected({ id: crypto.randomUUID(), record: { draft: manualQuotationDefaults(profile.currency), version: 0 } });
      }}><Plus size={17} /> New quotation</button>}
    </div>
    {usage && <p>{usage.used} of {usage.allowance} Free quotations used. Resets {new Intl.DateTimeFormat(profile.locale, {
      dateStyle: "medium", timeZone: "UTC",
    }).format(new Date(usage.resetsAt))} at 00:00 UTC.</p>}
    {error && <div className="notice error-notice" role="alert">{error} <button type="button" className="text-link"
      onClick={() => { setError(""); setRefresh((value) => value + 1); }}>Reload list</button></div>}
    {selected ? <>
      {selected.quotation ? <>
        <div><button type="button" className="text-link" onClick={() => setSelected(undefined)}><ArrowLeft size={16} /> All manual quotations</button></div>
        <section className="panel">
          <IssuedQuotation quotation={selected.quotation} url={`${url}/${selected.id}`} workspaceId={profile.id} />
        </section>
      </> : <ManualQuotationEditor key={selected.id} url={`${url}/${selected.id}`} record={selected.record} usage={usage}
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
