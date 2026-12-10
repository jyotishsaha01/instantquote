"use client";

import { useRef, useState } from "react";
import { TemplateCards } from "../components/ui";
import { searchOfficialTemplates } from "../domain/template-search";
import { templateFor, templates } from "../domain/templates";
import { useProductCatalogue } from "./product-catalogue";

export function IndustryPicker({ selected, onSelect, root, readOnly }: {
  selected?: string; onSelect?: (id: string) => void; root?: string; readOnly?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(12);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const { cards } = useProductCatalogue();
  const active = cards.find(({id}) => id === selected || id === templateFor(selected)?.id);
  const featured = cards.filter(({id}) => templates.slice(0, 3).some((item) => item.id === id));
  if (active && !featured.some(({ id }) => id === active.id)) featured.push(active);
  const eligible = search.trim() ? cards : cards.filter((item) => !featured.some(({ id }) => id === item.id));
  const { matches, related } = searchOfficialTemplates(eligible, search, cards);
  const results = matches.length ? matches : related;

  return <div className="industry-picker space-y-4">
    <TemplateCards selected={selected} onSelect={onSelect} root={root} readOnly={readOnly} items={featured} />
    <details ref={details} className="industry-picker-library space-y-3">
      <summary ref={summary}>Browse all industries</summary>
      <label className="input-field"><span>Find your industry</span>
        <input type="search" placeholder="Search by service or industry" value={search} onChange={(event) => { setSearch(event.target.value); setVisible(12); }} />
      </label>
      {related.length > 0 && <p className="notice" role="status">No exact matches. Explore these related templates.</p>}
      {results.length ? <TemplateCards items={results.slice(0, visible)} selected={selected} root={root} readOnly={readOnly}
        onSelect={onSelect && ((id) => {
          onSelect(id);
          setSearch("");
          setVisible(12);
          if (details.current) details.current.open = false;
          summary.current?.focus();
        })} /> : <div className="space-y-2">
          <p role="status">No industries match that search.</p>
          <button type="button" className="text-link" onClick={() => setSearch("")}>Browse all industries</button>
        </div>}
      {results.length > visible && <button className="button button-outline" type="button"
        onClick={() => setVisible((count) => count + 12)}>Show more templates</button>}
    </details>
  </div>;
}
