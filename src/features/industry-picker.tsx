"use client";

import { useRef, useState } from "react";
import { TemplateCards } from "../components/ui";
import { officialTemplates, templateFor, templates } from "../domain/templates";

export function IndustryPicker({ selected, onSelect, root, readOnly }: {
  selected?: string; onSelect?: (id: string) => void; root?: string; readOnly?: boolean;
}) {
  const [search, setSearch] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const active = templateFor(selected);
  const featured = templates.slice(0, 3);
  if (active && !featured.some(({ id }) => id === active.id)) featured.push(active);
  const query = search.trim().toLowerCase();
  const results = officialTemplates.filter((item) => query
    ? [item.name, item.title, item.category, item.description].some((text) => text.toLowerCase().includes(query))
    : !featured.some(({ id }) => id === item.id));

  return <div className="space-y-4">
    <TemplateCards selected={selected} onSelect={onSelect} root={root} readOnly={readOnly} items={featured} />
    <details ref={details} className="space-y-3">
      <summary ref={summary}>Browse all industries</summary>
      <label className="input-field"><span>Find your industry</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      {results.length ? <TemplateCards items={results} selected={selected} root={root} readOnly={readOnly}
        onSelect={onSelect && ((id) => {
          onSelect(id);
          setSearch("");
          if (details.current) details.current.open = false;
          summary.current?.focus();
        })} /> : <p role="status">No industries match that search.</p>}
    </details>
  </div>;
}
