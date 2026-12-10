"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { activeField, activeOptions, choiceField, fieldPreset } from "../domain/field-library";
import { currencyDigits, parseDecimal } from "../domain/currency";
import {
  conditionalActionLabels, conditionalRuleLimit, conditionalTermLimit, conditionFieldOperators, conditionOperators,
  conditionPredicates, conditionsConfiguration, industryConditionSources, operatorNeedsEnd, operatorNeedsValue,
  type ConditionalRule, type ConditionOperator, type Effect, type Match, type Predicate,
} from "../domain/condition-rules";
import { compatibleConditionField, conditionFieldIds, copyConditionRule } from "../domain/condition-presets";
import { conditionProblem } from "../domain/quote-conditions";
import { draftConfiguration, type DraftConfiguration } from "../domain/quote-draft";
import { standardPricing } from "../domain/pricing-model";
import type { Field, Quote } from "../domain/quote";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { AmountInput } from "./pricing-amount";

type PricingTarget = { id: string; name: string };

const priceTargets = (quote: Pick<Quote, "pricingModel">): PricingTarget[] => [
  ...(quote.pricingModel?.rules ?? []),
  ...(quote.pricingModel?.library?.rules.filter(({ enabled }) => enabled) ?? []),
];
const templateDetails = {
  cleaning: { followUps: "Ask for oven details when oven cleaning is selected", review: "Review jobs with more bedrooms than" },
  detailing: { followUps: "Suggest finishes that match the vehicle size", review: "Review jobs with more vehicles than" },
  washing: { followUps: "Ask about pavers when customers select that surface", review: "Review areas larger than" },
} as const;

export function TemplateConditionSettings({ quote, change }: { quote: Quote; change: (patch: Partial<Quote>) => void }) {
  const settings = quote.conditions?.template;
  if (!settings) return null;
  const details = templateDetails[settings.id];
  const source = quote.fields.find(({ id }) => id === industryConditionSources[settings.id]);
  const commit = (patch: Partial<typeof settings>) => change({ conditions: {
    ...quote.conditions!, template: { ...settings, ...patch },
  } });
  return <details className="panel space-y-3 p-3">
    <summary>Template options</summary>
    <label className="check-field"><input type="checkbox" checked={settings.followUps}
      onChange={(event) => commit({ followUps: event.target.checked })} /> {details.followUps}</label>
    {source && <label className="input-field"><span>{details.review}{source.measure ? ` (${source.measure.unit})` : ""}</span>
      <input key={settings.reviewAbove ?? ""} type="number" min="0.001" max="999" step="any"
        defaultValue={settings.reviewAbove ? settings.reviewAbove / 1000 : ""} onBlur={(event) => {
          if (!event.currentTarget.validity.valid) return;
          const threshold = event.currentTarget.value ? parseDecimal(event.currentTarget.value, 3, 999000) : undefined;
          if (threshold === null || threshold === 0) return;
          if (threshold !== settings.reviewAbove) commit({ reviewAbove: threshold });
        }} />
      <small>Leave blank to use the standard estimate for any size.</small>
    </label>}
  </details>;
}

function suggestedPredicate(field?: Field): Predicate {
  return { field: field?.id ?? "", operator: field?.kind === "checkbox" ? "selected" : "notEmpty" };
}

