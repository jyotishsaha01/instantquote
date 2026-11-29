"use client";

import { useRef, useState } from "react";
import { TemplateSpotlight } from "../components/template-spotlight";
import { TemplateCards } from "../components/ui";
import { officialTemplates, templateFor, templates } from "../domain/templates";

export function IndustryPicker({ selected, onSelect, root, readOnly, showPreview = false }: {
  selected?: string; onSelect?: (id: string) => void; root?: string; readOnly?: boolean; showPreview?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(12);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const active = templateFor(selected);
  const featured = templates.slice(0, 3);
  if (active && !featured.some(({ id }) => id === active.id)) featured.push(active);
  const query = search.trim().toLowerCase();
  const results = officialTemplates.filter((item) => query
    ? [item.name, item.title, item.category, item.description].some((text) => text.toLowerCase().includes(query))
    : !featured.some(({ id }) => id === item.id));

  const spotlight = showPreview && active && (active.design.frame === "showcase" || active.design.frame === "portfolio") ? active : undefined;
  return <div className="industry-picker space-y-4">
    {spotlight && <TemplateSpotlight template={spotlight} preview={`/templates/${spotlight.slug}?workspace=1`} selected />}
    <TemplateCards selected={selected} onSelect={onSelect} root={root} readOnly={readOnly} items={featured} />
    <details ref={details} className="industry-picker-library space-y-3">
      <summary ref={summary}>Browse all industries</summary>
      <label className="input-field"><span>Find your industry</span>
        <input type="search" placeholder="Search by service or industry" value={search} onChange={(event) => { setSearch(event.target.value); setVisible(12); }} />
      </label>
      {results.length ? <TemplateCards items={results.slice(0, visible)} selected={selected} root={root} readOnly={readOnly}
        onSelect={onSelect && ((id) => {
          onSelect(id);
          setSearch("");
          setVisible(12);
          if (details.current) details.current.open = false;
          summary.current?.focus();
        })} /> : <p role="status">No industries match that search.</p>}
      {results.length > visible && <button className="button button-outline" type="button"
        onClick={() => setVisible((count) => count + 12)}>Show more templates</button>}
    </details>
  </div>;
}
