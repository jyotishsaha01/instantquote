"use client";

import Link from "next/link";
import { ArrowRight, Bookmark, Star } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { PrivateTemplateCard, PrivateTemplateDetails, PrivateTemplateList } from "../domain/private-template";
import { matchesTemplateText } from "../domain/template-search";
import { templateFor } from "../domain/templates";
import { hasWorkspacePermission, type WorkspaceChoice } from "../domain/workspace-team";
import { mutatePrivateTemplate, privateTemplateUrl, type PrivateTemplateMutation } from "./private-template-client";

function readDetails(form: HTMLFormElement): PrivateTemplateDetails {
  const data = new FormData(form);
  return { name: String(data.get("name")), description: String(data.get("description")), category: String(data.get("category")) };
}

function TemplateDetailsFields({ details, prefix }: { details?: PrivateTemplateDetails; prefix: string }) {
  return <>
    <label className="input-field"><span>Template name</span>
      <input name="name" id={`${prefix}-name`} required maxLength={80} defaultValue={details?.name} />
    </label>
    <label className="input-field"><span>Category (optional)</span>
      <input name="category" maxLength={55} defaultValue={details?.category} />
    </label>
    <label className="input-field"><span>Description (optional)</span>
      <textarea name="description" maxLength={250} rows={2} defaultValue={details?.description} />
    </label>
  </>;
}

