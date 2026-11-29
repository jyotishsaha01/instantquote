"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, CircleCheck, Globe, ListChecks, Paintbrush, Plus, Settings2, Trash2 } from "lucide-react";
import { currencies, currencyDigits, regionalPricing } from "../domain/currency";
import { pricedDraft, quoteDraft } from "../domain/quote-draft";
import { pricingModel, standardPricing } from "../domain/pricing-model";
import { AmountInput } from "./pricing-amount";
import { PricingOptions } from "./pricing-options";
import { money, quoteCurrencyChange } from "../domain/quote";
import type { Field, FieldKind, Pricing, Quote } from "../domain/quote";
import { hasUnsavedDraft } from "./draft-autosave";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { AutomaticQuotationEditor } from "./automatic-quotation-settings";
import { resolveBrandTheme } from "../domain/branding";
import { BrandAppearance, BrandPreview } from "./brand-appearance";
import { BrandEditor } from "./brand-editor";
import { quotePath, useWorkspace, useWorkspaceContext } from "./workspace";
import { QuotePublicationControls } from "./quote-publication-controls";

const tabs = [
  { id: "fields", title: "Form fields", icon: ListChecks },
  { id: "pricing", title: "Pricing", icon: Settings2 },
  { id: "branding", title: "Branding", icon: Paintbrush },
] as const;
type Tab = typeof tabs[number]["id"];

const kinds: Record<FieldKind, string> = {
  quantity: "Quantity", select: "Single choice", checkbox: "Extra / checkbox", text: "Short text", date: "Service date",
};

