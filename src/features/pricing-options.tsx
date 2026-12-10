"use client";

import { useState } from "react";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { defaultQuotationValidity } from "../domain/business-profile";
import { homeCleaningTemplate } from "../domain/industry-configs/home-cleaning";
import { activeDeposit, activeTip, fallingTierTotal, pricingModel, quantityLimit, standardPricing, type PriceCondition,
  type PriceRule, type PriceTax, type PricingModel, type PricingUnit } from "../domain/pricing-model";
import { activeOptions, sellingField } from "../domain/field-library";
import { industryRecommendations } from "../domain/industry-configs/catalogue";
import { changeFieldUnit, suggestedFieldUnits } from "../domain/field-units";
import type { Field, Quote } from "../domain/quote";
import { isLibraryCapability, pricingCapabilities, recommendedCapabilities, type PricingCapabilityId } from "../domain/pricing-capabilities";
import type { PricingLibrary } from "../domain/pricing-library";
import { newLibraryRule, PricingLibraryEditor } from "./pricing-library-editor";
import { useWorkspaceContext } from "./workspace";
import { AmountInput } from "./pricing-amount";
import { templateFor } from "../domain/templates";
import { CatalogueServices } from "./catalogue-services";
import { pricingLibraryProblem, pricingRuleDependency } from "../domain/pricing-lifecycle";
import { useProductCatalogue } from "./product-catalogue";
import { regionalSettings } from "../domain/markets";

import { SaveDraftLibraryItem, type BuilderLibraryDraft } from "./service-library-apply";

type Capability = PricingCapabilityId | "tip" | "unit-charge";
const capabilityDefaults: [Capability, string, string][] = [
  ...pricingCapabilities.map(({ id, label, help }): [Capability,string,string] => [id,label,help]),
  ["tip", "Voluntary tips", "Offer optional fixed, percentage or custom tips."],
  ["unit-charge", "Quantity or distance charge", "Add a selling charge for each measured unit."],
];
const basics = new Set<Capability>(["PC01","PC02","PC05","PC06","PC11"]);

const presets: Record<string, { outcome: PricingModel["outcome"]; suggestions: Capability[] }> = {
  cleaning: { outcome: "exact", suggestions: ["PC09","PC20","PC07"] },
  detailing: { outcome: "exact", suggestions: ["PC07","tip","PC20"] },
  washing: { outcome: "exact", suggestions: ["PC04","PC13","PC16"] },
  photography: { outcome: "range", suggestions: ["PC18","PC14","PC17"] },
  construction: { outcome: "range", suggestions: ["PC14","PC19","PC04"] },
  consulting: { outcome: "manual", suggestions: ["PC03","PC19","PC20"] },
  catering: { outcome: "exact", suggestions: ["PC13","PC18","PC20"] },
};

export function ConditionPicker({ label, fields, value, change }: {
  label: string; fields: Field[]; value?: PriceCondition; change: (value?: PriceCondition) => void;
}) {
  const choices = fields.flatMap((field) => {
    const values = field.kind === "select" ? activeOptions(field).map(({ id, label }) => ({ value: id as string | boolean, label }))
      : field.kind === "checkbox" ? [{ value: true, label: "Yes" }, { value: false, label: "No" }] : [];
    return values.map((choice) => ({ label: field.label + " · " + choice.label,
      condition: { field: field.id, equals: choice.value } }));
  });
  const current = choices.findIndex(({ condition }) => condition.field === value?.field && condition.equals === value?.equals);
  return <label className="input-field"><span>{label}</span>
    <select value={current} onChange={(event) => change(choices[Number(event.target.value)]?.condition)}>
      <option value={-1}>Always</option>
      {choices.map((choice, i) => <option key={JSON.stringify(choice.condition)} value={i}>{choice.label}</option>)}
    </select>
  </label>;
}

