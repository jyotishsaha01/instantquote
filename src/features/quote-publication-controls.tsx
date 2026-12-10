"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Copy, Globe, Plus, X } from "lucide-react";
import type { PublicQuote, QuoteFormSummary, QuoteUnavailable, QuoteVersionSummary } from "../domain/quote-publication";
import { QuoteForm } from "./quote-form";
import { useProductCatalogue } from "./product-catalogue";
import { templates } from "../domain/templates";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

export function QuotePublicationControls({ workspaceId, timeSettings, forms, selectedForm, revision, canPublish, canEdit, canReset, beforeSwitch, beforeNavigate, prepareRestore, restored, backup, suggestedTemplate, startCustom = false }: {
  workspaceId: string; timeSettings: WorkspaceTimeSettings; forms: QuoteFormSummary[]; selectedForm?: QuoteFormSummary;
  revision: number; canPublish: boolean; canEdit: boolean; canReset: boolean; beforeSwitch?: () => Promise<boolean>; beforeNavigate?: () => Promise<boolean>; prepareRestore?: () => Promise<number | null>; restored?: boolean; backup?: string; suggestedTemplate?: string; startCustom?: boolean;
}) {
  const router = useRouter();
  const { cards } = useProductCatalogue();
  const categories = [...new Set(cards.map(({category}) => category))];
  const route = `/api/workspaces/${workspaceId}/forms`;
  const [creating, setCreating] = useState(startCustom);
  const [template, setTemplate] = useState(startCustom ? "blank" : suggestedTemplate ?? templates[0].id);
  const [previewedTemplate, setPreviewedTemplate] = useState("");
  const [checkedRevision, setCheckedRevision] = useState<number>();
  const [historical, setHistorical] = useState<PublicQuote>();
  const previewDialog = useRef<HTMLDialogElement>(null);
  const copyField = useRef<HTMLInputElement>(null);
  const [showCopyField, setShowCopyField] = useState(false);
  const [history, setHistory] = useState<QuoteVersionSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const id = selectedForm?.id ?? workspaceId;
  const active = selectedForm?.publishedVersion ?? null;
  const paused = selectedForm?.pausedVersion ?? null;
  const last = selectedForm?.lastVersion ?? 0;
  const checked = last > 0 || checkedRevision === revision;
  const livePath = selectedForm && last > 0 ? `/quote/${selectedForm.slug}` : null;

  async function post(body: object) {
    const response = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? "The quotation couldn’t be updated. Try again.");
    return data;
  }

  async function create(event?: FormEvent) {
    event?.preventDefault();
    if (event && template !== "blank" && !window.confirm("Create a new draft using the selected template?")) return;
    setBusy(true);
    setError("");
    try {
      if (beforeSwitch && !await beforeSwitch()) {
        setError("Save or resolve the current draft before creating another form.");
        return;
      }
      const form = await post(event ? { action: "create", template } : { action: "duplicate", form: id });
      window.location.assign(`/app/builder?form=${form.id}`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The quotation form couldn’t be created.");
    } finally {
      setBusy(false);
    }
  }

  async function change(action: "publish" | "restore" | "archive" | "pause" | "resume", restoreVersion?: number) {
    if (action === "archive" && !window.confirm("Archive this quote form? Its public link will show the unavailable message.")) return;
    if (action === "restore" && !window.confirm(`Restore version ${restoreVersion} into your draft? Any edits in the current draft will be kept in a separate form. The public link keeps its current status.`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const latest = action === "restore" && prepareRestore ? await prepareRestore() : revision;
      if (!latest && (action === "restore" || action === "publish")) throw new Error("Save or resolve the current draft before continuing.");
      const result = await post({ action, form: id, lastVersion: last, publishedVersion: active, pausedVersion: paused,
        revision: latest, restoreVersion, pricingChecked: checked, ...(action === "restore" && { confirmed: true }) });
      if (action === "restore") {
        const destination = new URLSearchParams({ form: id, notice: "restored-draft" });
        if (result.backup) destination.set("backup", result.backup);
        window.location.assign(`/app/builder?${destination}`);
        return;
      }
      setCheckedRevision(undefined);
      setHistory(null);
      const resultMessage = action === "publish" ? result.outcome === "unchanged" ? paused ? "No new changes. This form is paused." : "This version is already live."
        : result.live ? `Version ${result.version} is live.` : result.paused ? `Version ${result.version} is saved. This form is paused.`
          : `Version ${result.version} was published. Refresh to see the current status.`
        : action === "pause" ? "Quote form paused." : action === "resume" ? "Quote form resumed." : "Quote form archived.";
      setMessage(resultMessage);
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The quote form couldn’t be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!livePath) return;
    const url = new URL(livePath, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Public link copied.");
    } catch {
      setShowCopyField(true);
      requestAnimationFrame(() => {
        if (!copyField.current) return;
        copyField.current.value = url;
        copyField.current.focus();
        copyField.current.select();
      });
    }
  }

  async function previewVersion(version: number) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/quote-preview?form=${id}&version=${version}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setHistorical(await response.json());
      requestAnimationFrame(() => previewDialog.current?.showModal());
    } catch {
      setError("This version couldn’t be previewed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAvailability(settings: QuoteUnavailable) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await post({ action: "availability", form: id, lastVersion: last, publishedVersion: active, pausedVersion: paused, unavailable: settings });
      setMessage("Unavailable message saved.");
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The unavailable message couldn’t be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory(before?: number) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${route}?form=${id}${before ? `&before=${before}` : ""}`);
      if (!response.ok) throw new Error();
      const versions: QuoteVersionSummary[] = await response.json();
      setHistory(before ? [...(history ?? []), ...versions] : versions);
    } catch {
      setError("Version history couldn’t be loaded. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resetDefaults() {
    if (!window.confirm("Reset this draft’s questions and prices to the recommended defaults?")) return;
    setBusy(true);
    setError("");
    try {
      await post({ action: "reset-defaults", form: id, revision, confirmed: true });
      window.location.reload();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The draft couldn’t be restored.");
      setBusy(false);
    }
  }

  return <section className="panel quote-forms-panel" aria-label="Quotation forms">
    {restored && <p className="notice" role="status">The selected version is in your draft. Review it before publishing.
      {backup && <> <Link className="text-link" href={`/app/builder?form=${backup}`}>Open the saved copy of your previous draft</Link></>}
    </p>}
    <div className="inline-actions quote-forms-actions">
      <label className="input-field"><span>Quotation form</span>
        <select value={id} disabled={busy} onChange={async (event) => {
          const form = event.target.value;
          setBusy(true);
          if (!beforeNavigate || await beforeNavigate()) window.location.assign(`/app/builder?form=${form}`);
          else setError("Save or resolve the current draft before switching forms.");
          setBusy(false);
        }}>
          {!selectedForm && <option value={workspaceId}>First quotation</option>}
          {forms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
        </select>
      </label>
      {canEdit && <button className="button button-outline" type="button" id="new-quote-form" aria-expanded={creating}
        onClick={() => setCreating(!creating)}><Plus size={16} /> New form</button>}
      {canEdit && selectedForm && <button className="button button-outline" type="button" disabled={busy}
        onClick={() => void create()}><Copy size={15} /> Duplicate form</button>}
      {livePath && <>
        <Link className="text-link" href={livePath} target="_blank" rel="noopener">Open public link</Link>
        <button type="button" className="text-link" onClick={() => void copyLink()}><Copy size={14} /> Copy public link</button>
        {active !== null && <Link className="text-link" href={`/app/integration?form=${id}`}>Website integration</Link>}
      </>}
    </div>
    {last > 0 && <p className="muted">{active !== null ? `Live · Version ${active}` : paused !== null ? `Paused · Version ${paused}` : "Archived"}</p>}
    {showCopyField && <label className="input-field"><span>Public link</span><input ref={copyField} readOnly /></label>}
    {creating && <form className="inline-actions quote-forms-actions" onSubmit={create}>
      <label className="input-field"><span>Starting template</span><select value={template} onChange={(event) => setTemplate(event.target.value)}>
        <option value="blank">Blank form</option>
        {categories.map((category) => <optgroup key={category} label={category}>
          {cards.filter((item) => item.category === category).map((item) => <option key={item.id} value={item.id}>
            {item.title} · {item.plannedTier}
          </option>)}
        </optgroup>)}
      </select></label>
      {cards.some(({id}) => id === template) && <Link className="text-link" target="_blank" rel="noopener"
        href={`/templates/${cards.find(({id}) => id === template)?.slug}`} onClick={() => setPreviewedTemplate(template)}>Preview template</Link>}
      <button className="button button-primary" type="submit"
        disabled={busy || (template !== "blank" && previewedTemplate !== template)}>Create draft</button>
    </form>}
    {canEdit && <div className="quote-publication-actions">
      {last === 0 && <label className="check-field">
        <input type="checkbox" checked={checked && canPublish} disabled={!canPublish || busy}
          onChange={(event) => setCheckedRevision(event.target.checked ? revision : undefined)} /> I reviewed the customer preview and sample prices
      </label>}
      <div className="inline-actions flex-wrap">
        <button type="button" className="button button-primary" disabled={!checked || !canPublish || busy}
          onClick={() => void change("publish")}><Globe size={16} /> {active === null && paused === null ? "Publish quote form" : "Publish new version"}</button>
        {active !== null && <button type="button" className="button button-outline" disabled={busy} onClick={() => void change("pause")}>Pause form</button>}
        {paused !== null && <button type="button" className="button button-outline" disabled={busy} onClick={() => void change("resume")}>Resume form</button>}
        {(active !== null || paused !== null) && <button type="button" className="button button-quiet" disabled={busy} onClick={() => void change("archive")}>Archive form</button>}
        {selectedForm && canReset && <button type="button" className="button button-quiet" disabled={busy}
          onClick={() => void resetDefaults()}>Restore template defaults</button>}
      </div>
    </div>}
    {selectedForm && canEdit && last > 0 && <UnavailableSettings key={id} settings={selectedForm.unavailable} busy={busy} save={saveAvailability} />}
    {last > 0 && <button type="button" className="button button-quiet" disabled={busy}
      onClick={() => history ? setHistory(null) : void loadHistory()}>Version history</button>}
    {history && <ul className="team-list">
      {history.map((item) => <li key={item.version} className="team-row">
        <div className="team-identity"><strong>Version {item.version} · {item.title}</strong>
          <small>{item.version === active ? "Live · " : item.version === paused ? "Paused · " : !item.restorable ? "Preview only · " : ""}
            {item.restoredFrom ? `Restored from version ${item.restoredFrom} · ` : ""}
            {item.publishedBy && `${item.publishedBy} · `}
            <time dateTime={item.createdAt}>{formatWorkspaceTimestamp(item.createdAt, {
              locale: timeSettings.locale, timeZone: item.timeZone ?? timeSettings.timeZone,
            })}</time></small>
          {!!item.changes?.length && <small>{item.changes.join(" · ")}</small>}
        </div>
        <div className="inline-actions flex-wrap">
          <button type="button" className="button button-outline" disabled={busy} onClick={() => void previewVersion(item.version)}>Preview</button>
          {canEdit && <button type="button" className="button button-outline" disabled={busy || !item.restorable}
            onClick={() => void change("restore", item.version)}>Restore to draft</button>}
        </div>
      </li>)}
      {(history.at(-1)?.version ?? 1) > 1 && <li><button type="button" className="button button-quiet" disabled={busy}
        onClick={() => void loadHistory(history.at(-1)?.version)}>Show earlier versions</button></li>}
    </ul>}
    <dialog ref={previewDialog} className="publication-preview-dialog" aria-labelledby="historical-preview-title"
      onClose={() => setHistorical(undefined)}>
      <header className="inline-actions flex-wrap">
        <h2 id="historical-preview-title">Version {historical?.version} · Workspace preview</h2>
        <button type="button" className="button button-outline" onClick={() => previewDialog.current?.close()}><X size={16} /> Close preview</button>
      </header>
      {historical && <QuoteForm key={historical.version} quote={historical.quote} customerTest={{ mode: "test" }} />}
    </dialog>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
  </section>;
}

function UnavailableSettings({ settings, busy, save }: {
  settings?: QuoteUnavailable; busy: boolean; save: (settings: QuoteUnavailable) => Promise<void>;
}) {
  const [kind, setKind] = useState<"" | "email" | "phone">(settings?.contact?.kind ?? "");
  const [contact, setContact] = useState(settings?.contact?.value ?? "");
  return <details className="space-y-2">
    <summary>Unavailable message</summary>
    <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      void save({ message: String(values.get("message") ?? ""), ...(kind && { contact: { kind, value: contact } }) });
    }}>
      <p className="muted">Customers see this message when the form is paused or archived.</p>
      <label className="input-field"><span>Message</span>
        <input name="message" maxLength={280} defaultValue={settings?.message} placeholder="This business isn’t accepting quote requests right now." />
      </label>
      <div className="input-grid">
        <label className="input-field"><span>Alternate contact</span><select value={kind} onChange={(event) => {
          setKind(event.target.value as typeof kind);
          setContact("");
        }}><option value="">None</option><option value="email">Email</option><option value="phone">Telephone</option></select></label>
        {kind && <label className="input-field"><span>{kind === "email" ? "Public email address" : "Public phone number"}</span>
          <input type={kind === "email" ? "email" : "tel"} maxLength={kind === "email" ? 160 : 40} value={contact} required
            onChange={(event) => setContact(event.target.value)} />
        </label>}
      </div>
      <button type="submit" className="button button-outline" disabled={busy}>Save message</button>
    </form>
  </details>;
}
