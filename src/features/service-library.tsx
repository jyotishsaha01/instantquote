"use client";

import Link from "next/link";
import { ArrowRight, Package, Plus, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import type { BusinessProfile } from "../domain/business-profile";
import { formatMoney } from "../domain/currency";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { packageTotal, serviceChargingMethods, type ReusableDefinition, type ReusableItem, type ReusableKind, type ReusableService } from "../domain/reusable-service";
import { matchesTemplateText } from "../domain/template-search";
import { hasWorkspacePermission, type WorkspaceChoice } from "../domain/workspace-team";
import { changeServiceLibrary, loadServiceLibrary } from "./service-library-client";
import { ReviewDraftLibraryItem, type BuilderLibraryDraft } from "./service-library-apply";
import { ReusableItemEditor } from "./service-library-editor";

type Mutation = Parameters<typeof changeServiceLibrary>[1];

export function ServiceLibrary({ profile, forms = [], workspaces = [], owner = false, builder, industry }: {
  profile: BusinessProfile; forms?: QuoteFormSummary[]; workspaces?: WorkspaceChoice[]; owner?: boolean;
  builder?: BuilderLibraryDraft; industry?: string;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadServiceLibrary>>>();
  const [kind, setKind] = useState<ReusableKind>("service");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [state, setState] = useState("active");
  const [editor, setEditor] = useState<ReusableItem | "new" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewId, setReviewId] = useState("");
  const [limit, setLimit] = useState(12);
  const [pendingBlocks, setPendingBlocks] = useState("");
  const items = data?.items ?? [];
  const allowance = data?.allowance;
  const capacity = allowance?.capacity;
  const workspace = profile.id;

  useEffect(() => {
    const controller = new AbortController();
    void loadServiceLibrary(workspace, controller.signal).then(setData).catch((issue) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    return () => controller.abort();
  }, [workspace]);

  async function refresh() {
    setData(await loadServiceLibrary(workspace));
  }

  async function mutate(request: Mutation, message: string, fromEditor = false) {
    setBusy(true); setError("");
    try {
      await changeServiceLibrary(workspace, request);
      setMessage(message);
      if (fromEditor) setEditor(null);
      try { await refresh(); }
      catch { setError("The change was saved. Refresh the library to see it."); }
    } catch (issue) {
      if (fromEditor) throw issue;
      setError(issue instanceof Error ? issue.message : "The library couldn’t be updated.");
    } finally { setBusy(false); }
  }

  const services = items.flatMap(({ id, definition, archived, enabled }) => definition.kind === "service" && !archived && enabled
    ? [{ id, definition: definition as ReusableService }] : []);
  const categories = [...new Set(items.filter(({ definition }) => definition.kind === kind).map(({ definition }) => definition.category).filter(Boolean))].sort();
  const visible = items.filter(({ definition, enabled, archived }) => definition.kind === kind
    && (state === "archived" ? archived : !archived && (state === "disabled" ? !enabled : enabled))
    && (!category || category === definition.category)
    && matchesTemplateText(search, definition.name, definition.category, definition.description,
      ...(definition.kind === "service" ? [serviceChargingMethods[definition.rate.method].label, definition.rate.measure?.unit ?? ""]
        : definition.components.map(({ name }) => name))))
    .sort((first, second) => first.definition.name.localeCompare(second.definition.name));
  const destinations = allowance?.plan === "agency" ? workspaces.filter(({ id, role }) =>
    id !== workspace && hasWorkspacePermission(role, "manageForms")) : [];

  return <section className="reusable-library space-y-4" aria-label="Reusable services and packages">
    {!builder && <div className="view-heading"><div><h1>Services and packages</h1>
      <p>Save the work you quote often, then reuse it in any draft.</p></div>
      <Link href="/app/builder?tab=pricing" className="button button-outline">Open quote builder <ArrowRight size={16} /></Link>
    </div>}
    {allowance && !builder && <div className="panel reusable-capacity">
      <div><strong>{allowance.services.used} / {allowance.services.limit} services</strong>
        <strong>{allowance.packages.used} / {allowance.packages.limit} packages</strong></div>
      <p className="muted">Disabled and archived items count toward your library limits.</p>
      {capacity && <details className="space-y-3">
        <summary>Additional package capacity</summary>
        <p>{capacity.blockSize} additional packages per block at {formatMoney(capacity.blockPrice, capacity.currency, profile.locale)} per month.
          {" "}{capacity.activeBlocks} active {capacity.activeBlocks === 1 ? "block" : "blocks"}.
          {capacity.requestedBlocks > capacity.activeBlocks && ` Request for ${capacity.requestedBlocks} total blocks is pending.`}</p>
        {owner && <form className="inline-actions flex-wrap" onSubmit={(event) => {
          event.preventDefault();
          const blocks = Number(pendingBlocks);
          if (Number.isInteger(blocks) && blocks >= 0) void mutate({ action: "request-capacity", blocks },
            blocks > capacity.activeBlocks ? "Capacity request saved for review." : "Pending capacity request updated.");
        }}>
          <label className="input-field"><span>Total blocks requested</span><input type="number" required min="0" max="1000000"
            value={pendingBlocks} onChange={(event) => setPendingBlocks(event.target.value)} /></label>
          <button type="submit" className="button button-outline" disabled={busy}>Request capacity</button>
        </form>}
        <p className="muted">Requests are reviewed before capacity is granted. Payment collection is handled in the billing phase.</p>
      </details>}
    </div>}
    {error && <div className="notice error-notice" role="alert"><p>{error}</p>
      <button className="text-link" type="button" onClick={() => {
        setError(""); void refresh().catch((issue) => setError(issue.message));
      }}>Refresh library</button>
    </div>}
    {message && <p className="notice" role="status">{message}</p>}
    {!data && !error && <p role="status">Loading library…</p>}
    {data && <>
      <div className="reusable-controller">
        <div className="inline-actions flex-wrap" aria-label="Library type">
          {(["service","package"] as const).map((value) => <button type="button" key={value}
            className={`button ${kind === value ? "button-primary" : "button-outline"}`} aria-pressed={kind === value}
            onClick={() => { setKind(value); setCategory(""); setLimit(12); setEditor(null); setReviewId(""); }}>
            {value === "service" ? <Wrench size={16} /> : <Package size={16} />}{value === "service" ? "Services" : "Packages"}
          </button>)}
        </div>
        <button type="button" className="button button-outline" onClick={() => setEditor("new")}><Plus size={16} /> New {kind}</button>
      </div>
      {editor && <ReusableItemEditor key={editor === "new" ? "new-" + kind : editor.id + "-" + editor.revision}
        kind={kind} initial={editor === "new" ? undefined : editor.definition} services={services} currency={profile.currency}
        country={profile.countryCode} industry={industry || profile.industry} cancel={() => setEditor(null)}
        save={(definition: ReusableDefinition) => editor === "new" ? mutate({ action: "create", definition }, `Saved ${kind}.`, true)
          : mutate({ action: "edit", id: editor.id, revision: editor.revision, definition }, `Updated ${kind} defaults.`, true)} />}
      <div className="template-gallery-filters">
        <label className="input-field"><span>Search {kind}s</span><input type="search" value={search} placeholder="Search by name or service"
          onChange={(event) => { setSearch(event.target.value); setLimit(12); }} /></label>
        <label className="input-field"><span>Category</span><select value={category} onChange={(event) => { setCategory(event.target.value); setLimit(12); }}>
          <option value="">All categories</option>{categories.map((name) => <option key={name}>{name}</option>)}</select></label>
        {!builder && <label className="input-field"><span>Library status</span><select value={state} onChange={(event) => {
          setState(event.target.value); setLimit(12); setReviewId("");
        }}><option value="active">Active</option><option value="disabled">Disabled</option><option value="archived">Archived</option></select></label>}
      </div>
      {visible.length ? <div className="reusable-list">
        {visible.slice(0, limit).map((item) => {
          const { id, definition, revision, archived, enabled } = item;
          const price = definition.kind === "service" ? definition.rate.amount : packageTotal(definition)!;
          const unit = definition.kind === "service" ? definition.rate.measure?.unit : undefined;
          const selection = { id, revision };
          return <article className="panel reusable-row" key={id}>
            <div className="reusable-row-name">
              {definition.category && <p className="muted">{definition.category}</p>}
              <h2>{definition.name}</h2>
              {definition.description && <p>{definition.description}</p>}
            </div>
            <p className="reusable-row-rate"><strong>{formatMoney(price, definition.currency, profile.locale, "code")}</strong>
              {unit && <span> / {unit}</span>}
              {definition.kind === "package" && <small>{definition.components.filter(({ included }) => included > 0).length} included services</small>}
            </p>
            <div className="inline-actions flex-wrap">
              {!archived && enabled && (builder || forms.length > 0) && <button type="button" className="button button-outline"
                aria-expanded={reviewId === id} onClick={() => setReviewId(reviewId === id ? "" : id)}>
                {builder ? "Use in draft" : "Review a draft"}
              </button>}
              {!builder && <button className="text-link" type="button" disabled={busy} onClick={() => setEditor(item)}>Edit</button>}
              {!builder && <details className="reusable-management">
                <summary>Manage</summary>
                <div className="inline-actions flex-wrap">
                  {archived ? <button type="button" className="text-link" disabled={busy}
                    onClick={() => void mutate({ action: "restore", ...selection }, "Item restored.")}>Restore</button>
                    : <>
                      <button type="button" className="text-link" disabled={busy}
                        onClick={() => void mutate({ action: enabled ? "disable" : "enable", ...selection }, enabled ? "Item disabled." : "Item enabled.")}>
                        {enabled ? "Disable" : "Re-enable"}</button>
                      <button type="button" className="text-link" disabled={busy} onClick={() =>
                        void mutate({ action: "duplicate", ...selection }, "Item duplicated.")}>Duplicate</button>
                      <button type="button" className="text-link" disabled={busy} onClick={() =>
                        void mutate({ action: "archive", ...selection }, "Item archived.")}>Archive</button>
                    </>}
                  <button type="button" className="text-link" disabled={busy} onClick={() => {
                    if (window.confirm(`Permanently delete “${definition.name}” from the reusable library?`))
                      void mutate({ action: "delete", ...selection, confirmed: true }, "Library item deleted.");
                  }}>Delete</button>
                </div>
                {!archived && !!destinations.length && <form className="space-y-2" onSubmit={(event) => {
                  event.preventDefault();
                  const destination = String(new FormData(event.currentTarget).get("destination"));
                  const target = destinations.find(({ id }) => id === destination);
                  if (target && window.confirm(`Copy to ${target.name}? The copy keeps its ${definition.currency} prices and measurement units. Review destination rates before reuse.`))
                    void mutate({ action: "copy", ...selection, destination, confirmed: true }, `Independent copy saved in ${target.name}.`);
                }}>
                  <label className="input-field"><span>Copy to workspace</span><select name="destination" defaultValue="" required>
                    <option value="" disabled>Select workspace</option>{destinations.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
                  </select></label>
                  <button className="button button-outline" disabled={busy}>Copy item</button>
                </form>}
              </details>}
            </div>
            {reviewId === id && !archived && enabled && <ReviewDraftLibraryItem workspace={workspace} item={item} forms={forms}
              builder={builder} finish={() => {
                if (builder) window.location.assign(`/app/builder?tab=pricing&form=${builder.form}`);
                else { setMessage("The selected draft was updated."); setReviewId(""); }
              }} />}
          </article>;
        })}
      </div> : <p className="panel reusable-editor">No {state} {kind}s match. {state === "active" && "Save an existing rate from the builder or create a library item here."}</p>}
      {visible.length > limit && <button className="button button-outline" type="button" onClick={() => setLimit((lines) => lines + 12)}>Show more {kind}s</button>}
    </>}
  </section>;
}

export function BuilderServiceLibrary({ profile, draft, industry }: { profile: BusinessProfile; draft: BuilderLibraryDraft; industry: string }) {
  const [open, setOpen] = useState(false);
  return <details className="panel reusable-editor space-y-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Use saved services and packages</summary>
    {open && <><Link className="text-link" href="/app/service-library">Manage service library <ArrowRight size={15} /></Link>
      <ServiceLibrary profile={profile} builder={draft} industry={industry} /></>}
  </details>;
}
