"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleCheck, Eye, Globe, GitBranch, ListChecks, Mail, Paintbrush, Redo2, Settings2, Undo2 } from "lucide-react";
import { currencies, currencyDigits, regionalPricing } from "../domain/currency";
import { pricedDraft, quoteDraft, type DraftConfiguration } from "../domain/quote-draft";
import { activePriceValue, basePrices, standardPricing } from "../domain/pricing-model";
import { AmountInput } from "./pricing-amount";
import { PricingOptions } from "./pricing-options";
import { money, quoteCurrencyChange } from "../domain/quote";
import { activeField, choiceField, fieldPreset } from "../domain/field-library";
import { copyPricedField, managedFieldDependency, pricingLibraryProblem, serviceFieldsWithout } from "../domain/pricing-lifecycle";
import { conditionProblem } from "../domain/quote-conditions";
import { QuoteFieldsEditor } from "./quote-fields-editor";
import { QuoteConditionsEditor, TemplateConditionSettings } from "./quote-conditions-editor";
import { QuoteCustomerSettings } from "./quote-customer-settings";
import { timeZoneLabel, timeZonesForCountry } from "../domain/country-time-zones";
import { officialTemplates, templateFor, templates } from "../domain/templates";
import { templateTierRestriction } from "../domain/pricing-entitlements";
import type { TemplateDesign } from "../domain/template-design";
import { pricingSuggestions } from "../domain/pricing-readiness";
import { publicationError } from "../domain/quote-publication";
import type { BasePrice, Field, Quote } from "../domain/quote";
import { hasUnsavedDraft } from "./draft-autosave";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { AutomaticQuotationEditor } from "./automatic-quotation-settings";
import { resolveBrandTheme } from "../domain/branding";
import { BrandAppearance, BrandPreview } from "./brand-appearance";
import { BrandEditor } from "./brand-editor";
import { packageOptionsFromField, serviceRateFromField } from "../domain/reusable-service";
import { SaveDraftLibraryItem, type BuilderLibraryDraft } from "./service-library-apply";
import { BuilderServiceLibrary } from "./service-library";
import { NamedServiceEditor } from "./named-service-editor";
import { quotePath, useWorkspace, useWorkspaceContext } from "./workspace";
import { SavePrivateTemplate } from "./private-template-library";
import { QuotePublicationControls } from "./quote-publication-controls";

const tabs = [
  { id: "fields", title: "Form fields", icon: ListChecks },
  { id: "pricing", title: "Pricing", icon: Settings2 },
  { id: "branding", title: "Branding", icon: Paintbrush },
  { id: "customer", title: "Customer settings", icon: Mail },
  { id: "conditions", title: "Conditions", icon: GitBranch },
] as const;
type Tab = typeof tabs[number]["id"];

