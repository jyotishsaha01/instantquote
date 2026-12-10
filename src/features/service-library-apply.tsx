"use client";

import { useState } from "react";
import { formatMoney, minorDecimal, parseDecimal } from "../domain/currency";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { quantityLimit } from "../domain/pricing-model";
import type { ReusableItem } from "../domain/reusable-service";
import { changeServiceLibrary, latestDraftTarget, type DraftLibraryTarget, type LibraryDraftReview } from "./service-library-client";

export type BuilderLibraryDraft = { workspace: string; form: string; prepare: () => Promise<DraftLibraryTarget> };

export function SaveDraftLibraryItem({ draft, field, option }: { draft: BuilderLibraryDraft; field: string; option?: string }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setError(""); setBusy(true);
    try {
      await changeServiceLibrary(draft.workspace, { action: "save-from-draft", ...await draft.prepare(), field, option });
      setSaved(true);
    } catch (issue) { setError(issue instanceof Error ? issue.message : "This item couldn’t be saved."); }
    finally { setBusy(false); }
  }
  return <>
    {saved ? <span className="muted" role="status">{option ? "Package saved" : "Service saved"}</span>
      : <button type="button" className="text-link" onClick={() => void save()} disabled={busy}>
        {busy ? "Saving…" : option ? "Save as reusable package" : "Save as reusable service"}
      </button>}
    {error && <span role="alert" className="error-notice">{error}</span>}
  </>;
}

export function ReviewDraftLibraryItem({ workspace, item, forms, builder, finish }: {
  workspace: string; item: ReusableItem; forms: QuoteFormSummary[]; builder?: BuilderLibraryDraft; finish: () => void;
}) {
  const [form, setForm] = useState(builder?.form ?? "");
  const [replaceOverrides, setReplaceOverrides] = useState(false);
  const [included, setIncluded] = useState<string[]>();
  const [quantityInputChanged, setQuantityInputChanged] = useState(false);
  const [review, setReview] = useState<{ target: DraftLibraryTarget; result: LibraryDraftReview }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draftChanges = review?.result.changes;
  const existing = draftChanges?.some(({ before }) => before !== null);
  const changed = review?.result.quantitiesChanged || draftChanges?.some(({ before, after }) => before !== after);

  async function act(action: "preview" | "apply", overrides = replaceOverrides) {
    if (!form) return;
    setBusy(true); setError("");
    if (action === "preview") setReview(undefined);
    try {
      const target = builder ? await builder.prepare() : await latestDraftTarget(workspace, form);
      if (action === "apply" && (!review || target.draftRevision !== review.target.draftRevision || target.form !== review.target.form))
        throw new Error("The draft changed. Preview its latest prices before applying this item.");
      const counts = quantityInputChanged || review?.result.quantitiesChanged
        ? included?.map((count) => parseDecimal(count.trim(), 3, quantityLimit)) : undefined;
      if (counts?.some((count) => count === null)) throw new Error("Enter valid included quantities before previewing.");
      const result = await changeServiceLibrary<LibraryDraftReview>(workspace, { action, ...target, id: item.id, revision: item.revision,
        replaceOverrides: overrides, confirmed: true, ...(counts && { included: counts as number[] }) });
      if (action === "preview") {
        setReview({ result, target }); setReplaceOverrides(overrides); setQuantityInputChanged(false);
        setIncluded(result.included?.map((count) => minorDecimal(count, 3)));
      }
      else finish();
    } catch (issue) { setError(issue instanceof Error ? issue.message : "This draft could not be updated."); }
    finally { setBusy(false); }
  }

  return <div className="reusable-review space-y-3">
    {!builder && <label className="input-field"><span>Quotation draft</span><select value={form} onChange={(event) => {
      setForm(event.target.value); setReview(undefined); setReplaceOverrides(false); setIncluded(undefined); setQuantityInputChanged(false);
    }}><option value="">Select a draft</option>{forms.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></label>}
    <button className="button button-outline" type="button" disabled={busy || !form}
      onClick={() => void act("preview", false)}>{busy ? "Working…" : "Preview draft pricing"}</button>
    {included && item.definition.kind === "package" && <details className="space-y-2">
      <summary>Customize included quantities for this draft</summary>
      <div className="input-grid">{item.definition.components.map(({ id, name, rate }, index) =>
        <label className="input-field" key={id}><span>{name}{rate.measure ? ` (${rate.measure.unit})` : ""}</span>
          <input inputMode="decimal" value={included[index]} maxLength={8} onChange={(event) => {
            setIncluded(included.map((count, position) => position === index ? event.target.value : count));
            setQuantityInputChanged(true);
          }} /></label>)}</div>
    </details>}
    {review && <>
      <ul className="space-y-1">{review.result.changes.map(({ name, before, after, kept }, index) => <li key={index}>
        <strong>{name}</strong>{" "}{before === null ? "" : `${formatMoney(before, review.result.currency)} → `}
        {formatMoney(after, review.result.currency)}{kept && " · Your draft rate kept"}
      </li>)}</ul>
      {existing && <label className="check-field"><input type="checkbox" checked={replaceOverrides} disabled={busy}
        onChange={(event) => void act("preview", event.target.checked)} /> Replace draft price overrides</label>}
      <p className="muted">Only this draft will change. Published forms and issued quotations keep their prices.</p>
      <button className="button button-primary" type="button" disabled={busy || !changed || quantityInputChanged}
        onClick={() => void act("apply")}>{existing ? "Update this draft" : "Add to this draft"}</button>
    </>}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
  </div>;
}
