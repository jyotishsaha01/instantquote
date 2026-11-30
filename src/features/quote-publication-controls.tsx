"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { Copy, Globe, Plus } from "lucide-react";
import type { QuoteFormSummary, QuoteVersionSummary } from "../domain/quote-publication";
import { officialTemplates, templateFor, templates } from "../domain/templates";
import { industryCategories } from "../domain/industry-configs/catalogue";
import { formatWorkspaceTimestamp, type WorkspaceTimeSettings } from "../domain/workspace-timestamps";

export function QuotePublicationControls({ workspaceId, timeSettings, forms, selectedForm, revision, canPublish, canEdit, canReset, beforeSwitch, beforeNavigate, suggestedTemplate, startCustom = false }: {
  workspaceId: string; timeSettings: WorkspaceTimeSettings; forms: QuoteFormSummary[]; selectedForm?: QuoteFormSummary;
  revision: number; canPublish: boolean; canEdit: boolean; canReset: boolean; beforeSwitch?: () => Promise<boolean>; beforeNavigate?: () => Promise<boolean>; suggestedTemplate?: string; startCustom?: boolean;
}) {
  const router = useRouter();
  const route = `/api/workspaces/${workspaceId}/forms`;
  const [creating, setCreating] = useState(startCustom);
  const [template, setTemplate] = useState(startCustom ? "blank" : suggestedTemplate ?? templates[0].id);
  const [previewedTemplate, setPreviewedTemplate] = useState("");
  const [checkedRevision, setCheckedRevision] = useState<number>();
  const [history, setHistory] = useState<QuoteVersionSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const id = selectedForm?.id ?? workspaceId;
  const active = selectedForm?.publishedVersion ?? null;
  const last = selectedForm?.lastVersion ?? 0;
  const checked = checkedRevision === revision;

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

  async function change(action: "publish" | "restore" | "archive", restoreVersion?: number) {
    if (action === "archive" && !window.confirm("Archive this quotation? Its public link will stop showing an estimate.")) return;
    if (action === "restore" && !window.confirm(`Publish version ${restoreVersion} again? Your current draft will be kept.`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await post({ action, form: id, lastVersion: last, publishedVersion: active, revision, restoreVersion, pricingChecked: checked });
      setCheckedRevision(undefined);
      setHistory(null);
      setMessage(action === "archive" ? "Quotation archived." : action === "restore" ? "Earlier version published as a new version." : "Quotation published.");
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The quotation couldn’t be updated.");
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
      {active !== null && selectedForm && <>
        <Link className="text-link" href={`/quote/${selectedForm.slug}`} target="_blank">Open published quote</Link>
        <Link className="text-link" href={`/app/integration?form=${id}`}>Website integration</Link>
      </>}
    </div>
    {creating && <form className="inline-actions quote-forms-actions" onSubmit={create}>
      <label className="input-field"><span>Starting template</span><select value={template} onChange={(event) => setTemplate(event.target.value)}>
        <option value="blank">Blank form</option>
        {industryCategories.map((category) => <optgroup key={category} label={category}>
          {officialTemplates.filter((item) => item.category === category).map((item) => <option key={item.id} value={item.id}>
            {item.title} · {item.plannedTier}
          </option>)}
        </optgroup>)}
      </select></label>
      {templateFor(template) && <Link className="text-link" target="_blank" rel="noopener"
        href={`/templates/${templateFor(template)?.slug}`} onClick={() => setPreviewedTemplate(template)}>Preview template</Link>}
      <button className="button button-primary" type="submit"
        disabled={busy || (template !== "blank" && previewedTemplate !== template)}>Create draft</button>
    </form>}
    {canEdit && <div className="quote-publication-actions">
      <label className="check-field">
        <input type="checkbox" checked={checked && canPublish} disabled={!canPublish || busy}
          onChange={(event) => setCheckedRevision(event.target.checked ? revision : undefined)} /> I checked the customer preview and prices
      </label>
      <div className="inline-actions">
        <button type="button" className="button button-primary" disabled={!checked || !canPublish || busy}
          onClick={() => void change("publish")}><Globe size={16} /> {active === null ? "Publish quotation" : "Publish new version"}</button>
        {active !== null && <button type="button" className="button button-quiet" disabled={busy} onClick={() => void change("archive")}>Archive published quote</button>}
        {last > 0 && <button type="button" className="button button-quiet" disabled={busy}
          onClick={() => history ? setHistory(null) : void loadHistory()}>Version history</button>}
        {selectedForm && canReset && <button type="button" className="button button-quiet" disabled={busy}
          onClick={() => void resetDefaults()}>Restore template defaults</button>}
      </div>
    </div>}
    {history && <ul className="team-list">
      {history.map((item) => <li key={item.version} className="team-row">
        <div className="team-identity"><strong>Version {item.version} · {item.title}</strong>
          <small>{item.version === active ? "Live · " : ""}{item.restoredFrom ? `Restored from version ${item.restoredFrom} · ` : ""}
            <time dateTime={item.createdAt}>{formatWorkspaceTimestamp(item.createdAt, {
              locale: timeSettings.locale, timeZone: item.timeZone ?? timeSettings.timeZone,
            })}</time></small></div>
        <button type="button" className="button button-outline" disabled={busy || active === item.version}
          onClick={() => void change("restore", item.version)}>Restore as new version</button>
      </li>)}
      {(history.at(-1)?.version ?? 1) > 1 && <li><button type="button" className="button button-quiet" disabled={busy}
        onClick={() => void loadHistory(history.at(-1)?.version)}>Show earlier versions</button></li>}
    </ul>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
  </section>;
}
