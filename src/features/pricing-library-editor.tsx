"use client";

import { useState } from "react";
import { currencyDigits, parseDecimal } from "../domain/currency";
import { sellingField } from "../domain/field-library";
import { pricingCapabilities, type LibraryCapability } from "../domain/pricing-capabilities";
import { libraryFieldIds, projectedSellingRate, type LibraryRule, type PricingLibrary } from "../domain/pricing-library";
import { copyPricingOption, pricingLibraryProblem, removePricingOption } from "../domain/pricing-lifecycle";
import type { Field, Quote } from "../domain/quote";
import { SaveDraftLibraryItem, type BuilderLibraryDraft } from "./service-library-apply";
import { AmountInput } from "./pricing-amount";
import { useWorkspaceContext } from "./workspace";

const ruleDescriptor = (id: LibraryCapability) => pricingCapabilities.find((entry) => entry.id === id)!;

export function newLibraryRule(capability: LibraryCapability, fields: Field[]): LibraryRule {
  const base = { id: crypto.randomUUID(), revision: 1 as const, enabled: true, name: ruleDescriptor(capability).label, taxable: true };
  const eligible = fields.filter((field) => sellingField(field) && !field.settings?.pricingInputFor);
  const quantity = eligible.find(({ kind }) => kind === "quantity")?.id ?? "";
  const choice = eligible.find(({ kind }) => kind === "select");
  switch (capability) {
    case "PC21": return { ...base, capability, field: quantity, bands: [{ from: 0, rate: 0 },{ from: 10000, rate: 0 }] };
    case "PC22": return { ...base, capability, cap: 0 };
    case "PC23": return { ...base, capability, field: choice?.id ?? "", choices: choice?.options.map(({ id }) => ({ option: id, mode: "discount", value: 0 })) ?? [] };
    case "PC24": return { ...base, capability, field: "", components: [], price: 0 };
    case "PC25":
    case "PC26": return { ...base, capability, sellingRate: 0 };
    case "PC27": return { ...base, capability, row: "", column: "", cells: [] };
    case "PC28": return { ...base, capability, min: 1, max: 3, inputUnit: "ft", rateUnit: "ft", rate: 0 };
    case "PC29": return { ...base, capability, lines: [{ id: crypto.randomUUID(), name: "Labour", field: quantity, rate: 0 }] };
    case "PC30": return { ...base, capability, minimum: 1, categories: [{ id: crypto.randomUUID(), name: "Guests", field: quantity, rate: 0 }] };
    case "PC31": return { ...base, capability, length: quantity, width: "", inputUnit: "ft", rateUnit: "ft", rate: 0 };
    case "PC32": return { ...base, capability, field: "", price: 0 };
  }
}

