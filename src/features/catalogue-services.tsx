"use client";

import { useMemo, useState } from "react";
import { fieldLimit } from "../domain/field-library";
import { money, type Field, type Quote } from "../domain/quote";
import { fromTemplateWithConditions, templateFor, templates } from "../domain/templates";

export function CatalogueServices({ quote, add }: { quote: Quote; add: (field: Field) => void }) {
  const [search, setSearch] = useState("");
  const country = quote.fieldRegion?.countryCode ?? quote.countryCode ?? "US";
  const active = templateFor(quote.industry);
  const services = useMemo(() => templates.flatMap((template) =>
    template.id === active?.id ? [] : fromTemplateWithConditions(template.id, quote.currency, country).fields
      .filter((field) => field.kind === "checkbox" && field.rate > 0 && !field.when)
      .map((field) => ({ field, template }))
  ).sort((first, second) => Number(second.template.category === active?.category) - Number(first.template.category === active?.category)),
  [active, quote.currency, country]);
  const available = services.filter(({ field, template }) => !quote.fields.some(({ label }) => label.toLowerCase() === field.label.toLowerCase())
    && (field.label + " " + template.name).toLowerCase().includes(search.trim().toLowerCase()));
  const visible = search.trim() ? available : available.slice(0, 2);
  return <details className="space-y-2">
    <summary>Add services from other industries</summary>
    <label className="input-field"><span>Find an optional service</span><input type="search" value={search}
      onChange={(event) => setSearch(event.target.value)} /></label>
    {visible.length ? <ul className="space-y-2">
      {visible.map(({ field, template }) => <li key={template.id + ":" + field.id} className="inline-actions flex-wrap">
        <button className="button button-outline" type="button" disabled={quote.fields.length >= fieldLimit}
          onClick={() => add({ ...field, id: crypto.randomUUID() })}>Add {field.label.toLowerCase()}</button>
        <small>{template.name} · {money(field.rate, quote.currency, quote.locale)} sample price</small>
      </li>)}
    </ul> : <p role="status">No available services match that search.</p>}
    {quote.fields.length >= fieldLimit && <p>Remove a question to add another service.</p>}
  </details>;
}