function PricingEditor({ quote, editDraft, maximum, libraryDraft }: { quote: Quote; editDraft: (patch: Partial<Quote>) => void; maximum?: number | null; libraryDraft?: BuilderLibraryDraft }) {
  const { profile, pricingAccess } = useWorkspaceContext();
  const [currencyError, setCurrencyError] = useState("");
  const [serviceError, setServiceError] = useState("");
  const digits = currencyDigits[quote.currency];
  const region = profile ? regionalPricing[profile.countryCode] : undefined;
  const labels: Record<BasePrice, string> = { base: "Base price", minimum: "Minimum service price", surcharge: "Surcharge", discount: "Discount" };
  function setPricing(key: BasePrice, value: number) {
    editDraft({ pricing: { ...quote.pricing, [key]: value } });
  }
  function setServices(fields: Field[]) {
    const next = { ...quote, fields };
    const library = quote.pricingModel?.library;
    const problem = conditionProblem(next) ?? (library && pricingLibraryProblem(next, library));
    const existing = conditionProblem(quote) ?? (library && pricingLibraryProblem(quote, library));
    if (problem && problem !== existing) { setServiceError(problem); return; }
    setServiceError("");
    editDraft({ fields });
  }

  return <div className="pricing-editor">
    <label className="input-field"><span>Currency</span><select value={quote.currency} onChange={(event) => {
      const currency = event.target.value as Quote["currency"];
      try {
        if (currency === quote.currency) return;
        if (maximum !== null && maximum !== undefined && currencyDigits[currency] !== digits) {
          throw new Error("Clear the automatic issuance maximum before changing to a currency with different precision.");
        }
        const next = quoteCurrencyChange(quote, currency);
        if (!window.confirm(`Change this draft to ${currency}? Review each rate and the customer estimate in the new currency before publishing.`)) return;
        editDraft(next);
        setCurrencyError("");
      } catch (issue) { setCurrencyError((issue as Error).message); }
    }}>
      {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
    </select><small>{region ? `Suggested for your business country · ${region.currency}. ` : ""}Changing currency does not apply an exchange rate.</small></label>
    {currencyError && <p role="alert" className="notice error-notice">{currencyError}</p>}
    <div className="input-grid">
      {basePrices.map((key) => {
        const percent = key === "discount" || key === "surcharge";
        const disabled = quote.pricing.disabled ?? [];
        const paused = disabled.includes(key);
        return <div className="space-y-1" key={key}>
          <AmountInput label={labels[key] + (percent ? " (%)" : "")} digits={percent ? 2 : digits}
            value={quote.pricing[key]} max={percent ? 10000 : undefined} change={(value) => setPricing(key, value)} />
          {quote.pricing[key] > 0 && <button className="text-link" type="button" aria-label={(paused ? "Resume " : "Pause ") + labels[key].toLowerCase()}
            onClick={() => {
              const next = paused ? disabled.filter((item) => item !== key) : [...disabled, key];
              const pricing = { ...quote.pricing, disabled: next };
              const library = quote.pricingModel?.library;
              const problem = library && pricingLibraryProblem({ ...quote, pricing }, library);
              if (problem && problem !== pricingLibraryProblem(quote, library!)) { setServiceError(problem); return; }
              setServiceError("");
              editDraft({ pricing });
            }}>{paused ? "Resume" : "Pause"}</button>}
        </div>;
      })}
    </div>
    <NamedServiceEditor quote={quote} change={editDraft} />
    {profile && libraryDraft && <BuilderServiceLibrary profile={profile} draft={libraryDraft} industry={quote.industry} />}
    <h3>Field prices</h3>
    {serviceError && <p role="alert" className="notice error-notice">{serviceError}</p>}
    {quote.fields.filter((field) => !field.settings?.informationOnly && !field.settings?.pricingInputFor
      && (field.kind === "quantity" || field.kind === "checkbox" || choiceField(field.kind))).map((field) => (
      <div className="field-prices" key={field.id}>
        <label className="input-field"><span>Service name</span><input defaultValue={field.label} maxLength={60}
          onBlur={(event) => {
            const label = event.currentTarget.value.trim();
            if (!label) { event.currentTarget.value = field.label; return; }
            if (label !== field.label) editDraft({ fields: quote.fields.map((item) => item.id === field.id ? { ...item, label } : item) });
          }} /></label>
        {!activeField(field) && <small>Paused</small>}
        {choiceField(field.kind)
          ? field.options.map((option) => <AmountInput key={option.id} label={option.label} digits={digits} value={option.cents}
            change={(value) => editDraft({ fields: quote.fields.map((item) => item.id !== field.id ? item : {
              ...item, options: item.options.map((entry) => entry.id === option.id ? { ...entry, cents: value } : entry),
            }) })} />)
          : <AmountInput digits={digits} label={field.kind === "quantity" ? "Price per unit" : "Add-on price"} value={field.rate}
            change={(value) => editDraft({ fields: quote.fields.map((item) => item.id === field.id ? { ...item, rate: value } : item) })} />}
        {libraryDraft && packageOptionsFromField(field).map((option) => <div className="inline-actions flex-wrap" key={option.id}>
          <small>{option.label}</small><SaveDraftLibraryItem draft={libraryDraft} field={field.id} option={option.id} />
        </div>)}
        <div className="inline-actions flex-wrap">
          {libraryDraft && serviceRateFromField(field) && <SaveDraftLibraryItem draft={libraryDraft} field={field.id} />}
          <button type="button" className="text-link" aria-label={(activeField(field) ? "Pause " : "Resume ") + field.label}
            onClick={() => setServices(quote.fields.map((item) => item.id === field.id ? { ...item,
              settings: { preset: fieldPreset(item), ...item.settings, disabled: activeField(item) },
            } : item))}>{activeField(field) ? "Pause" : "Resume"}</button>
          <button type="button" className="text-link" aria-label={"Duplicate " + field.label} onClick={() => {
            const next = copyPricedField(quote, field, () => crypto.randomUUID(), pricingAccess.authorConditions);
            if (typeof next === "string") setServiceError(next);
            else setServices(next);
          }}>Duplicate</button>
          <button type="button" className="text-link" aria-label={"Remove " + field.label} onClick={() => {
            const blocked = managedFieldDependency(quote, field.id);
            if (blocked) { setServiceError(blocked); return; }
            if (window.confirm(`Remove “${field.label}” and its related service questions from this draft?`)) {
              setServices(serviceFieldsWithout(quote.fields, field.id));
            }
          }}>Remove</button>
        </div>
      </div>
    ))}
    <small className="muted">Current minimum · {money(activePriceValue(quote.pricing, "minimum"), quote.currency, quote.locale)}.</small>
    <PricingOptions quote={quote} industry={profile?.industry} taxName={region?.tax ?? "Tax"} change={editDraft} libraryDraft={libraryDraft} />
  </div>;
}

export function Builder({ initialTab, forms = [], selectedForm, editingTemplate, startCustom, canUseStudio }: {
  initialTab?: string; forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary; editingTemplate?: { name: string; archived: boolean }; startCustom?: boolean; canUseStudio?: boolean;
}) {
  const { draft, saved, editDraft: applyDraft, configuration, priced } = useWorkspace();
  const router = useRouter();
  const { root, profile, canEditProfile, draftEditor, pricingAccess, store: { publishDraft } } = useWorkspaceContext();
  const [tab, setTab] = useState<Tab>(initialTab === "pricing" ? "pricing" : "fields");
  const [published, setPublished] = useState("");
  const [error, setError] = useState("");
  const [mobilePanel, setMobilePanel] = useState<"edit" | "preview">("edit");
  const [selectedAppearance, setSelectedAppearance] = useState("");
  const [appearancePreview, setAppearancePreview] = useState<TemplateDesign>();
  const [history, setHistory] = useState<{ undo: DraftConfiguration[]; redo: DraftConfiguration[] }>({ undo: [], redo: [] });
  const previewRef = useRef<HTMLDivElement>(null);
  const publicationRef = useRef<HTMLDivElement>(null);
  const status = saved?.status;
  const ready = status !== "unavailable" && status !== "loading";
  const canEdit = !profile || (canEditProfile && ready);
  const check = useCallback(() => publicationError(configuration, draft.currency, draft.timeZone), [configuration, draft.currency, draft.timeZone]);
  const readiness = profile && ready && saved?.configuration ? check() : null;
  const suggestions = profile && canEdit && tab === "pricing"
    ? pricingSuggestions(draft.pricing, draft.fields, draft.pricingModel) : [];
  const workspaceIndustry = profile?.industry.trim();
  const matchingTemplate = templateFor(workspaceIndustry)?.id
    ?? templates.find(({ name }) => name.toLowerCase() === workspaceIndustry?.toLowerCase())?.id;

  function currentDraft() { return draftEditor?.snapshot().configuration ?? configuration; }
  function remember(previous: DraftConfiguration) {
    setHistory((state) => ({ undo: [...state.undo.slice(-19), previous], redo: [] }));
  }
  function editDraft(patch: Partial<Quote>) {
    if (draftEditor && canEdit) remember(currentDraft());
    applyDraft(patch);
  }
  function replaceDraft(next: DraftConfiguration) {
    if (!draftEditor || !canEdit) return;
    const previous = currentDraft();
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    remember(previous);
    draftEditor.replace(next);
  }
  function travel(direction: "undo" | "redo") {
    if (!draftEditor || !canEdit) return;
    const target = history[direction].at(-1);
    if (!target) return;
    const opposite = direction === "undo" ? "redo" : "undo";
    setHistory({ ...history, [direction]: history[direction].slice(0, -1), [opposite]: [...history[opposite].slice(-19), currentDraft()] });
    draftEditor.replace(target);
  }

  function openPreview() {
    setMobilePanel("preview");
    requestAnimationFrame(() => previewRef.current?.focus());
  }

  const shouldWarn = useCallback(() => hasUnsavedDraft(draftEditor?.snapshot().status), [draftEditor]);
  useUnsavedDraftWarning(shouldWarn);

  function publish() {
    if (!draft.title.trim() || !draft.business.trim()) {
      setError("Enter a quote title and business name before publishing.");
      return;
    }
    const problem = publicationError(quoteDraft(draft, draft.currency), draft.currency, draft.timeZone);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setPublished(publishDraft(draft));
  }

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / QUOTATIONS</p><h1>{editingTemplate ? editingTemplate.archived ? "View private template" : "Edit private template" : "Quote builder"}</h1>
      <p>{editingTemplate?.name || "Make the form yours and try the estimate as a customer."}</p>
      {editingTemplate && <Link className="text-link" href="/app/private-templates" onClick={async (event) => {
        event.preventDefault();
        if (await draftEditor?.flush()) router.push("/app/private-templates");
      }}>Back to private templates</Link>}</div>
      {profile ? <div className="inline-actions flex-wrap">
        {canUseStudio && !editingTemplate && <Link className="button button-outline"
          href={`/app/pricing-studio${selectedForm ? "?form=" + selectedForm.id : ""}`}
          onClick={async (event) => {
            if (!draftEditor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            const destination = event.currentTarget.getAttribute("href");
            if (destination && await draftEditor.flush()) router.push(destination);
          }}>Pricing Testing Studio</Link>}
        <button className="button button-outline" type="button" onClick={openPreview}><Eye size={17} /> Preview quote</button>
      </div>
        : <button className="button button-primary" type="button" onClick={publish} disabled={!ready}><Globe size={17} /> Publish local demo</button>}</div>
    {editingTemplate?.archived
      ? <p className="notice">Restore this template from the library to edit or reuse it.</p>
      : profile && !canEditProfile && <p className="notice">You can preview this draft. <Link href="/demo/builder">Try editing a sample quote</Link></p>}
    {!editingTemplate?.archived && (status === "idle" || status === "pending" || status === "saving" || status === "saved" || status === "loading") &&
      <div className="draft-status" aria-live="polite">
        <span>{status === "idle" ? canEditProfile ? "Changes save automatically." : "No saved draft yet."
          : status === "saved" ? editingTemplate ? "Template saved." : "Draft saved."
          : status === "loading" ? "Loading saved draft…" : "Saving draft…"}</span>
        {status === "idle" && canEditProfile && <button type="button" className="button button-outline" onClick={() => {
          draftEditor?.replace(configuration);
          void draftEditor?.save();
        }}>Save draft</button>}
      </div>}
    {(status === "error" || status === "conflict" || status === "unavailable") &&
      <div className="notice error-notice" role="alert">
        <span>{saved?.error ?? "The saved draft couldn’t be loaded."}{status === "conflict" && " Your edits are still visible in this tab."}</span>
        {status === "error"
          ? <button type="button" className="button button-outline" onClick={() => void draftEditor?.save()}>Retry save</button>
          : <button type="button" className="button button-outline" onClick={() => void draftEditor?.loadLatest()}>
            {status === "conflict" ? "Discard edits and load saved draft" : "Retry loading"}</button>}
      </div>}
    {profile && !editingTemplate && <div ref={publicationRef} tabIndex={-1}><QuotePublicationControls workspaceId={profile.id} timeSettings={profile} forms={forms} selectedForm={selectedForm}
      revision={saved?.revision ?? 0} canPublish={canEditProfile && status === "saved" && !readiness} canEdit={canEditProfile}
      beforeSwitch={draftEditor?.flush} suggestedTemplate={matchingTemplate} startCustom={startCustom}
      canReset={status === "saved" && templateFor(draft.industry)?.id === draft.industry} />
      {readiness && canEdit && <p className="notice" role="status">{readiness}</p>}
    </div>}
    {suggestions.length > 0 && <aside className="notice" aria-label="Private pricing suggestions">
      <ul className="list-disc pl-4">{suggestions.map((suggestion) => <li key={suggestion}>{suggestion}</li>)}</ul>
    </aside>}
    {profile && !editingTemplate && canEditProfile && draftEditor && selectedForm && <SavePrivateTemplate key={selectedForm.id}
      workspaceId={profile.id} formId={selectedForm.id} canSave={canEdit && Boolean(saved?.revision)}
      prepare={async () => await draftEditor.flush() ? draftEditor.snapshot().revision : null} />}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {published && <div className="notice" role="status"><CircleCheck size={19} /><span>Local demo published.</span><Link href={quotePath(root, published)}>Open quote page <ArrowRight size={15} /></Link><Link href={`${root}/integration`}>Website integration <ArrowRight size={15} /></Link></div>}
    {profile && <div className="builder-mobile-toggle" aria-label="Mobile builder view">
      <button type="button" className="button button-outline" aria-pressed={mobilePanel === "edit"} onClick={() => setMobilePanel("edit")}>Edit form</button>
      <button type="button" className="button button-outline" aria-pressed={mobilePanel === "preview"} onClick={openPreview}>Customer preview</button>
    </div>}
    <div className="builder-grid" data-mobile-panel={profile ? mobilePanel : undefined}>
      <section className="panel builder-panel">
        {draftEditor && <div className="builder-edit-tools inline-actions flex-wrap">
          <button type="button" className="button button-outline" disabled={!canEdit || !history.undo.length} onClick={() => travel("undo")}><Undo2 size={15} /> Undo</button>
          <button type="button" className="button button-outline" disabled={!canEdit || !history.redo.length} onClick={() => travel("redo")}><Redo2 size={15} /> Redo</button>
        </div>}
        <div className="builder-tabs" aria-label="Editing section">
          {tabs.filter(({ id }) => id !== "conditions" || pricingAccess.authorConditions).map(({ id, title, icon: Icon }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} /> {title}</button>)}
        </div>
        <div className="builder-content">
          {tab === "fields" && <fieldset className="draft-fields" disabled={!canEdit}><QuoteFieldsEditor quote={draft} editDraft={editDraft} /></fieldset>}
          {tab === "pricing" && <fieldset className="draft-fields space-y-6" disabled={!canEdit}>
            <TemplateConditionSettings quote={draft} change={editDraft} />
            <PricingEditor quote={draft} editDraft={editDraft} maximum={priced.automaticIssuance?.maxTotalCents}
              libraryDraft={profile && canEdit && selectedForm && draftEditor && !editingTemplate ? {
                workspace: profile.id, form: selectedForm.id, prepare: async () => {
                  if (!await draftEditor.flush() || !draftEditor.snapshot().revision) throw new Error("Save this draft before using the library.");
                  return { form: selectedForm.id, draftRevision: draftEditor.snapshot().revision };
                },
              } : undefined} />
            {profile && !editingTemplate && <AutomaticQuotationEditor key={draft.currency} currency={draft.currency} settings={priced.automaticIssuance} onChange={(automaticIssuance) => {
              const current = draftEditor?.snapshot().configuration ?? configuration;
              const { automaticIssuance: _previous, ...fresh } = pricedDraft(current, draft.currency);
              const next = { ...fresh, automaticIssuance };
              if (!next.pricingModel && currencyDigits[draft.currency] !== 2) next.pricingModel = standardPricing();
              replaceDraft(quoteDraft(next, next.pricingModel ? draft.currency : next.currencyOverride));
            }} />}
          </fieldset>}
          {tab === "conditions" && pricingAccess.authorConditions && profile && <fieldset className="draft-fields" disabled={!canEdit}>
            <QuoteConditionsEditor quote={draft} forms={forms} formId={selectedForm?.id} workspaceId={profile.id} change={editDraft} />
          </fieldset>}
          {tab === "customer" && <fieldset className="draft-fields space-y-4" disabled={!canEdit}>
            <QuoteCustomerSettings quote={draft} change={editDraft} />
            {profile && <label className="input-field"><span>Form time zone</span>
              <select value={draft.fieldRegion?.timeZone ?? draft.timeZone} onChange={(event) => {
                if (!window.confirm("Set this draft’s new time zone for customer date and time fields?")) return;
                editDraft({ fieldRegion: { countryCode: draft.fieldRegion?.countryCode ?? profile.countryCode, timeZone: event.target.value } });
              }}>
                {Array.from(new Set([draft.fieldRegion?.timeZone ?? draft.timeZone ?? "UTC",
                  ...timeZonesForCountry(draft.fieldRegion?.countryCode ?? profile.countryCode)])).map((zone) =>
                  <option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}
              </select></label>}
          </fieldset>}
          {tab === "branding" && (profile ? <fieldset disabled={!canEdit} className="draft-fields space-y-4">
            <h3>Form appearance</h3>
            <p>{configuration.appearance ? "This draft has form-specific appearance settings." : "This draft inherits the workspace appearance."} <Link href="/app/settings" className="text-link">Business settings</Link></p>
            <div className="inline-actions flex-wrap">
              <label className="check-field"><input type="checkbox" checked={draft.experience?.showLogo !== false}
                onChange={(event) => editDraft({ experience: { ...draft.experience, showLogo: event.target.checked } })} /> Show business logo</label>
              <label className="check-field"><input type="checkbox" checked={draft.experience?.showCover !== false}
                onChange={(event) => editDraft({ experience: { ...draft.experience, showCover: event.target.checked } })} /> Show business cover</label>
            </div>
            <label className="input-field"><span>Template appearance</span><select value={selectedAppearance} onChange={(event) => {
              setSelectedAppearance(event.target.value);
              setAppearancePreview(undefined);
            }}>
              <option value="">Choose a design</option>
              {officialTemplates.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.plannedTier}</option>)}
            </select></label>
            <button type="button" className="button button-outline" disabled={!selectedAppearance} onClick={() => {
              const design = templateFor(selectedAppearance)?.design;
              if (!design) return;
              setAppearancePreview(design);
              openPreview();
            }}>Preview appearance</button>
            <BrandAppearance value={resolveBrandTheme(draft.color, draft.branding)} resetLabel="Use workspace defaults"
              change={(key, value) => {
                const current = draftEditor?.snapshot().configuration ?? configuration;
                replaceDraft({ ...current, appearance: { ...current.appearance, [key]: value } });
              }}
              reset={() => {
                if (!window.confirm("Use the workspace appearance for this draft?")) return;
                const { appearance: _appearance, ...current } = draftEditor?.snapshot().configuration ?? configuration;
                replaceDraft(current);
              }} />
          </fieldset> : <BrandEditor quote={draft} onChange={editDraft} />)}
        </div>
      </section>
      <div ref={previewRef} tabIndex={-1} className="preview-panel">
        {profile && canEdit && !editingTemplate && <div className="inline-actions flex-wrap builder-preview-tools">
          {selectedForm && status === "saved" && <Link className="text-link" href={`/app/onboarding?form=${selectedForm.id}&setup=pricing`}>
            Verify saved prices</Link>}
          <button type="button" className="text-link" onClick={() => publicationRef.current?.focus()}>Publication controls</button>
        </div>}
        {appearancePreview && <div className="notice space-y-2">
          <p role="status">Previewing {templateFor(appearancePreview.templateId)?.title}</p>
          {templateTierRestriction(appearancePreview.templateId, pricingAccess) &&
            <p>{templateFor(appearancePreview.templateId)?.plannedTier} or higher is needed to publish this design.</p>}
          <div className="inline-actions flex-wrap">
            <button type="button" className="button button-primary"
              disabled={!canEdit || Boolean(templateTierRestriction(appearancePreview.templateId, pricingAccess))}
              onClick={() => {
                editDraft({ design: appearancePreview });
                setAppearancePreview(undefined);
              }}>Apply appearance</button>
            <button type="button" className="text-link" onClick={() => setAppearancePreview(undefined)}>Cancel preview</button>
          </div>
        </div>}
        <BrandPreview initialDevice="mobile" quote={appearancePreview ? { ...draft, design: appearancePreview } : draft}
          issue={!ready ? "The saved draft is unavailable." : check()}
          versions={profile ? { workspace: profile.id, form: selectedForm, canGenerate: canEdit,
            configuration: appearancePreview ? { ...configuration, design: appearancePreview } : configuration } : undefined} />
      </div>
    </div>
  </>;
}
