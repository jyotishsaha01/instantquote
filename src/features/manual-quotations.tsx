"use client";

import Link from "next/link";
import { ArrowLeft, Download, Library, Mail, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type RefObject } from "react";
import { currencies, defaultQuotationValidity, type BusinessProfile } from "../domain/business-profile";
import type { FormalQuotation, QuotationUsage } from "../domain/formal-quotation";
import {
  manualQuotationDefaults, manualQuotationDraft, manualQuotationReady, manualQuotationTotal, type ManualQuotationDraft, type ManualQuotationRecord, type ManualQuotationSummary,
} from "../domain/manual-quotation";
import { money } from "../domain/quote";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { ServiceCatalogue } from "./service-catalogue";
import { createDraftAutosave, DraftRequestError, hasUnsavedDraft } from "./draft-autosave";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";
import { IssuedQuotation } from "./enquiry-quotation";
import { QuotationPriceEditor, quotationPriceFields, readQuotationPriceFields, type QuotationPriceFields } from "./quotation-price-fields";

type DraftFields = Omit<ManualQuotationDraft, "items" | "discountCents" | "taxCents"> & { pricing: QuotationPriceFields };
type QuotationList = { quotations: ManualQuotationSummary[]; usage: QuotationUsage | null; hasMore: boolean };
type OpenQuotation = { id: string; record: ManualQuotationRecord; quotation?: never } | { id: string; quotation: FormalQuotation };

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

function ManualQuotationEditor({ url, catalogueUrl, record, usage, canIssue, canDelete, switchGuard, onIssue, onClose }: {
  url: string; catalogueUrl: string; record: ManualQuotationRecord; usage?: QuotationUsage | null;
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
  const draft = draftFromFields(fields);
  const invalid = draft === null;
  const atLimit = usage && usage.used >= usage.allowance;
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
    const issue = canIssue && button?.getAttribute("value") === "issue";
    setError("");
    if (!draft) {
      setError("Check the line quantities, amounts and contact details. Use the decimal precision supported by the selected currency.");
      return;
    }
    if (issue && !manualQuotationReady(draft)) {
      setError("Add a title, customer name, validity date and at least one described item. Keep the discount within the subtotal.");
      return;
    }
    setBusy(true);
    try {
      const current = editor.snapshot();
      if (current.status === "idle") editor.replace(draft);
      if (!await editor.flush()) return;
      if (issue) {
        const result = await quotationRequest<{ quotation: FormalQuotation }>(url, {
          method: "POST", body: { version: editor.snapshot().revision },
        });
        onIssue(result.quotation);
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The quotation could not be saved. Try again.");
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
  }

  async function close() {
    const safe = !invalid && await editor.flush();
    if (safe || window.confirm("Return to quotations without saving your latest changes?")) onClose();
  }

  return <form onSubmit={save} className="panel" aria-label="Manual quotation">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2>{saved.revision ? "Edit manual quotation" : "New manual quotation"}</h2>
      <button type="button" className="text-link" disabled={busy || saved.status === "loading"} onClick={() => void close()}><ArrowLeft size={16} /> All manual quotations</button>
    </div>
    <fieldset disabled={busy || saved.status === "loading"} className="space-y-4">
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
      {saved.error && <p role="alert" className="notice error-notice">{saved.error}</p>}
      <p role="status">{invalid ? "Check contact details, quantities, and prices before autosave can continue."
        : saved.status === "saving" || saved.status === "pending" ? "Saving draft…"
        : saved.status === "saved" ? "Draft saved." : saved.status === "loading" ? "Loading saved draft…"
        : saved.status === "idle" ? "Changes save automatically." : "Your latest edits are still in this tab."}</p>
      <div className="inline-actions flex-wrap">
        {saved.status === "conflict" ? <button type="button" className="button button-outline" onClick={() => void loadLatest()}>Load saved draft</button>
          : <button type="submit" className="button button-outline" disabled={invalid}>{saved.status === "error" ? "Retry save" : "Save draft"}</button>}
        {canIssue && <button type="submit" value="issue" disabled={Boolean(atLimit) || invalid || saved.status === "conflict"} className="button button-primary">
          {busy ? "Saving…" : "Issue formal quotation"}
        </button>}
        {canDelete && saved.status === "saved" && !invalid && <button type="button" className="button button-outline team-remove"
          onClick={() => void remove()}><Trash2 size={16} /> Delete draft</button>}
      </div>
    </fieldset>
  </form>;
}

export function ManualQuotations({ profile, canIssue, canExport, canDelete, switchGuard }: {
  profile: BusinessProfile; canIssue: boolean; canExport: boolean; canDelete: boolean; switchGuard: DraftSwitchGuard;
}) {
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
        {canExport && <a href={`/api/workspaces/${profile.id}/export?kind=quotations`} className="button button-outline" download>
          <Download size={17} /> Export issued quotations
        </a>}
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
      </> : <ManualQuotationEditor key={selected.id} url={`${url}/${selected.id}`} catalogueUrl={catalogueUrl} record={selected.record} usage={usage}
        canIssue={canIssue} canDelete={canDelete} switchGuard={switchGuard}
        onClose={() => { setSelected(undefined); setRefresh((value) => value + 1); }}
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