export function SavePrivateTemplate({ workspaceId, formId, canSave, prepare }: {
  workspaceId: string; formId: string; canSave: boolean; prepare: () => Promise<number | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = readDetails(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const revision = await prepare();
      if (!revision) throw new Error("Save or resolve this form draft before creating a private template.");
      await mutatePrivateTemplate(workspaceId, { action: "save", id: formId, revision, details });
      setSaved(true);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The private template couldn’t be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <details className="panel private-template-save">
    <summary><Bookmark size={17} aria-hidden="true" /> Save as a private template</summary>
    {saved ? <p role="status">Private template saved. <Link className="text-link" href="/app/private-templates">Open private templates <ArrowRight size={15} /></Link></p>
      : <form className="space-y-3" onSubmit={submit}>
        <p>Reuse this form’s settings and pricing in a new quotation form.</p>
        <TemplateDetailsFields prefix="save-template" />
        <button className="button button-primary" disabled={!canSave || busy}>{busy ? "Saving…" : "Save private template"}</button>
        {error && <p className="notice error-notice" role="alert">{error}</p>}
      </form>}
  </details>;
}

async function loadTemplates(workspaceId: string, signal?: AbortSignal) {
  const response = await fetch(privateTemplateUrl(workspaceId), { cache: "no-store", signal });
  if (!response.ok) throw new Error("Private templates couldn’t be loaded. Try again.");
  return await response.json() as PrivateTemplateList;
}

export function PrivateTemplateLibrary({ workspaceId, workspaces }: { workspaceId: string; workspaces: WorkspaceChoice[] }) {
  const [data, setData] = useState<PrivateTemplateList>();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [archived, setArchived] = useState(false);
  const [favourites, setFavourites] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void loadTemplates(workspaceId, controller.signal).then(setData).catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    return () => controller.abort();
  }, [workspaceId, reload]);

  async function mutate(action: PrivateTemplateMutation, message: string) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await mutatePrivateTemplate(workspaceId, action);
      if (action.action === "use") {
        window.location.assign(`/app/builder?form=${encodeURIComponent(result.id)}`);
        return;
      }
      setStatus(message);
      setData(await loadTemplates(workspaceId));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "The private template couldn’t be updated. Try again.");
      if (issue instanceof Error && "status" in issue && issue.status === 409) {
        void loadTemplates(workspaceId).then(setData).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  const templates = data?.templates ?? [];
  const visible = templates.filter((item) => item.archived === archived && (!favourites || item.favourite)
    && (!category || item.category === category) && matchesTemplateText(search, item.name, item.category, item.description));
  const categories = [...new Set(templates.map(({ category }) => category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const destinations = data?.allowance.plan === "agency" ? workspaces.filter((item) =>
    item.id !== workspaceId && hasWorkspacePermission(item.role, "manageForms")) : [];

  return <div className="space-y-5">
    <div className="view-heading">
      <div><h1>Private templates</h1><p>Reuse your best quotation forms across projects.</p></div>
      <Link href="/app/templates" className="button button-outline">Browse industry templates <ArrowRight size={16} /></Link>
    </div>
    {data && <div className="panel private-template-allowance">
      <div><strong>{data.allowance.used} / {data.allowance.limit} private templates</strong>
        <p className="muted">{data.allowance.plan === "agency" ? "Agency allowance shared across eligible workspaces." : "Workspace allowance."} Archived templates count toward your limit.</p></div>
      <Link href="/app/builder" className="text-link">Go to quote builder <ArrowRight size={15} /></Link>
    </div>}
    {error && <div className="notice error-notice" role="alert"><p>{error}</p>
      <button type="button" className="text-link" onClick={() => { setError(""); setReload((value) => value + 1); }}>Refresh library</button>
    </div>}
    <p className={status ? "notice" : "sr-only"} role="status">{status || (!data && !error ? "Loading your private templates…" : "")}</p>
    {data && <>
      <div className="template-gallery-filters">
        <label className="input-field"><span>Search private templates</span><input type="search" value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="Search by name or category" /></label>
        <label className="input-field"><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label className="input-field"><span>Library view</span><select value={archived ? "archived" : "active"} onChange={(event) => setArchived(event.target.value === "archived")}>
          <option value="active">Active</option><option value="archived">Archived</option>
        </select></label>
      </div>
      <label className="check-field"><input type="checkbox" checked={favourites} onChange={(event) => setFavourites(event.target.checked)} /> Favourites only</label>
      {visible.length ? <div className="template-gallery-grid">
        {visible.map((item) => <PrivateTemplateItem key={item.id} item={item} destinations={destinations} busy={busy} mutate={mutate} />)}
      </div> : <div className="panel space-y-2">
        <h2>{archived ? "No archived templates here" : templates.length ? "No matching templates" : "Save your first private template"}</h2>
        <p>{templates.length ? "Try another search or change your filters." : "Open a saved draft in the quote builder and choose Save as a private template."}</p>
        {!templates.length && <Link href="/app/builder" className="text-link">Open quote builder <ArrowRight size={15} /></Link>}
      </div>}
    </>}
  </div>;
}

function PrivateTemplateItem({ item, destinations, busy, mutate }: {
  item: PrivateTemplateCard; destinations: WorkspaceChoice[]; busy: boolean;
  mutate: (action: PrivateTemplateMutation, message: string) => Promise<void>;
}) {
  const selection = { id: item.id, revision: item.revision };
  const name = item.name;
  return <article className="panel private-template-card space-y-3">
    <div className="private-template-card-heading">
      <div>
        {(item.category || templateFor(item.industry)?.name) && <p className="muted">{item.category || templateFor(item.industry)?.name}</p>}
        <h2>{name}</h2>
      </div>
      <button type="button" className="button button-outline" disabled={busy} aria-label={`Favourite ${name}`}
        aria-pressed={item.favourite} onClick={() => void mutate({ action: "favourite", id: item.id, favourite: !item.favourite },
          item.favourite ? "Template removed from favourites." : "Template added to favourites.")}>
        <Star size={17} fill={item.favourite ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </div>
    {item.description && <p>{item.description}</p>}
    <div className="inline-actions flex-wrap">
      {item.archived ? <><button type="button" className="button button-outline" disabled={busy}
        onClick={() => void mutate({ action: "restore", ...selection }, "Template restored.")}>Restore</button>
          <Link className="text-link" href={`/app/builder?template=${item.id}`}>View configuration</Link>
        </> : <>
          <button type="button" className="button button-primary" disabled={busy}
            onClick={() => void mutate({ action: "use", ...selection }, "")}>Use template <ArrowRight size={15} /></button>
          <Link className="text-link" href={`/app/builder?template=${item.id}`}>Edit configuration</Link>
        </>}
    </div>
    <details className="private-template-options">
      <summary>Manage template</summary>
      <form className="space-y-3" key={item.revision} onSubmit={(event) => {
        event.preventDefault();
        void mutate({ action: "details", ...selection, details: readDetails(event.currentTarget) }, "Template details saved.");
      }}>
        <TemplateDetailsFields details={item} prefix={item.id} />
        <button className="button button-outline" disabled={busy}>Save details</button>
      </form>
      {!item.archived && destinations.length > 0 && <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        const destination = String(new FormData(event.currentTarget).get("destination"));
        const target = destinations.find(({ id }) => id === destination);
        if (target && window.confirm(`Copy “${name}” to ${target.name}? The copy will use that workspace’s logo and cover where configured.`)) {
          void mutate({ action: "copy", ...selection, destination, confirmed: true }, `Template copied to ${target.name}.`);
        }
      }}>
        <label className="input-field"><span>Copy to workspace</span>
          <select name="destination" required defaultValue=""><option value="" disabled>Choose a workspace</option>
            {destinations.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select>
        </label>
        <button className="button button-outline" disabled={busy}>Copy template</button>
      </form>}
      <div className="inline-actions flex-wrap">
        {!item.archived && <>
          <button className="text-link" type="button" disabled={busy} onClick={() =>
            void mutate({ action: "duplicate", ...selection }, "Template duplicated.")}>Duplicate</button>
          <button className="text-link" type="button" disabled={busy} onClick={() =>
            void mutate({ action: "archive", ...selection }, "Template archived.")}>Archive</button>
        </>}
        <button className="text-link" type="button" disabled={busy} onClick={() => {
          if (window.confirm(`Permanently delete “${name}” from the private library?`)) {
            void mutate({ action: "delete", ...selection, confirmed: true }, "Template deleted.");
          }
        }}>Delete</button>
      </div>
    </details>
  </article>;
}