function MeasureEditor({ field, digits, country, model, conditions, change }: {
  field: Field; digits: number; country: string; model: PricingModel; conditions?: Quote["conditions"]; change: (field: Field) => void;
}) {
  const [notice, setNotice] = useState("");
  const measure = field.measure ?? { unit: "items", step: 1000 };
  return <details className="space-y-2">
    <summary>{field.label} units and tiers</summary>
    <div className="input-grid">
      <label className="input-field"><span>Unit</span><select value={measure.unit}
        onChange={(event) => {
          const next = changeFieldUnit(field, event.target.value as PricingUnit, model, conditions);
          if (typeof next === "string") setNotice(next);
          else if (
            !field.rate || window.confirm("Convert the selling rate to the new unit? Review the customer estimate after saving.")
          ) { setNotice(""); change(next); }
        }}>
        {suggestedFieldUnits(country).map((unit) => <option key={unit}>{unit}</option>)}
      </select></label>
      <label className="input-field"><span>Allowed increment</span><select value={measure.step} onChange={(event) =>
        change({ ...field, measure: { ...measure, step: Number(event.target.value) } })}>
        {[1000,500,250,100,50,10,1].map((step) => <option key={step} value={step}>{step / 1000}</option>)}
      </select></label>
    </div>
    {notice && <p role="status" className="notice">{notice}</p>}
    {measure.tiers?.map((tier, index, tiers) => <div className="input-grid" key={index}>
      <AmountInput label="Band starts at" value={tier.from} change={(from) => {
        if (index) change({ ...field, measure: { ...measure, tiers: tiers.map((other, i) => i === index ? { ...other, from } : other) } });
      }} max={quantityLimit} digits={3} hint={index === 0 ? "First band starts at zero." : undefined} />
      <AmountInput label="Whole-volume rate" value={tier.rate} digits={digits} change={(rate) =>
        change({ ...field, measure: { ...measure, tiers: tiers.map((other, i) => i === index ? { ...other, rate } : other) } })} />
      {index > 0 && <button type="button" className="text-link" onClick={() =>
        change({ ...field, measure: { ...measure, tiers: tiers.filter((_, i) => i !== index) } })}>Remove band</button>}
    </div>)}
    {fallingTierTotal(measure) && <p className="notice" role="status">The total can decrease at a band boundary. One rate applies to the whole quantity.</p>}
    {measure.tiers && <div className="inline-actions flex-wrap">
      <button type="button" className="text-link" onClick={() => change({ ...field, measure: { ...measure, tiersEnabled: measure.tiersEnabled === false } })}>
        {measure.tiersEnabled === false ? "Resume bulk pricing" : "Pause bulk pricing"}
      </button>
      <button type="button" className="text-link" onClick={() => {
        if (window.confirm("Remove the bulk price bands from this draft?")) change({ ...field, measure: { unit: measure.unit, step: measure.step } });
      }}>Remove price bands</button>
    </div>}
    <button type="button" className="text-link" disabled={(measure.tiers?.length ?? 0) >= 8} onClick={() => {
      const tiers = measure.tiers ?? [{ from: 0, rate: field.rate }];
      const from = (tiers.at(-1)?.from ?? 0) + measure.step;
      change({ ...field, measure: { ...measure, tiers: [...tiers, { from, rate: field.rate }] } });
    }}>Add price band</button>
  </details>;
}

