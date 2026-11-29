"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { activeField, activeOptions, choiceField, fieldConfigurationProblem, fieldLimit, fieldPresets, fieldPreset,
  newQuoteField, optionLimit, presentations, type FieldPreset, type FieldSettings, type Presentation } from "../domain/field-library";
import { copyField, dropFieldOrSection, fieldSections } from "../domain/field-sections";
import { conditionAccessMessage } from "../domain/condition-access";
import { changeFieldUnit, suggestedFieldUnits } from "../domain/field-units";
import { managedFieldDependency, pricingDependencyProblem, serviceFieldsWithout } from "../domain/pricing-lifecycle";
import { regionalSettings, workspaceCountry } from "../domain/markets";
import { libraryFieldIds } from "../domain/pricing-library";
import { pricingModel, standardPricing, type PricingUnit } from "../domain/pricing-model";
import { fromTemplate } from "../domain/templates";
import { legacyCurrencyPrices, type Field, type Option, type Quote } from "../domain/quote";
import { QuoteFieldInput } from "./quote-field-input";
import { ConditionPicker } from "./pricing-options";
import { newLibraryRule } from "./pricing-library-editor";
import { useWorkspaceContext } from "./workspace";

function order<T>(items: T[], index: number, shift: number) {
  const moved = [...items];
  [moved[index], moved[index + shift]] = [moved[index + shift], moved[index]];
  return moved;
}

function NumberSetting({ label, value, minimum, maximum, fraction = 1, update }: {
  label: string; value?: number; minimum: number; maximum: number; fraction?: number;
  update: (value?: number) => void;
}) {
  return <label className="input-field"><span>{label}</span><input
    key={value ?? ""} type="number" min={minimum / fraction} max={maximum / fraction} step={1 / fraction}
    defaultValue={value === undefined ? "" : value / fraction} onBlur={(event) => {
      if (event.target.validity.badInput || !event.target.validity.valid) return;
      update(event.target.value === "" ? undefined : Math.round(event.target.valueAsNumber * fraction));
    }} /></label>;
}

function OptionSettings({ field, update }: { field: Field; update: (options: Option[]) => void }) {
  const set = (id: string, patch: Partial<Option>) => update(field.options.map((option) => option.id === id ? { ...option, ...patch } : option));
  return <div className="space-y-2">
    <h4>Options</h4>
    {field.options.map((option, index) => <details className="field-option-panel panel p-3" key={option.id}>
      <summary>{option.label || "Unnamed option"}{option.disabled ? " · Disabled" : ""}</summary>
      <div className="input-grid">
        <label className="input-field"><span>Option name</span><input maxLength={60} value={option.label} onChange={(event) => set(option.id, { label: event.target.value })} /></label>
        <label className="input-field"><span>Card image</span><select value={option.image ?? ""} onChange={(event) => set(option.id, { image: (event.target.value || undefined) as Option["image"] })}>
          <option value="">No image</option><option value="cover">Business cover image</option><option value="logo">Business logo</option>
        </select></label>
      </div>
      <label className="input-field"><span>Option description</span><textarea rows={2} maxLength={200} value={option.description ?? ""}
        onChange={(event) => set(option.id, { description: event.target.value })} /></label>
      <div className="inline-actions flex-wrap">
        <label className="check-field"><input type="checkbox" checked={!option.disabled}
          onChange={(event) => set(option.id, { disabled: !event.target.checked })} /> Enabled option</label>
        <button className="icon-button" type="button" aria-label={`Move option ${option.label} up`} disabled={!index}
          onClick={() => update(order(field.options, index, -1))}><ArrowUp size={15} /></button>
        <button className="icon-button" type="button" aria-label={`Move option ${option.label} down`} disabled={index === field.options.length - 1}
          onClick={() => update(order(field.options, index, 1))}><ArrowDown size={15} /></button>
        <button className="icon-button" type="button" aria-label={`Delete option ${option.label}`}
          onClick={() => update(field.options.filter((item) => item.id !== option.id))}><Trash2 size={15} /></button>
      </div>
    </details>)}
    <button className="button button-outline" type="button" disabled={field.options.length >= optionLimit}
      onClick={() => update([...field.options, { id: crypto.randomUUID(), label: "New option", cents: 0 }])}><Plus size={15} /> Add an option</button>
  </div>;
}