function FieldChoice({ label, fields, value, change, empty = "Choose a form field" }: {
  label: string; fields: Field[]; value: string; change: (id: string) => void; empty?: string;
}) {
  return <label className="input-field"><span>{label}</span><select value={value} onChange={(event) => change(event.target.value)}>
    <option value="">{empty}</option>
    {fields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
  </select></label>;
}

function SellingRate({ rule, digits, change }: {
  rule: Extract<LibraryRule,{capability:"PC25"|"PC26"}>; digits: number; change: (rule: LibraryRule) => void;
}) {
  const { profile } = useWorkspaceContext();
  const [cost, setCost] = useState("");
  const [rate, setRate] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function useSellingRate() {
    const minor = parseDecimal(cost.trim(), digits, 100000000);
    const basis = parseDecimal(rate.trim(), 2, rule.capability === "PC25" ? 50000 : 9999);
    if (minor === null || basis === null) { setError("Enter a valid cost and percentage."); return; }
    setError("");
    setBusy(true);
    try {
      let sellingRate = projectedSellingRate(rule.capability, minor, basis);
      if (profile) {
        const response = await fetch(`/api/workspaces/${profile.id}/pricing-projection`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ capability: rule.capability, cost: minor, rate: basis }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "The selling price couldn’t be calculated.");
        sellingRate = data.sellingRate;
      }
      if (sellingRate === null) throw new Error("The selling price exceeds supported limits.");
      change({ ...rule, sellingRate });
      setCost("");
      setRate("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The selling price couldn’t be calculated.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-2">
    <p>Cost and percentage are used once. The form stores the selling price.</p>
    <div className="input-grid">
      <label className="input-field"><span>Private cost</span><input value={cost} autoComplete="off" inputMode="decimal" maxLength={13}
        onChange={(event) => setCost(event.target.value)} /></label>
      <label className="input-field"><span>{rule.capability === "PC25" ? "Markup (%)" : "Gross margin (%)"}</span>
        <input value={rate} autoComplete="off" inputMode="decimal" maxLength={8} onChange={(event) => setRate(event.target.value)} /></label>
    </div>
    <button type="button" className="button button-outline" disabled={busy} onClick={() => void useSellingRate()}>Use calculated selling price</button>
    <p role="status">Saved selling price · {(rule.sellingRate / (10 ** digits)).toFixed(digits)}</p>
    {error && <p role="alert" className="notice error-notice">{error}</p>}
  </div>;
}

function ConfiguredRule({ rule, quote, change }: { rule: LibraryRule; quote: Quote; change: (rule: LibraryRule) => void }) {
  const digits = currencyDigits[quote.currency];
  const eligible = quote.fields.filter((field) => sellingField(field) && (!field.settings?.pricingInputFor || field.settings.pricingInputFor === rule.id));
  const numbers = eligible.filter(({ kind }) => kind === "quantity");
  const extras = eligible.filter(({ kind }) => kind === "checkbox");
  const choices = eligible.filter(({ kind }) => kind === "select");
  switch (rule.capability) {
    case "PC21": return <>
      <FieldChoice label="Quantity for bands" fields={numbers} value={rule.field} change={(field) => change({ ...rule, field })} />
      {rule.bands.map((band,index) => <div className="input-grid" key={index}>
        {index ? <AmountInput label={`Band ${index + 1} starts at`} value={band.from} digits={3} max={999000}
          change={(from) => change({ ...rule, bands: rule.bands.map((row,i) => i === index ? { ...row, from } : row) })} /> : <p>First band starts at zero.</p>}
        <AmountInput label={`Band ${index + 1} selling rate`} value={band.rate} digits={digits}
          change={(rate) => change({ ...rule, bands: rule.bands.map((row,i) => i === index ? { ...row, rate } : row) })} />
        {index > 0 && <button type="button" className="text-link" onClick={() => change({ ...rule, bands: rule.bands.filter((_,i) => i !== index) })}>Remove band</button>}
      </div>)}
      <button type="button" className="text-link" disabled={rule.bands.length === 8 || (rule.bands.at(-1)?.from ?? 0) >= 998000}
        onClick={() => change({ ...rule, bands: [...rule.bands, { from: (rule.bands.at(-1)?.from ?? 0) + 1000, rate: 0 }] })}>Add graduated band</button>
    </>;
    case "PC22": return <AmountInput label="Pre-tax maximum" value={rule.cap} digits={digits} change={(cap) => change({ ...rule, cap })} />;
    case "PC23": return <>
      <FieldChoice label="Frequency choice field" fields={choices} value={rule.field} change={(field) => change({
        ...rule, field, choices: choices.find(({ id }) => id === field)?.options.map(({ id }) => ({ option: id, mode: "discount", value: 0 })) ?? [],
      })} />
      {rule.choices.map((choice) => {
        const label = choices.find(({ id }) => id === rule.field)?.options.find(({ id }) => id === choice.option)?.label ?? "Frequency";
        const replace = (next: typeof choice) => change({ ...rule, choices: rule.choices.map((row) => row.option === choice.option ? next : row) });
        return <div className="input-grid" key={choice.option}>
          <label className="input-field"><span>{label} basis</span>
            <select value={choice.mode} onChange={(event) => replace({ ...choice, mode: event.target.value as typeof choice.mode, value: 0 })}>
              <option value="discount">Discount per visit (%)</option><option value="fixed">Set per-visit base</option>
            </select></label>
          <AmountInput label={label + " value"} value={choice.value} digits={choice.mode === "discount" ? 2 : digits}
            max={choice.mode === "discount" ? 10000 : undefined} change={(value) => replace({ ...choice, value })} />
        </div>;
      })}
    </>;
    case "PC24": return <>
      <FieldChoice label="Bundle checkbox" fields={extras} value={rule.field}
        change={(field) => change({ ...rule, field, components: rule.components.filter((id) => id !== field) })} />
      <AmountInput label="Bundle selling price" value={rule.price} digits={digits} change={(price) => change({ ...rule, price })} />
      <p>Included extras are charged individually only when the bundle is not selected.</p>
      {extras.filter(({ id }) => id !== rule.field).map(({ id,label }) =>
        <label className="check-field" key={id}><input type="checkbox" checked={rule.components.includes(id)}
          onChange={(event) => change({ ...rule, components: event.target.checked ? [...rule.components,id] : rule.components.filter((item) => item !== id) })} /> Include {label}</label>)}
    </>;
    case "PC25":
    case "PC26": return <SellingRate rule={rule} digits={digits} change={change} />;
    case "PC27": {
      const eligible = choices.filter((field) => field.options.length <= 8);
      const rows = eligible.find(({ id }) => id === rule.row)?.options ?? [];
      const columns = eligible.find(({ id }) => id === rule.column)?.options ?? [];
      return <>
        <FieldChoice label="Matrix row field" fields={eligible.filter(({ id }) => id !== rule.column)} value={rule.row}
          change={(row) => change({ ...rule, row, cells: [] })} />
        <FieldChoice label="Matrix column field" fields={eligible.filter(({ id }) => id !== rule.row)} value={rule.column}
          change={(column) => change({ ...rule, column, cells: [] })} />
        <p>Use up to eight options per field. Leave unavailable pairs without a selling price.</p>
        {rows.flatMap((row) => columns.map((column) => {
          const cell = rule.cells.find((item) => item.row === row.id && item.column === column.id);
          const remaining = rule.cells.filter((item) => item !== cell);
          const activate = (price: number) => change({ ...rule, cells: [...remaining, { row: row.id, column: column.id, price }] });
          return <div className="input-grid" key={row.id + ":" + column.id}>
            {cell ? <>
              <AmountInput label={row.label + " × " + column.label} value={cell.price} digits={digits} change={activate} />
              <button type="button" className="text-link" onClick={() => change({ ...rule, cells: remaining })}>Mark unavailable</button>
            </> : <button type="button" className="text-link" onClick={() => activate(0)}>Set price for {row.label} × {column.label}</button>}
          </div>;
        }))}
      </>;
    }
    case "PC28":
    case "PC31": return <>
      {rule.capability === "PC31" ? <>
        <FieldChoice label="Length field" fields={numbers} value={rule.length} change={(length) => change({ ...rule,length })} />
        <FieldChoice label="Width field" fields={numbers.filter(({ id }) => id !== rule.length)} empty="Price by length only"
          value={rule.width} change={(width) => change({ ...rule,width })} />
      </> : <div className="input-grid">
        <AmountInput label="Minimum items" value={rule.min} digits={0} max={rule.max} change={(min) => change({ ...rule,min })} />
        <AmountInput label="Maximum items" value={rule.max} digits={0} max={8} change={(max) => change({ ...rule,max })} />
      </div>}
      <div className="input-grid">
        {(["inputUnit","rateUnit"] as const).map((key) => <label className="input-field" key={key}>
          <span>{key === "inputUnit" ? "Customer measurement unit" : "Selling rate unit"}</span>
          <select value={rule[key]} onChange={(event) => change({ ...rule, [key]: event.target.value })}>
            <option value="ft">Feet</option><option value="m">Metres</option>
          </select>
        </label>)}
        <AmountInput label={rule.capability === "PC28" || rule.width ? "Price per square unit" : "Price per linear unit"}
          value={rule.rate} digits={digits} change={(rate) => change({ ...rule, rate })} />
      </div>
    </>;
    case "PC29":
    case "PC30": {
      const lines = rule.capability === "PC29" ? rule.lines : rule.categories;
      const replace = (next: typeof lines) => change(rule.capability === "PC29" ? { ...rule, lines: next } : { ...rule, categories: next });
      return <>
        {rule.capability === "PC30" && <AmountInput label="Minimum total guests" value={rule.minimum} digits={0} max={999}
          change={(minimum) => change({ ...rule, minimum })} />}
        {lines.map((line) => {
          const changed = (next: typeof line) => replace(lines.map((row) => row.id === line.id ? next : row));
          return <div className="input-grid" key={line.id}>
            <label className="input-field"><span>Charge or category name</span><input value={line.name} maxLength={70}
              onChange={(event) => { if (event.target.value.trim()) changed({ ...line, name: event.target.value }); }} /></label>
            <FieldChoice label="Quantity source" fields={numbers} value={line.field} empty={rule.capability === "PC29" ? "Fixed sold amount" : undefined}
              change={(field) => changed({ ...line,field })} />
            <AmountInput label="Selling rate" value={line.rate} digits={digits} change={(rate) => changed({ ...line, rate })} />
            <button type="button" className="text-link" onClick={() => replace(lines.filter((row) => row.id !== line.id))}>Remove priced category</button>
          </div>;
        })}
        <button type="button" className="text-link" disabled={lines.length >= 8} onClick={() => replace([...lines, { id: crypto.randomUUID(),
          name: rule.capability === "PC29" ? "Other charge" : "Additional guests", field: "", rate: 0 }])}>Add priced category</button>
      </>;
    }
    case "PC32": return <>
      <FieldChoice label="Fee applies when" fields={[...extras,...numbers]} value={rule.field} empty="Once on every estimate"
        change={(field) => change({ ...rule,field })} />
      <AmountInput label="One-time selling fee" value={rule.price} digits={digits} change={(price) => change({ ...rule,price })} />
    </>;
  }
}

export function PricingLibraryEditor({ quote, library, change, libraryDraft }: {
  quote: Quote; library?: PricingLibrary; libraryDraft?: BuilderLibraryDraft; change: (library: PricingLibrary, fields?: Field[]) => void;
}) {
  const { pricingAccess } = useWorkspaceContext();
  const current = library ?? { version: 1 as const, rules: [] };
  const [feedback, setFeedback] = useState("");
  const problem = pricingLibraryProblem(quote, current);
  return <section className="space-y-3" aria-label="Additional pricing options">
    <h3>Additional pricing options</h3>
    {problem && <p role="status" className="notice">{problem} You can keep working on this draft.</p>}
    {feedback && <p role="status" className="notice">{feedback}</p>}
    {current.rules.map((rule) => {
      const descriptor = ruleDescriptor(rule.capability);
      const update = (next: LibraryRule) => {
        const rules = { ...current, rules: current.rules.map((item) => item.id === rule.id ? next : item) };
        const fields = quote.fields.map((field) => {
          if (field.settings?.pricingInputFor !== rule.id || libraryFieldIds(next).includes(field.id)) return field;
          const { pricingInputFor: _owner, ...settings } = field.settings;
          return { ...field, settings: { ...settings, disabled: true } };
        });
        if (!rule.enabled && next.enabled) {
          const blocked = pricingLibraryProblem({ ...quote, fields }, rules);
          if (blocked) { setFeedback(blocked); return; }
        }
        setFeedback("");
        change(rules, fields);
      };
      const eligible = pricingAccess.allowed.includes(rule.capability) && (rule.capability !== "PC28" || pricingAccess.premium);
      return <details className="panel space-y-3 p-3" key={rule.id}>
        <summary>{rule.name} · {rule.enabled ? eligible ? "Active" : "Preview only" : "Paused"}</summary>
        <p>{descriptor.help}</p>
        <fieldset className="space-y-3">
          <label className="input-field"><span>Rule name</span><input value={rule.name} maxLength={70}
            onChange={(event) => { if (event.target.value.trim()) update({ ...rule,name: event.target.value }); }} /></label>
          {!(["PC22","PC23"] as LibraryCapability[]).includes(rule.capability) && <label className="check-field"><input type="checkbox" checked={rule.taxable}
            onChange={(event) => update({ ...rule,taxable: event.target.checked })} /> Include charge in taxable subtotal</label>}
          <ConfiguredRule rule={rule} quote={quote} change={update} />
          {libraryDraft && rule.enabled && rule.capability === "PC24" && rule.field && rule.components.length > 0 &&
            <SaveDraftLibraryItem draft={libraryDraft} field={rule.id} option="bundle" />}
        </fieldset>
        <div className="inline-actions flex-wrap">
          <button type="button" className="button button-outline" aria-label={(rule.enabled ? "Pause " : "Resume ") + rule.name}
            onClick={() => update({ ...rule, enabled: !rule.enabled })}>{rule.enabled ? "Pause" : eligible ? "Resume" : "Try in preview"}</button>
          <button type="button" className="text-link" aria-label={"Duplicate " + rule.name} disabled={current.rules.length >= 12}
            onClick={() => {
              const copied = copyPricingOption(quote, rule, () => crypto.randomUUID(), pricingAccess.authorConditions);
              if (typeof copied === "string") { setFeedback(copied); return; }
              change({ ...current, rules: [...current.rules, copied.rule] }, copied.fields);
              setFeedback("Copy saved and paused. Review its questions and amounts before enabling it.");
            }}>Duplicate</button>
          <button type="button" className="text-link" aria-label={"Remove " + rule.name} onClick={() => {
            const fields = removePricingOption(quote, rule);
            if (typeof fields === "string") { setFeedback(fields); return; }
            if (window.confirm(`Remove “${rule.name}” from this draft?`)) {
              setFeedback("");
              change({ ...current, rules: current.rules.filter(({ id }) => id !== rule.id) }, fields);
            }
          }}>Remove option</button>
        </div>
      </details>;
    })}
    <details className="space-y-2"><summary>Named advanced composition · {pricingAccess.compositions ? "Available" : "Premium preview"}</summary>
      <p>Save a named set of these rules with this form. Publishing it requires an approved premium entitlement.</p>
      <label className="input-field"><span>Composition name</span><input value={current.composition?.name ?? ""} maxLength={70}
        onChange={(event) => {
          const { composition: _old,...rest } = current;
          const name = event.target.value;
          change(name.trim() ? { ...rest, composition: { name } } : rest);
        }} /></label>
    </details>
  </section>;
}