export function PricingOptions({ quote, industry, taxName, change, libraryDraft }: {
  quote: Quote; industry?: string; libraryDraft?: BuilderLibraryDraft; taxName: string; change: (patch: Partial<Quote>) => void;
}) {
  const { pricingAccess } = useWorkspaceContext();
  const studio = useProductCatalogue();
  const capabilities = capabilityDefaults.map(([id,label,help]): [Capability,string,string] => {
    const editorial = studio.capabilities[id];
    return editorial ? [id,editorial.label,editorial.description] : [id,label,help];
  });
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const model = quote.pricingModel ?? standardPricing();
  const digits = currencyDigits[quote.currency];
  const country = quote.fieldRegion?.countryCode ?? quote.countryCode ?? "";
  const market = studio.markets[country];
  const imperial = (market?.unit ?? regionalSettings(country).measurement) === "imperial";
  const templateKey = quote.industry === homeCleaningTemplate.id ? "cleaning" : quote.industry;
  const regional = presets[industry?.trim().toLowerCase() ?? ""] ?? presets[templateKey] ?? { outcome: "exact", suggestions: ["PC07","PC20"] as Capability[] };
  const official = templateFor(quote.industry);
  const suggestedOutcome = official?.id === quote.industry ? official.recommendedOutcome : regional.outcome;
  const quantities = quote.fields.filter((field) => field.kind === "quantity" && sellingField(field));

  function update(next: PricingModel, fields = quote.fields) {
    if (!pricingModel(next, fields)) {
      setError("Check rule names, band order and field references. Date ranges for the same field can’t overlap.");
      return;
    }
    setError("");
    change({ pricingModel: next, fields });
  }
  const setOutcome = (outcome: PricingModel["outcome"]) => {
    if (outcome !== "exact" && (activeTip(model) || activeDeposit(model) > 0)) {
      setError("Pause tips and the deposit estimate before using a range or manual review.");
      return;
    }
    update({ ...model, outcome, rangeAllowance: outcome === "range" ? Math.max(1, model.rangeAllowance) : 0 });
  };
  const saveLibrary = (library: PricingLibrary, fields = quote.fields) => update({ ...model, library }, fields);
  const setField = (field: Field) => {
    const fields = quote.fields.map((other) => other.id === field.id ? field : other);
    if (model.library && field.measure?.tiers?.length && field.measure.tiersEnabled !== false) {
      const problem = pricingLibraryProblem({ ...quote, fields }, model.library);
      if (problem && problem !== pricingLibraryProblem(quote, model.library)) { setError(problem); return; }
    }
    update(model, fields);
  };

  function addRule(capability: Capability, name: string) {
    if (model.rules.length >= 16) { setError("This form already has 16 pricing adjustments."); return; }
    let fields = quote.fields;
    const discount = capability === "PC09" || capability === "PC10";
    const mode = capability === "PC08" || capability === "PC10" ? "percent" : capability === "unit-charge" ? "units" : "fixed";
    const rule: PriceRule = { id: capability + "-" + crypto.randomUUID(), name, direction: discount ? "discount" : "charge",
      mode, value: 0, ...(!discount && { taxable: true }) };
    if (mode === "units") {
      if (!quantities.length) { setError("Add a quantity or distance field before adding a per-unit charge."); return; }
      rule.quantityField = quantities[0].id;
    }
    if (capability === "PC12") {
      if (!pricingAccess.authorConditions) return;
      const source = fields.find(({ kind, options }) => kind === "checkbox" || (kind === "select" && options.length));
      if (!source) { setError("Add a checkbox or choice field to control when this adjustment applies."); return; }
      rule.when = { field: source.id, equals: source.kind === "checkbox" ? true : source.options[0].id };
    }
    if (capability === "PC17") {
      if (fields.length >= 12) { setError("A seasonal adjustment needs room for a service-date field."); return; }
      const date = defaultQuotationValidity(1, quote.timeZone ?? "UTC");
      const id = crypto.randomUUID();
      fields = [...fields, { id, label: "Service date", kind: "date", required: true, rate: 0, options: [] }];
      rule.season = { field: id, from: date, through: date };
    }
    update({ ...model, rules: [...model.rules, rule] }, fields);
  }

  function activate(capability: Capability, name: string) {
    if (isLibraryCapability(capability)) {
      const library = model.library ?? { version: 1, rules: [] };
      if (library.rules.length >= 12) { setError("This form already has twelve versioned rules."); return; }
      const rule = newLibraryRule(capability, quote.fields);
      const next = { ...library, rules: [...library.rules, rule] };
      const problem = pricingLibraryProblem(quote, next);
      saveLibrary(problem ? { ...library, rules: [...library.rules, { ...rule, enabled: false }] } : next);
      return;
    }
    if (capability === "PC14" || capability === "PC19") { setOutcome(capability === "PC14" ? "range" : "manual"); return; }
    if (capability === "PC18" || capability === "tip") {
      if (model.outcome !== "exact") { setError("Choose an exact estimate to offer a deposit or tip."); return; }
      update({ ...model, ...(capability === "PC18" ? { deposit: 2500, depositEnabled: true } : { tip: { fixed: [], percentages: [], customMaximum: 100 * 10 ** digits } }) });
      return;
    }
    if (capability === "PC20") {
      const id = crypto.randomUUID();
      const name = model.taxes.length ? `Tax ${model.taxes.length + 1}` : market?.taxLabel ?? taxName;
      update({ ...model, taxes: [...model.taxes, { id, name, mode: "exclusive", value: model.taxes.length ? 0 : market?.taxBasisPoints ?? 0 }] });
      return;
    }
    if (capability === "PC13") {
      const quantity = quantities.find(({ measure }) => !measure?.tiers && (measure?.step ?? 1000) <= 1000);
      if (quantity) {
        const measure = quantity.measure ?? { unit: "items" as const, step: 1000 };
        setField({ ...quantity, measure: { ...measure, tiers: [{ from: 0, rate: quantity.rate }, { from: 10000, rate: quantity.rate }] } });
        return;
      }
    }
    const unit = ({ PC03: "hours", PC04: imperial ? "sq ft" : "m²", PC15: "days", PC16: imperial ? "miles" : "km",
      PC13: "items" } as Partial<Record<Capability, PricingUnit>>)[capability];
    if (unit) {
      if (quote.fields.length >= 12) { setError("This form already has 12 fields."); return; }
      const field: Field = { id: crypto.randomUUID(), label: name, kind: "quantity", required: true, rate: 0, options: [],
        measure: { unit, step: capability === "PC03" ? 500 : 1000, ...(capability === "PC13" && { tiers: [{ from: 0, rate: 0 }] }) } };
      update(model, [...quote.fields, field]);
      return;
    }
    addRule(capability, name);
  }

  function inUse(id: Capability) {
    if (isLibraryCapability(id)) return model.library?.rules.some((rule) => rule.capability === id) ?? false;
    const capabilityUnits: Partial<Record<Capability, PricingUnit[]>> = {
      PC03: ["hours"], PC04: ["sq ft", "sq yd", "m²"], PC15: ["days", "minutes"], PC16: ["miles", "km"],
    };
    const units = capabilityUnits[id];
    if (units) return quote.fields.some((field) => field.measure && units.includes(field.measure.unit));
    if (id === "PC13") return quote.fields.some((field) => field.measure?.tiers);
    if (id === "PC14") return model.outcome === "range";
    if (id === "PC19") return model.outcome === "manual";
    if (id === "PC18") return model.deposit > 0;
    if (id === "PC20") return model.taxes.length > 0;
    if (id === "tip") return Boolean(model.tip);
    return model.rules.some((rule) => rule.id.startsWith(id + "-"));
  }

  const available = (id: Capability) => id === "unit-charge"
    ? pricingAccess.allowed.includes("PC02") && pricingAccess.allowed.includes("PC07")
    : (id !== "PC28" || pricingAccess.premium) && pricingAccess.allowed.includes(id === "tip" ? "PC20" : id);
  const industryId = studio.cards.find(({id}) => id === quote.industry)?.industryId;
  const configured = industryId ? studio.industries[industryId] : undefined;
  const recommendations = pricingCapabilities.filter(({id}) => industryId && studio.capabilities[id]?.recommended.includes(industryId)).map(({id}) => id);
  const catalogueSuggestions = [...(configured?.essentials ?? []),
    ...(configured?.recommendations ?? (official ? industryRecommendations(official.id) : [])),...recommendations];
  const recommended = [...new Set([...catalogueSuggestions, ...recommendedCapabilities(industry ?? "", templateKey),
    ...regional.suggestions, "PC07","PC20","PC18","PC09","PC16"] as Capability[])]
    .filter((id) => !inUse(id) && (available(id) || (isLibraryCapability(id) && catalogueSuggestions.some((suggestion) => suggestion === id)))).slice(0, 2);
  const taxChange = (tax: PriceTax) => update({ ...model, taxes: model.taxes.map((item) => item.id === tax.id ? tax : item) });
  const ruleChange = (rule: PriceRule) => update({ ...model, rules: model.rules.map((item) => item.id === rule.id ? rule : item) });
  const tip = model.tip;

  return <section className="space-y-5" aria-label="Pricing options">
    <div className="input-grid">
      <label className="input-field"><span>Quotation outcome</span><select value={model.outcome} onChange={(event) => setOutcome(event.target.value as PricingModel["outcome"])}>
        <option value="exact">Exact estimate</option><option value="range">Estimated range</option><option value="manual">Manual review</option>
      </select><small>Suggested for this business · {suggestedOutcome === "range" ? "Estimated range" : suggestedOutcome === "manual" ? "Manual review" : "Exact estimate"}</small></label>
      {model.outcome === "range" && <AmountInput label="Upper estimate allowance" value={model.rangeAllowance} digits={digits}
        change={(rangeAllowance) => update({ ...model, rangeAllowance })} hint="Added to the lower estimate before tax. You'll review the final price." />}
    </div>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    {recommended.length > 0 && <div className="space-y-2"><h3>Suggested pricing options</h3><div className="inline-actions flex-wrap">
      {recommended.map((id) => {
        const option = capabilities.find(([key]) => key === id)!;
        return <button className="button button-outline" type="button" key={id} onClick={() => activate(option[0], option[1])}>
          {available(id) ? "Add" : "Preview"} {option[1].toLowerCase()}</button>;
      })}
    </div></div>}
    {pricingAccess.allowed.includes("PC06") && <CatalogueServices quote={quote} add={(field) => change({ fields: [...quote.fields, field] })} />}
    <details className="space-y-2"><summary>Browse all pricing options</summary>
      <label className="input-field"><span>Search pricing options</span><input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <ul className="space-y-2">{capabilities.filter(([id,name,help]) => (id !== "PC12" || pricingAccess.authorConditions) && (name + " " + help).toLowerCase().includes(search.trim().toLowerCase()))
        .map(([id,name,help]) => <li key={id} className="space-y-1">
          <div className="inline-actions flex-wrap"><strong>{name}</strong><small>{available(id) ? "Available" : "Preview only"}</small>
            {basics.has(id) ? <small>Use the basic field and pricing controls</small> : inUse(id)
              ? <small>Configured in this draft</small>
              : <button type="button" className="text-link" onClick={() => activate(id,name)}>
                {available(id) ? "Add" : "Preview"} {name.toLowerCase()}</button>}</div>
          <p className="muted">{help}</p>
        </li>)}</ul>
      <p className="muted">Preview-only options can be saved in a draft. Publishing requires an approved workspace pricing policy.</p>
    </details>
    {quantities.map((field) => <MeasureEditor key={field.id} field={field} digits={digits}
      country={country} model={model} conditions={quote.conditions} change={setField} />)}
    {pricingAccess.authorConditions && quote.fields.some(({ kind }) => kind === "select" || kind === "checkbox") && <details className="space-y-2">
      <summary>Field applicability</summary>
      {quote.fields.map((field) => <ConditionPicker key={field.id} label={field.label + " is shown when"} fields={quote.fields.filter(({ id }) => id !== field.id)}
        value={field.when} change={(when) => {
          const { when: _old, ...other } = field;
          setField({ ...other, ...(when && { when }) });
        }} />)}
    </details>}
    {model.rules.length > 0 && <div className="space-y-3"><h3>Adjustments and additional charges</h3>
      <p>Charges without a condition are mandatory. Add a customer checkbox to offer an optional charge.</p>
      {model.rules.map((rule) => <div key={rule.id} className="field-prices space-y-2">
        {rule.enabled === false && <small>Paused · saved settings</small>}
        <div className="input-grid"><label className="input-field"><span>Adjustment name</span>
          <input value={rule.name} maxLength={70} onChange={(event) => ruleChange({ ...rule, name: event.target.value })} /></label>
          <AmountInput label={rule.mode === "percent" ? "Percentage" : rule.mode === "units" ? "Charge per unit" : "Amount"}
            value={rule.value} digits={rule.mode === "percent" ? 2 : digits} max={rule.mode === "percent" ? 10000 : undefined}
            change={(value) => ruleChange({ ...rule, value })} />
        </div>
        {rule.quantityField && <label className="input-field"><span>Measured field</span><select value={rule.quantityField}
          onChange={(event) => ruleChange({ ...rule, quantityField: event.target.value })}>
          {quantities.map(({ id,label }) => <option key={id} value={id}>{label}</option>)}
        </select></label>}
        {rule.direction === "charge" && <label className="check-field"><input type="checkbox" checked={rule.taxable}
          onChange={(event) => ruleChange({ ...rule, taxable: event.target.checked })} /> Include in taxable subtotal</label>}
        {pricingAccess.authorConditions && <ConditionPicker label="Apply adjustment when" fields={quote.fields} value={rule.when} change={(when) => {
          const { when: _old, ...other } = rule;
          ruleChange({ ...other, ...(when && { when }) });
        }} />}
        {rule.season && <div className="input-grid">
          {(["from","through"] as const).map((key) => <label className="input-field" key={key}>
            <span>{key === "from" ? "Season starts" : "Season ends (inclusive)"}</span><input type="date" value={rule.season?.[key]}
              onChange={(event) => ruleChange({ ...rule, season: { ...rule.season!, [key]: event.target.value } })} /></label>)}
        </div>}
        <div className="inline-actions flex-wrap">
          {libraryDraft && rule.enabled !== false && rule.direction === "charge" && rule.mode === "fixed" &&
            <SaveDraftLibraryItem draft={libraryDraft} field={rule.id} />}
          <button type="button" className="text-link" aria-label={(rule.enabled === false ? "Resume " : "Pause ") + rule.name}
            onClick={() => ruleChange({ ...rule, enabled: rule.enabled === false })}>{rule.enabled === false ? "Resume" : "Pause"}</button>
          <button type="button" className="text-link" aria-label={"Duplicate " + rule.name}
            disabled={model.rules.length >= 16 || Boolean(rule.when && !pricingAccess.authorConditions)} onClick={() => {
              const issue = pricingRuleDependency(quote, rule.id);
              if (issue) { setError(issue); return; }
              update({ ...model, rules: [...model.rules, { ...structuredClone(rule), id: crypto.randomUUID(),
                name: rule.name.slice(0, 65) + " copy", enabled: false }] });
            }}>Duplicate</button>
          <button type="button" className="text-link" aria-label={"Remove " + rule.name} onClick={() => {
            const issue = pricingRuleDependency(quote, rule.id);
            if (issue) { setError(issue); return; }
            if (window.confirm(`Remove “${rule.name}” from this draft?`)) {
              update({ ...model, rules: model.rules.filter(({ id }) => id !== rule.id) });
            }
          }}>Remove adjustment</button>
        </div>
      </div>)}
      <div className="inline-actions flex-wrap">{capabilities.filter(([id]) => ["PC07","PC08","PC09","PC10","PC17","unit-charge"].includes(id))
        .map(([id,name]) => <button key={id} type="button" className="text-link" onClick={() => addRule(id, name)}>Add {name.toLowerCase()}</button>)}</div>
    </div>}
    {model.taxes.length > 0 && <div className="space-y-3"><h3>Taxes</h3>
      <p>Percentages use the same taxable amount after discounts and minimums, excluding included tax. Tax is set by your business.</p>
      {model.taxes.map((tax) => <div className="input-grid" key={tax.id}>
        <label className="input-field"><span>Tax name</span><input value={tax.name} maxLength={70} onChange={(event) => taxChange({ ...tax, name: event.target.value })} /></label>
        <label className="input-field"><span>Tax treatment</span><select value={tax.mode}
          onChange={(event) => taxChange({ ...tax, mode: event.target.value as PriceTax["mode"], value: 0 })}>
          <option value="exclusive">Percentage added to price</option><option value="inclusive">Percentage included in price</option><option value="fixed">Fixed amount added to price</option>
        </select></label>
        <AmountInput label={tax.mode === "fixed" ? "Tax amount" : "Tax rate (%)"} value={tax.value} digits={tax.mode === "fixed" ? digits : 2}
          max={tax.mode === "fixed" ? undefined : 10000} change={(value) => taxChange({ ...tax, value })} />
        <div className="inline-actions flex-wrap">
          <button className="text-link" type="button" aria-label={(tax.enabled === false ? "Resume " : "Pause ") + tax.name}
            onClick={() => taxChange({ ...tax, enabled: tax.enabled === false })}>{tax.enabled === false ? "Resume tax" : "Pause tax"}</button>
          <button className="text-link" type="button" disabled={model.taxes.length >= 6}
            onClick={() => update({ ...model, taxes: [...model.taxes, { ...tax, id: crypto.randomUUID(),
              name: tax.name.slice(0, 59) + " copy " + (model.taxes.length + 1), enabled: false }] })}>Duplicate tax</button>
          <button className="text-link" type="button" onClick={() => {
            if (window.confirm(`Remove “${tax.name}” from this draft?`)) update({ ...model, taxes: model.taxes.filter(({ id }) => id !== tax.id) });
          }}>Remove tax</button>
        </div>
      </div>)}
      {model.taxes.length < 6 && <button className="text-link" type="button" onClick={() => activate("PC20","Named tax")}>Add another tax</button>}
      <details><summary>Tax exemptions for fields</summary>{quote.fields.filter(sellingField).map((field) =>
        <label key={field.id} className="check-field"><input type="checkbox" checked={field.taxable === false}
          onChange={(event) => setField({ ...field, taxable: !event.target.checked })} /> Exempt {field.label}</label>)}</details>
    </div>}
    <PricingLibraryEditor quote={quote} library={model.library} change={saveLibrary} libraryDraft={libraryDraft} />
    {model.deposit > 0 && <div className="space-y-2"><AmountInput label="Indicative deposit (%)" value={model.deposit} max={10000}
      change={(deposit) => update({ ...model, deposit })} hint="Based on the tax-inclusive total before tips." />
      <button type="button" className="text-link" disabled={model.depositEnabled === false && model.outcome !== "exact"}
        onClick={() => update({ ...model, depositEnabled: model.depositEnabled === false })}>
        {model.depositEnabled === false ? "Resume deposit" : "Pause deposit"}
      </button>
    </div>}
    {tip && <div className="space-y-2"><h3>Voluntary tips</h3><p>Starts at zero. Tips are excluded from tax and the deposit.</p>
      <div className="input-grid">
        <label className="input-field"><span>Suggested fixed tips ({quote.currency})</span>
          <input defaultValue={tip.fixed.map((v) => v / 10 ** digits).join(", ")} placeholder="Comma separated"
            onBlur={(event) => saveChoices(event.target.value, digits, "fixed")} /></label>
        <label className="input-field"><span>Suggested tips (%)</span>
          <input defaultValue={tip.percentages.map((v) => v / 100).join(", ")} placeholder="Comma separated"
            onBlur={(event) => saveChoices(event.target.value, 2, "percentages")} /></label>
        <AmountInput label="Maximum custom tip" value={tip.customMaximum} digits={digits}
          hint="Set to zero to turn off custom tips." change={(customMaximum) => update({ ...model, tip: { ...tip, customMaximum } })} />
      </div>
      <div className="inline-actions flex-wrap">
        <button type="button" className="text-link" disabled={tip.enabled === false && model.outcome !== "exact"}
          onClick={() => update({ ...model, tip: { ...tip, enabled: tip.enabled === false } })}>{tip.enabled === false ? "Resume tips" : "Pause tips"}</button>
        <button type="button" className="text-link" onClick={() => {
          if (window.confirm("Remove the tip settings from this draft?")) update({ ...model, tip: null });
        }}>Remove tips</button>
      </div>
    </div>}
  </section>;

  function saveChoices(raw: string, places: number, key: "fixed" | "percentages") {
    if (!tip) return;
    const list = raw.trim() ? raw.split(",").map((part) => parseDecimal(part.trim(), places, key === "fixed" ? 100_000_000 : 10000)) : [];
    if (list.some((amount) => amount === null)) { setError("Enter valid positive amounts separated by commas."); return; }
    update({ ...model, tip: { ...tip, [key]: list } });
  }
}