function Fields({ quote, editDraft }: { quote: Quote; editDraft: (patch: Partial<Quote>) => void }) {
  const [expanded, setExpanded] = useState<string | null>(quote.fields[0]?.id ?? null);
  const [fieldError, setFieldError] = useState("");
  const onFields = (fields: Field[]) => {
    if (quote.pricingModel && !pricingModel(quote.pricingModel, fields)) {
      setFieldError("Clear pricing rules or conditions that use this field or option before changing it.");
      return;
    }
    setFieldError("");
    editDraft({ fields });
  };
  function changeField(id: string, patch: Partial<Field>) {
    onFields(quote.fields.map((field) => {
      if (field.id !== id) return field;
      const { measure, ...rest } = field;
      return { ...rest, ...patch, ...((patch.kind ?? field.kind) === "quantity" && measure && { measure }) };
    }));
  }

  function move(index: number, shift: number) {
    const fields = [...quote.fields];
    [fields[index], fields[index + shift]] = [fields[index + shift], fields[index]];
    onFields(fields);
  }

  return <div className="builder-fields">
    {fieldError && <p role="alert" className="notice error-notice">{fieldError}</p>}
    <label className="input-field"><span>Quote title</span><input maxLength={80} value={quote.title} onChange={(event) => editDraft({ title: event.target.value })} /></label>
    <div className="field-list">
      {quote.fields.map((field, index) => <article key={field.id} className="field-editor">
        <div className="field-editor-heading">
          <button type="button" aria-expanded={expanded === field.id} className="field-toggle" onClick={() => setExpanded(expanded === field.id ? null : field.id)}>
            <span className="field-index">{index + 1}</span><span><strong>{field.label || "Untitled field"}</strong><small>{kinds[field.kind]}</small></span>
          </button>
          <div className="field-actions">
            <button className="icon-button" type="button" aria-label={`Move ${field.label} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
            <button className="icon-button" type="button" aria-label={`Move ${field.label} down`} disabled={index === quote.fields.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
            <button className="icon-button" type="button" aria-label={`Delete ${field.label}`} onClick={() => onFields(quote.fields.filter((item) => item.id !== field.id))}><Trash2 size={15} /></button>
          </div>
        </div>
        {expanded === field.id && <div className="field-editor-body">
          <label className="input-field"><span>Field label</span><input maxLength={60} value={field.label} onChange={(event) => changeField(field.id, { label: event.target.value })} /></label>
          <label className="input-field"><span>Field type</span><select value={field.kind} onChange={(event) => changeField(field.id, { kind: event.target.value as FieldKind })}>
            {Object.entries(kinds).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <label className="check-field field-required"><input type="checkbox" checked={field.required} onChange={(event) => changeField(field.id, { required: event.target.checked })} /> Required field</label>
          {field.kind === "select" && <div className="option-editor">
            {field.options.map((option, optionIndex) => <div key={option.id}>
              <input aria-label={`Option ${optionIndex + 1} label`} maxLength={60} value={option.label} onChange={(event) => changeField(field.id, { options: field.options.map((item) => item.id === option.id ? { ...item, label: event.target.value } : item) })} />
              <button className="icon-button" type="button" aria-label={`Delete option ${optionIndex + 1}`} onClick={() => changeField(field.id, { options: field.options.filter((item) => item.id !== option.id) })}><Trash2 size={15} /></button>
            </div>)}
            <button className="button button-outline" type="button" disabled={field.options.length >= 12}
              onClick={() => changeField(field.id, { options: [...field.options, { id: crypto.randomUUID(), label: "New option", cents: 0 }] })}><Plus size={15} /> Add an option</button>
          </div>}
        </div>}
      </article>)}
    </div>
    <button className="button button-outline add-field" type="button" disabled={quote.fields.length >= 12} onClick={() => {
      const id = crypto.randomUUID();
      onFields([...quote.fields, { id, label: "New field", kind: "text", required: false, rate: 0, options: [] }]);
      setExpanded(id);
    }}><Plus size={17} /> Add a field</button>
  </div>;
}

function PricingEditor({ quote, editDraft, maximum }: { quote: Quote; editDraft: (patch: Partial<Quote>) => void; maximum?: number | null }) {
  const { profile } = useWorkspaceContext();
  const [currencyError, setCurrencyError] = useState("");
  const digits = currencyDigits[quote.currency];
  const region = profile ? regionalPricing[profile.countryCode] : undefined;
  function setPricing(key: keyof Pricing, value: number) {
    editDraft({ pricing: { ...quote.pricing, [key]: value } });
  }

  return <div className="pricing-editor">
    <label className="input-field"><span>Currency</span><select value={quote.currency} onChange={(event) => {
      const currency = event.target.value as Quote["currency"];
      try {
        if (maximum !== null && maximum !== undefined && currencyDigits[currency] !== digits) {
          throw new Error("Clear the automatic issuance maximum before changing to a currency with different precision.");
        }
        editDraft(quoteCurrencyChange(quote, currency));
        setCurrencyError("");
      } catch (issue) { setCurrencyError((issue as Error).message); }
    }}>
      {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
    </select><small>{region ? `Suggested for your business country · ${region.currency}. ` : ""}Changing currency does not apply an exchange rate.</small></label>
    {currencyError && <p role="alert" className="notice error-notice">{currencyError}</p>}
    <div className="input-grid">
      <AmountInput label="Base price" digits={digits} value={quote.pricing.base} change={(value) => setPricing("base", value)} hint="Starting price for every estimate." />
      <AmountInput label="Minimum charge" digits={digits} value={quote.pricing.minimum} change={(value) => setPricing("minimum", value)} hint="Applied after adjustments." />
      <AmountInput label="Surcharge (%)" value={quote.pricing.surcharge} max={10000} change={(value) => setPricing("surcharge", value)} />
      <AmountInput label="Discount (%)" value={quote.pricing.discount} max={10000} change={(value) => setPricing("discount", value)} />
    </div>
    <h3>Field prices</h3>
    {quote.fields.filter((field) => field.kind !== "text" && field.kind !== "date").map((field) => (
      <div className="field-prices" key={field.id}>
        <strong>{field.label}</strong>
        {field.kind === "select"
          ? field.options.map((option) => <AmountInput key={option.id} label={option.label} digits={digits} value={option.cents}
            change={(value) => editDraft({ fields: quote.fields.map((item) => item.id !== field.id ? item : {
              ...item, options: item.options.map((entry) => entry.id === option.id ? { ...entry, cents: value } : entry),
            }) })} />)
          : <AmountInput digits={digits} label={field.kind === "quantity" ? "Price per unit" : "Add-on price"} value={field.rate}
            change={(value) => editDraft({ fields: quote.fields.map((item) => item.id === field.id ? { ...item, rate: value } : item) })} />}
      </div>
    ))}
    <small className="muted">The minimum applies if the adjusted total is below {money(quote.pricing.minimum, quote.currency, quote.locale)}.</small>
    <PricingOptions quote={quote} industry={profile?.industry} taxName={region?.tax ?? "Tax"} change={editDraft} />
  </div>;
}

export function Builder({ initialTab, forms = [], selectedForm }: {
  initialTab?: string; forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary;
}) {
  const { draft, saved, editDraft, configuration, priced } = useWorkspace();
  const router = useRouter();
  const { root, profile, canEditProfile, draftEditor, store: { publishDraft } } = useWorkspaceContext();
  const [tab, setTab] = useState<Tab>(initialTab === "pricing" ? "pricing" : "fields");
  const [published, setPublished] = useState("");
  const [error, setError] = useState("");
  const status = saved?.status;
  const ready = status !== "unavailable" && status !== "loading";
  const canEdit = !profile || (canEditProfile && ready);

  const shouldWarn = useCallback(() => hasUnsavedDraft(draftEditor?.snapshot().status), [draftEditor]);
  useUnsavedDraftWarning(shouldWarn);

  function publish() {
    if (!draft.title.trim() || !draft.business.trim()) {
      setError("Enter a quote title and business name before publishing.");
      return;
    }
    if (draft.fields.some((field) => !field.label.trim() || (field.kind === "select" && (!field.options.length || field.options.some((option) => !option.label.trim()))))) {
      setError("Give each field a label and add named options for each choice field.");
      return;
    }
    setError("");
    setPublished(publishDraft(draft));
  }

  return <>
    <div className="view-heading"><div><p className="view-kicker">WORKSPACE / QUOTATIONS</p><h1>Quote builder</h1><p>Make the form yours and try the estimate as a customer.</p></div>
      <button className="button button-primary" type="button" onClick={publish} disabled={!ready}><Globe size={17} /> Publish local demo</button></div>
    {profile && !canEditProfile && <p className="notice">You can preview this draft. <Link href="/demo/builder">Try editing a sample quote</Link></p>}
    {(status === "idle" || status === "pending" || status === "saving" || status === "saved" || status === "loading") &&
      <div className="draft-status" aria-live="polite">
        <span>{status === "idle" ? canEditProfile ? "Changes save automatically." : "No saved draft yet."
          : status === "saved" ? "Draft saved."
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
    {profile && <QuotePublicationControls workspaceId={profile.id} timeSettings={profile} forms={forms} selectedForm={selectedForm}
      revision={saved?.revision ?? 0} canPublish={canEditProfile && status === "saved"} canEdit={canEditProfile} beforeSwitch={draftEditor?.flush} />}
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {published && <div className="notice" role="status"><CircleCheck size={19} /><span>Local demo published.</span><Link href={quotePath(root, published)}>Open quote page <ArrowRight size={15} /></Link><Link href={`${root}/integration`}>Website integration <ArrowRight size={15} /></Link></div>}
    <div className="builder-grid">
      <section className="panel builder-panel">
        <div className="builder-tabs" aria-label="Editing section">
          {tabs.map(({ id, title, icon: Icon }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} /> {title}</button>)}
        </div>
        <div className="builder-content">
          {tab === "fields" && <fieldset className="draft-fields" disabled={!canEdit}><Fields quote={draft} editDraft={editDraft} /></fieldset>}
          {tab === "pricing" && <fieldset className="draft-fields space-y-6" disabled={!canEdit}>
            <PricingEditor quote={draft} editDraft={editDraft} maximum={priced.automaticIssuance?.maxTotalCents} />
            {profile && <AutomaticQuotationEditor key={draft.currency} currency={draft.currency} settings={priced.automaticIssuance} onChange={(automaticIssuance) => {
              const current = draftEditor?.snapshot().configuration ?? configuration;
              const { automaticIssuance: _previous, ...fresh } = pricedDraft(current, draft.currency);
              const next = { ...fresh, automaticIssuance };
              if (!next.pricingModel && currencyDigits[draft.currency] !== 2) next.pricingModel = standardPricing();
              draftEditor?.replace(quoteDraft(next, next.pricingModel ? draft.currency : next.currencyOverride));
            }} />}
          </fieldset>}
          {tab === "branding" && (profile ? <fieldset disabled={!canEdit} className="draft-fields space-y-4">
            <h3>Form appearance</h3>
            <p>{configuration.appearance ? "This draft has form-specific appearance settings." : "This draft inherits the workspace appearance."} <Link href="/app/settings" className="text-link">Business settings</Link></p>
            <BrandAppearance value={resolveBrandTheme(draft.color, draft.branding)} resetLabel="Use workspace defaults"
              change={(key, value) => {
                const current = draftEditor?.snapshot().configuration ?? configuration;
                draftEditor?.replace({ ...current, appearance: { ...current.appearance, [key]: value } });
              }}
              reset={() => {
                const { appearance: _appearance, ...current } = draftEditor?.snapshot().configuration ?? configuration;
                draftEditor?.replace(current);
              }} />
          </fieldset> : <BrandEditor quote={draft} onChange={editDraft} />)}
        </div>
      </section>
      <div className="preview-panel">
        <BrandPreview quote={draft} />
      </div>
    </div>
  </>;
}