function Operand({ field, title, value, change }: {
  field: Field; title: string; value?: string | boolean; change: (value: string | boolean) => void;
}) {
  const preset = fieldPreset(field);
  if (choiceField(field.kind) || field.kind === "checkbox") return <label className="input-field"><span>{title}</span>
    <select value={value === undefined ? "" : String(value)} onChange={(event) => change(
      field.kind === "checkbox" && event.target.value !== "" ? event.target.value === "true" : event.target.value,
    )}>
      <option value="">Choose a value</option>
      {field.kind === "checkbox" ? <><option value="true">Yes</option><option value="false">No</option></> :
        activeOptions(field).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
  </label>;
  const type = field.kind === "date" ? "date" : preset === "dateTime" ? "datetime-local" : preset === "time" ? "time" :
    field.kind === "quantity" ? "number" : "text";
  return <label className="input-field"><span>{title}</span>
    <input type={type} step={type === "number" ? "any" : undefined} maxLength={160} value={value === undefined ? "" : String(value)}
      onChange={(event) => change(event.target.value)} />
  </label>;
}

function PredicateEditor({ value, sources, change }: {
  value: Predicate; sources: Field[]; change: (value: Predicate) => void;
}) {
  const field = sources.find(({ id }) => id === value.field);
  return <div className="input-grid">
    <label className="input-field"><span>Customer field</span>
      <select value={value.field} onChange={(event) => change(suggestedPredicate(sources.find(({ id }) => id === event.target.value)))}>
        <option value="">Choose a field</option>
        {sources.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    {field && <>
      <label className="input-field"><span>Comparison</span>
        <select value={value.operator} onChange={(event) => {
          const operator = event.target.value as ConditionOperator;
          change({ field: field.id, operator, ...(operatorNeedsValue(operator) && { value: "" }), ...(operatorNeedsEnd(operator) && { end: "" }) });
        }}>
          {conditionFieldOperators(field).map((operator) => <option key={operator} value={operator}>{conditionOperators[operator]}</option>)}
        </select>
      </label>
      {operatorNeedsValue(value.operator) && <Operand field={field} title={operatorNeedsEnd(value.operator) ? "From" : "Compare with"}
        value={value.value} change={(operand) => change({ ...value, value: operand })} />}
      {operatorNeedsEnd(value.operator) && <Operand field={field} title="Through" value={value.end}
        change={(operand) => change({ ...value, end: String(operand) })} />}
    </>}
  </div>;
}

type Group = Extract<Match, { terms: Match[] }>;
function GroupEditor({ value, sources, depth = 0, available, change }: {
  value: Group; sources: Field[]; depth?: number; available: number; change: (value: Group) => void;
}) {
  return <fieldset className="condition-group">
    <legend>{depth ? "Subgroup" : "When"}</legend>
    <label className="input-field"><span>Match</span>
      <select value={value.match} onChange={(event) => change({ ...value, match: event.target.value as Group["match"] })}>
        <option value="all">All conditions (AND)</option><option value="any">Any condition (OR)</option>
      </select>
    </label>
    {value.terms.map((term, index) => <div className="condition-term" key={index}>
      {"terms" in term ? <GroupEditor value={term} sources={sources} depth={depth + 1} available={available}
        change={(next) => change({ ...value, terms: value.terms.map((row, i) => i === index ? next : row) })} /> :
        <PredicateEditor value={term} sources={sources} change={(next) => change({
          ...value, terms: value.terms.map((row, i) => i === index ? next : row),
        })} />}
      {value.terms.length > 1 && <button type="button" className="text-link" onClick={() => change({
        ...value, terms: value.terms.filter((_, i) => i !== index),
      })}><Trash2 size={14} /> Remove {("terms" in term) ? "subgroup" : "condition"}</button>}
    </div>)}
    <div className="inline-actions flex-wrap">
      <button type="button" className="button button-outline" disabled={!available} onClick={() => change({
        ...value, terms: [...value.terms, suggestedPredicate(sources[0])],
      })}><Plus size={15} /> Add condition</button>
      {depth === 0 && <button type="button" className="button button-outline" disabled={!available} onClick={() => change({
        ...value, terms: [...value.terms, { match: "any", terms: [suggestedPredicate(sources[0])] }],
      })}>Add subgroup</button>}
    </div>
  </fieldset>;
}

function EffectEditor({ value, quote, change }: { value: Effect; quote: Quote; change: (value: Effect) => void }) {
  const eligible = quote.fields.filter(activeField).filter((field) => value.action === "filter" ? choiceField(field.kind) :
    value.action === "require" || value.action === "optional" ? field.kind !== "content" : true);
  const pricing = value.action === "enable" || value.action === "disable";
  const target = "target" in value ? eligible.find(({ id }) => id === value.target) : undefined;
  return <fieldset className="condition-group">
    <legend>Then</legend>
    <label className="input-field"><span>Action</span>
      <select value={value.action} onChange={(event) => {
        const action = event.target.value as Effect["action"];
        if (action === "message") change({ action, text: "" });
        else if (action === "outcome") change({ action, outcome: "manual" });
        else if (action === "filter") change({ action, target: "", options: [] });
        else change({ action, target: "" });
      }}>
        {Object.entries(conditionalActionLabels).map(([action, label]) => <option key={action} value={action}>{label}</option>)}
      </select>
    </label>
    {"target" in value && <label className="input-field"><span>{pricing ? "Pricing rule" : "Affected field or section"}</span>
      <select value={value.target} onChange={(event) => change({ ...value, target: event.target.value, ...(value.action === "filter" && { options: [] }) })}>
        <option value="">Choose a target</option>
        {(pricing ? priceTargets(quote) : eligible.map(({ id,label }) => ({ id, name: label }))).map(({ id,name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>}
    {value.action === "filter" && target && <fieldset><legend>Keep these options</legend>
      {activeOptions(target).map(({ id, label }) => <label className="check-field" key={id}>
        <input type="checkbox" checked={value.options.includes(id)} onChange={(event) => change({ ...value,
          options: event.target.checked ? [...value.options, id] : value.options.filter((option) => option !== id),
        })} /> {label}
      </label>)}
    </fieldset>}
    {value.action === "message" && <label className="input-field"><span>Customer message</span>
      <textarea maxLength={250} rows={3} value={value.text} onChange={(event) => change({ ...value, text: event.target.value })} />
    </label>}
    {value.action === "outcome" && <>
      <label className="input-field"><span>Quotation outcome</span>
        <select value={value.outcome} onChange={(event) => {
          const outcome = event.target.value as typeof value.outcome;
          change({ action: "outcome", outcome, ...(outcome === "range" && { allowance: value.allowance ?? 0 }) });
        }}>
          <option value="exact">Exact estimate</option><option value="range">Estimated range</option><option value="manual">Manual review</option>
        </select>
      </label>
      {value.outcome === "range" && <AmountInput label="Add to the upper estimate" digits={currencyDigits[quote.currency]}
        value={value.allowance ?? 0} change={(allowance) => change({ ...value, allowance })} />}
    </>}
  </fieldset>;
}

function ConditionReuse({ quote, forms, workspaceId, apply }: {
  quote: Quote; forms: QuoteFormSummary[]; workspaceId: string; apply: (rule: ConditionalRule) => void;
}) {
  const [source, setSource] = useState<DraftConfiguration>();
  const [selection, setSelection] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [pricing, setPricing] = useState("");
  const [error, setError] = useState("");
  const rule = source?.conditions?.rules.find(({ id }) => id === selection);
  return <details className="panel space-y-3 p-3">
    <summary>Reuse a saved condition</summary>
    <label className="input-field"><span>Source form</span><select onChange={async (event) => {
      const form = event.target.value;
      setSource(undefined); setSelection(""); setError("");
      if (!form) return;
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/draft?form=${encodeURIComponent(form)}`, { cache: "no-store" });
        const data = response.ok ? await response.json() : null;
        if (!draftConfiguration(data?.configuration)) throw new Error();
        setSource(data.configuration);
      } catch { setError("The source draft couldn’t be loaded."); }
    }}>
      <option value="">Choose a form</option>
      {forms.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
    </select></label>
    {source && <label className="input-field"><span>Saved condition</span><select value={selection} onChange={(event) => {
      setSelection(event.target.value); setMapping({}); setPricing("");
    }}>
      <option value="">{source.conditions?.rules.length ? "Choose a condition" : "No saved custom conditions"}</option>
      {source.conditions?.rules.map(({ id,name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>}
    {source && rule && <>
      {conditionFieldIds(rule).map((id) => {
        const previous = source.fields.find((field) => field.id === id);
        return previous && <label className="input-field" key={id}><span>Use this field for {previous.label}</span>
          <select value={mapping[id] ?? ""} onChange={(event) => setMapping({ ...mapping, [id]: event.target.value })}>
            <option value="">Choose a field in this form</option>
            {quote.fields.filter((field) => activeField(field) && compatibleConditionField(previous, field)).map(({ id,label }) =>
              <option key={id} value={id}>{label}</option>)}
          </select>
        </label>;
      })}
      {(rule.then.action === "enable" || rule.then.action === "disable") && <label className="input-field"><span>Use this pricing rule</span>
        <select value={pricing} onChange={(event) => setPricing(event.target.value)}>
          <option value="">Choose a rule in this form</option>
          {priceTargets(quote).map(({ id,name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      <button type="button" className="button button-outline" onClick={() => {
        const copy = copyConditionRule(rule, source.fields, quote.fields, mapping, crypto.randomUUID(), pricing);
        if (!copy) { setError("Choose matching fields, options and pricing rules in this form before copying."); return; }
        setError(""); apply(copy);
      }}>Review condition copy</button>
    </>}
    {error && <p role="alert" className="notice error-notice">{error}</p>}
  </details>;
}

export function QuoteConditionsEditor({ quote, forms, formId, workspaceId, change }: {
  quote: Quote; forms: QuoteFormSummary[]; formId?: string; workspaceId: string; change: (patch: Partial<Quote>) => void;
}) {
  const current = quote.conditions ?? { version: 1 as const, rules: [] };
  const sources = quote.fields.filter((field) => activeField(field) && conditionFieldOperators(field).length > 0);
  const [editing, setEditing] = useState<ConditionalRule>();
  const [error, setError] = useState("");
  const expression: Group | undefined = editing
    ? "terms" in editing.when ? editing.when : { match: "all", terms: [editing.when] } : undefined;

  function save() {
    if (!editing) return;
    const rules = current.rules.some(({ id }) => id === editing.id)
      ? current.rules.map((rule) => rule.id === editing.id ? editing : rule)
      : [...current.rules, editing];
    const conditions = { ...current, rules };
    const model = !quote.pricingModel && rules.some(({ then }) => then.action === "outcome" && then.outcome === "range")
      ? standardPricing() : quote.pricingModel;
    if (!conditionsConfiguration(conditions)) { setError("Complete the rule name, comparisons and action before saving."); return; }
    const issue = conditionProblem({ ...quote, pricingModel: model, conditions });
    if (issue) { setError(issue); return; }
    change({ conditions, pricingModel: model });
    setEditing(undefined);
    setError("");
  }
  return <div className="space-y-4">
    <p>Use customer answers to reveal fields, adjust prices or choose the quotation outcome.</p>
    {current.rules.map((rule) => <div key={rule.id} className="inline-actions flex-wrap">
      <button className="button button-outline" type="button" onClick={() => { setEditing(rule); setError(""); }}>{rule.name}</button>
      <button className="text-link" type="button" aria-label={`Remove ${rule.name}`} onClick={() => {
        if (!window.confirm("Remove this condition from your draft? Published versions keep their saved rules.")) return;
        change({ conditions: { ...current, rules: current.rules.filter(({ id }) => rule.id !== id) } });
        if (editing?.id === rule.id) { setEditing(undefined); setError(""); }
      }}>Remove</button>
    </div>)}
    {!editing && <>
      <button className="button button-primary" type="button" disabled={!sources.length || current.rules.length >= conditionalRuleLimit} onClick={() => {
        setEditing({ id: crypto.randomUUID(), name: "", when: { match: "all", terms: [suggestedPredicate(sources[0])] }, then: { action: "show", target: "" } });
        setError("");
      }}><Plus size={15} /> New condition</button>
      {current.rules.length < conditionalRuleLimit && forms.some(({ id }) => id !== formId) &&
        <ConditionReuse quote={quote} workspaceId={workspaceId} forms={forms.filter(({ id }) => id !== formId)} apply={setEditing} />}
    </>}
    {editing && expression && <div className="space-y-4">
      <label className="input-field"><span>Rule name</span><input value={editing.name} maxLength={70}
        onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
      <GroupEditor value={expression} sources={sources} available={Math.max(0, conditionalTermLimit - conditionPredicates(expression).length)}
        change={(when) => setEditing({ ...editing, when })} />
      <EffectEditor value={editing.then} quote={quote} change={(then) => setEditing({ ...editing, then })} />
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      <div className="inline-actions flex-wrap">
        <button className="button button-primary" type="button" onClick={save}>Save condition</button>
        <button className="button button-quiet" type="button" onClick={() => { setEditing(undefined); setError(""); }}>Cancel</button>
      </div>
    </div>}
  </div>;
}