function Settings({ field, quote, country, canAuthorConditions, update, report }: {
  field: Field; quote: Quote; country: string; canAuthorConditions: boolean; update: (field: Field) => void; report: (problem: string) => void;
}) {
  const preset = fieldPreset(field);
  const settings = field.settings ?? { preset, defaultValue: field.kind === "quantity" ? "1"
    : field.kind === "select" ? activeOptions(field)[0]?.id : undefined };
  const set = (patch: Partial<FieldSettings>) => update({ ...field, settings: { ...settings, ...patch } });
  const content = field.kind === "content";
  const numeric = field.kind === "quantity";
  const schedule = field.kind === "date" || preset === "time" || preset === "dateTime";
  const canPrice = (numeric && preset !== "number") || choiceField(field.kind) || field.kind === "checkbox";
  const changes = presentations(field);
  const reusableText = (name: "description" | "help" | "placeholder", title: string, limit: number) =>
    <label className="input-field" key={name}><span>{title}</span><input maxLength={limit} value={settings[name] ?? ""}
      onChange={(event) => set({ [name]: event.target.value })} /></label>;
  return <>
    <label className="input-field"><span>Field label</span><input maxLength={60} value={field.label}
      onChange={(event) => update({ ...field, label: event.target.value })} /></label>
    <label className="input-field"><span>Field type</span><select value={preset} onChange={(event) => {
      const chosen = event.target.value as Exclude<FieldPreset, "repeat">;
      const starter = newQuoteField(chosen, country, field.id, () => crypto.randomUUID());
      if (starter.kind === field.kind) {
        const next = { ...field, settings: { ...settings, preset: chosen, presentation: undefined,
          informationOnly: chosen === "number" || settings.informationOnly,
          ...(chosen !== preset && (schedule || ["date", "time", "dateTime"].includes(chosen)) && {
            minimumDate: undefined, maximumDate: undefined, defaultValue: undefined,
          }),
          ...(chosen === "slider" && { minimum: settings.minimum ?? 0, maximum: settings.maximum ?? 100000 }) } };
        update(next);
      } else {
        update({ ...starter, label: field.label, when: field.when, settings: { ...starter.settings!, description: settings.description, help: settings.help, width: settings.width, disabled: settings.disabled } });
      }
    }}>
      {Object.entries(fieldPresets).filter(([id]) => id !== "repeat").map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
    </select></label>
    <div className="input-grid">
      {reusableText("description", "Description", 250)}
      {reusableText("help", "Help text", 250)}
      {!content && field.kind !== "checkbox" && field.kind !== "multi" && !schedule && reusableText("placeholder", "Placeholder", 80)}
      <label className="input-field"><span>Width</span><select value={settings.width ?? "full"} onChange={(event) => set({ width: event.target.value as FieldSettings["width"] })}>
        <option value="full">Full width</option><option value="half">Half width</option>
      </select></label>
      <label className="input-field"><span>Spacing</span><select value={settings.spacing ?? "standard"} onChange={(event) => set({ spacing: event.target.value as FieldSettings["spacing"] })}>
        <option value="standard">Standard</option><option value="compact">Compact</option>
      </select></label>
      {!!changes.length && <label className="input-field"><span>Display style</span><select value={settings.presentation ?? ""} onChange={(event) => set({ presentation: (event.target.value || undefined) as Presentation | undefined })}>
        <option value="">Field type default</option>{changes.map((style) => <option key={style} value={style}>{style}</option>)}
      </select></label>}
    </div>
    {!content && <label className="check-field"><input type="checkbox" checked={field.required}
      onChange={(event) => update({ ...field, required: event.target.checked })} /> Required field</label>}
    {canPrice && <label className="check-field"><input type="checkbox" checked={Boolean(settings.informationOnly)}
      onChange={(event) => set({ informationOnly: event.target.checked })} /> Collect information only</label>}
    {numeric && <div className="input-grid">
      <NumberSetting label="Minimum value" value={settings.minimum} minimum={preset === "number" ? -999000 : 0} maximum={999000} fraction={1000} update={(minimum) => set({ minimum })} />
      <NumberSetting label="Maximum value" value={settings.maximum} minimum={preset === "number" ? -999000 : 0} maximum={999000} fraction={1000} update={(maximum) => set({ maximum })} />
      {preset !== "number" && <label className="input-field"><span>Measurement unit</span><select value={field.measure?.unit ?? "items"} onChange={(event) => {
        const next = changeFieldUnit(field, event.target.value as PricingUnit, quote.pricingModel, quote.conditions);
        if (typeof next === "string") report(next);
        else if (!field.rate || window.confirm("Convert the selling rate and compatible bounds to the new unit? Review the customer estimate after saving.")) update(next);
      }}>{suggestedFieldUnits(country).filter((unit) => preset !== "duration" || ["minutes", "hours", "days"].includes(unit)).map((unit) => <option key={unit}>{unit}</option>)}</select></label>}
      <label className="input-field"><span>Allowed increment</span><select value={field.measure?.step ?? 1000}
        onChange={(event) => update({ ...field, measure: { ...field.measure, unit: field.measure?.unit ?? "items", step: Number(event.target.value) } })}>
        {[1000, 500, 250, 100, 50, 10, 1].map((step) => <option key={step} value={step}>{step / 1000}</option>)}
      </select></label>
    </div>}
    {field.kind === "text" && !schedule && <NumberSetting label="Maximum characters" value={settings.textLimit} minimum={1} maximum={600} update={(textLimit) => set({ textLimit })} />}
    {field.kind === "multi" && <div className="input-grid">
      <NumberSetting label="Minimum selections" value={settings.minimumChoices} minimum={0} maximum={optionLimit} update={(minimumChoices) => set({ minimumChoices })} />
      <NumberSetting label="Maximum selections" value={settings.maximumChoices} minimum={1} maximum={optionLimit} update={(maximumChoices) => set({ maximumChoices })} />
    </div>}
    {schedule && <div className="input-grid">
      {(["minimumDate", "maximumDate"] as const).map((key) => <label className="input-field" key={key}>
        <span>{key === "minimumDate" ? "Earliest allowed" : "Latest allowed"}</span>
        <input type={preset === "dateTime" ? "datetime-local" : preset} value={settings[key] ?? ""} onChange={(event) => set({ [key]: event.target.value || undefined })} />
      </label>)}
    </div>}
    {choiceField(field.kind) && <OptionSettings field={field} update={(options) => update({ ...field, options })} />}
    {(!content || canAuthorConditions || field.when) && <details className="space-y-2">
      <summary>{content ? "Visibility" : canAuthorConditions ? "Default answer and visibility" : "Default answer"}</summary>
      {!content && <>
        <QuoteFieldInput field={{ ...field, label: "Default answer", required: false, settings: { ...settings, help: "", description: "" } }}
          value={settings.defaultValue ?? ""} change={(defaultValue) => set({ defaultValue })} quote={quote} editor />
        <button type="button" className="text-link" onClick={() => set({ defaultValue: "" })}>Clear default</button>
      </>}
      {canAuthorConditions && <ConditionPicker label="Show field when" fields={quote.fields.filter(({ id }) => id !== field.id)} value={field.when}
        change={(when) => {
          const { when: _previous, ...rest } = field;
          update({ ...rest, ...(when && { when }) });
        }} />}
      {!canAuthorConditions && field.when && <p>{conditionAccessMessage}</p>}
    </details>}
  </>;
}

export function QuoteFieldsEditor({ quote, editDraft }: { quote: Quote; editDraft: (patch: Partial<Quote>) => void }) {
  const { pricingAccess } = useWorkspaceContext();
  const [expanded, setExpanded] = useState<string | null>(quote.fields[0]?.id ?? null);
  const [preset, setPreset] = useState<FieldPreset>("shortText");
  const [error, report] = useState("");
  const [search, setSearch] = useState("");
  const [dragged, setDragged] = useState<string>();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const timeZone = quote.fieldRegion?.timeZone ?? quote.timeZone ?? "UTC";
  const country = workspaceCountry(quote.fieldRegion?.countryCode ?? quote.countryCode, timeZone);

  function apply(fields: Field[]) {
    const dependency = pricingDependencyProblem({ ...quote, fields });
    if (dependency) return report(dependency);
    if (quote.pricingModel && !pricingModel(quote.pricingModel, fields)) {
      return report("Resolve the linked pricing rules or visibility conditions before deleting or changing this field or option.");
    }
    report("");
    editDraft({ fields });
  }
  function move(index: number, delta: number) {
    const id = quote.fields[index].id;
    apply(order(quote.fields, index, delta));
    requestAnimationFrame(() => document.getElementById("field-control-" + id)?.focus());
  }

  function replace(field: Field) {
    apply(quote.fields.map((row) => row.id === field.id ? field : row));
  }

  function remove(field: Field, reset?: Field) {
    const references = quote.pricingModel?.library?.rules.filter((rule) => libraryFieldIds(rule).includes(field.id)).map(({ name }) => name) ?? [];
    if (references.length) return report(`Review or remove ${references.join(", ")} in Pricing before ${reset ? "resetting" : "deleting"} this field.`);
    if (reset) replace(reset);
    else {
      const dependency = managedFieldDependency(quote, field.id);
      if (dependency) return report(dependency);
      apply(serviceFieldsWithout(quote.fields, field.id));
    }
  }
  function add(selected: FieldPreset) {
    if (selected === "repeat") {
      const model = quote.pricingModel ?? standardPricing();
      const library = model.library ?? { version: 1 as const, rules: [] };
      if (library.rules.length >= 12 || library.rules.filter(({ capability }) => capability === "PC28").length >= 2) {
        return report("This form has reached the repeatable measurement limit.");
      }
      const rule = newLibraryRule("PC28", quote.fields);
      if (rule.capability !== "PC28") return;
      const unit = regionalSettings(country).measurement === "imperial" ? "ft" : "m";
      editDraft({ pricingModel: { ...model, library: { ...library, rules: [...library.rules, { ...rule, inputUnit: unit, rateUnit: unit }] } } });
      return report("Repeatable group added. Set its measurement rate and item limits in Pricing.");
    }
    const field = newQuoteField(selected, country, crypto.randomUUID(), () => crypto.randomUUID());
    apply([...quote.fields, field]);
    setExpanded(field.id);
  }

  const sections = fieldSections(quote.fields);
  const firstSection = sections[0] && fieldPreset(sections[0][0]) === "heading" ? 0 : 1;
  const visiblePresets = Object.entries(fieldPresets).filter(([id, definition]) => (id + " " + definition.label).toLowerCase().includes(search.trim().toLowerCase()));
  const preferredPresets: FieldPreset[] = quote.industry === "detailing" ? ["package", "services", "date"]
    : quote.industry === "washing" ? ["measurement", "address", "services"] : ["quantity", "services", "date"];
  const catalogue = legacyCurrencyPrices(fromTemplate(quote.industry), quote.currency).fields;
  return <div className="builder-fields">
    {error && <p role="status" className="notice">{error}</p>}
    <label className="input-field"><span>Quote title</span><input maxLength={80} value={quote.title}
      onChange={(event) => editDraft({ title: event.target.value })} /></label>
    <details className="builder-field-library space-y-3" open={libraryOpen} onToggle={(event) => setLibraryOpen(event.currentTarget.open)}>
      <summary>Field library</summary>
      <label className="input-field"><span>Search fields</span><input type="search" value={search}
        onChange={(event) => setSearch(event.target.value)} placeholder="Try phone, quantity or date" /></label>
      {!search && <div className="inline-actions flex-wrap">
        {preferredPresets.map((key) => <button key={key} type="button" className="button button-outline"
          onClick={() => { setPreset(key); add(key); }} disabled={quote.fields.length >= fieldLimit}>Add {fieldPresets[key].label.toLowerCase()}</button>)}
      </div>}
      {visiblePresets.length ? <div className="input-grid">
        <label className="input-field"><span>New field type</span><select value={visiblePresets.some(([key]) => key === preset) ? preset : visiblePresets[0][0]}
          onChange={(event) => setPreset(event.target.value as FieldPreset)}>
          {visiblePresets.map(([id, item]) => <option key={id} value={id}>
            {item.label}{id === "repeat" && !(pricingAccess.premium && pricingAccess.allowed.includes("PC28")) ? " · Premium preview" : ""}
          </option>)}
        </select></label>
        <button className="button button-outline add-field self-end" type="button"
          disabled={preset !== "repeat" && quote.fields.length >= fieldLimit}
          onClick={() => add(visiblePresets.some(([key]) => key === preset) ? preset : visiblePresets[0][0] as FieldPreset)}>
          <Plus size={17} /> Add a field</button>
      </div> : <p>No matching fields.</p>}
    </details>
    <div className="field-list" aria-label="Form canvas">
      {quote.fields.map((field, index) => {
        const template = catalogue.find(({ id }) => id === field.id);
        const problem = fieldConfigurationProblem(field, timeZone);
        const sectionIndex = sections.findIndex((section) => section[0].id === field.id);
        const isSection = fieldPreset(field) === "heading" && sectionIndex >= 0;
        return <article key={field.id} className="field-editor" data-dragged={dragged === field.id}
          onDragOver={(event) => { if (dragged && dragged !== field.id) event.preventDefault(); }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragged) apply(dropFieldOrSection(quote.fields, dragged, field.id));
            setDragged(undefined);
          }}>
          <div className="field-editor-heading">
            <button type="button" id={"field-control-" + field.id} aria-expanded={expanded === field.id} className="field-toggle" onClick={() => setExpanded(expanded === field.id ? null : field.id)}>
              <span><strong>{field.label || "Untitled field"}</strong><small>{fieldPresets[fieldPreset(field)].label}{!activeField(field) && " · Disabled"}</small></span>
            </button>
            <div className="field-actions">
              <span className="field-grip" draggable aria-hidden="true" onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", field.id);
                setDragged(field.id);
              }} onDragEnd={() => setDragged(undefined)}>⋮⋮</span>
              <button className="icon-button" type="button" aria-label={`Move ${field.label} up`} disabled={!index}
                onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
              <button className="icon-button" type="button" aria-label={`Move ${field.label} down`} disabled={index === quote.fields.length - 1}
                onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
            </div>
          </div>
          {expanded === field.id && <div className="field-editor-body">
            <label className="check-field"><input type="checkbox" checked={activeField(field)}
              onChange={(event) => replace({ ...field, settings: { preset: fieldPreset(field), ...field.settings, disabled: !event.target.checked } })} /> Enabled field</label>
            {problem && <p className="notice" role="status">{problem}</p>}
            <Settings field={field} quote={quote} country={country} canAuthorConditions={pricingAccess.authorConditions} update={replace} report={report} />
            {isSection && <div className="inline-actions flex-wrap">
              <button type="button" className="button button-outline" disabled={sectionIndex <= firstSection}
                onClick={() => apply(order(sections, sectionIndex, -1).flat())}>Move section up</button>
              <button type="button" className="button button-outline" disabled={sectionIndex === sections.length - 1}
                onClick={() => apply(order(sections, sectionIndex, 1).flat())}>Move section down</button>
              <button type="button" className="button button-outline" disabled={quote.fields.length + sections[sectionIndex].length > fieldLimit} onClick={() => {
                const copy = sections[sectionIndex].map((source, index) => copyField(source, () => crypto.randomUUID(), index ? "" : " copy"));
                apply([...sections.slice(0, sectionIndex + 1), copy, ...sections.slice(sectionIndex + 1)].flat());
                setExpanded(copy[0].id);
                report("Section copied. Review its new fields, conditions and prices.");
              }}>Duplicate section</button>
            </div>}
            <div className="inline-actions flex-wrap">
              <button className="button button-outline" type="button"
                disabled={quote.fields.length >= fieldLimit || Boolean(field.settings?.pricingInputFor || field.settings?.serviceAddressFor)} onClick={() => {
                const copy = copyField(field, () => crypto.randomUUID(), " copy");
                apply([...quote.fields, copy]);
                setExpanded(copy.id);
                report("Field duplicated with new IDs. Review its conditions, choices and prices.");
              }}><Copy size={15} /> Duplicate field</button>
              {template && <button className="text-link" type="button" onClick={() => {
                if (window.confirm("Restore the template settings and rate for this field? Published forms keep their saved version.")) remove(field, template);
              }}>Reset to template</button>}
              <button className="text-link" type="button" aria-label={`Delete ${field.label}`} onClick={() => remove(field)}><Trash2 size={15} /> Delete field</button>
            </div>
          </div>}
        </article>;
      })}
    </div>
  </div>;
}
