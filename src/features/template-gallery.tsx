"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { TemplateArtwork } from "../components/template-artwork";
import { officialTemplates, templates } from "../domain/templates";
import { templateDesignBatches } from "../domain/industry-configs/portfolio-designs";

const pageSize = 6;
const designOrder = new Map(templateDesignBatches.flat().map((id, index) => [id, index]));
const galleryTemplates = [...officialTemplates].sort((first, second) =>
  (designOrder.get(first.id) ?? Number.MAX_SAFE_INTEGER) - (designOrder.get(second.id) ?? Number.MAX_SAFE_INTEGER));

export function TemplateGallery({ workspace = false }: { workspace?: boolean }) {
  const [search, setSearch] = useState("");
  const [industry, setIndustry] = useState("");
  const [tier, setTier] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const query = search.trim().toLowerCase();
  const results = galleryTemplates.filter((item) =>
    (!industry || item.industryId === industry) && (!tier || item.plannedTier === tier)
    && (!query || [item.title, item.name, item.description].some((value) => value.toLowerCase().includes(query))));
  const preview = (slug: string) => `/templates/${slug}${workspace ? "?workspace=1" : ""}`;
  return <section aria-label="Template gallery" className="space-y-5">
    <div className="template-gallery-filters">
      <label className="input-field"><span>Search templates</span><input type="search" value={search}
        onChange={(event) => { setSearch(event.target.value); setLimit(pageSize); }} /></label>
      <label className="input-field"><span>Industry</span><select value={industry} onChange={(event) => { setIndustry(event.target.value); setLimit(pageSize); }}>
        <option value="">All industries</option>
        {templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label className="input-field"><span>Minimum publishing tier</span><select value={tier} onChange={(event) => { setTier(event.target.value); setLimit(pageSize); }}>
        <option value="">All tiers</option><option>Free</option><option>Starter</option><option>Growth</option>
      </select></label>
    </div>
    <p className="muted" aria-live="polite">{results.length === 1 ? "1 template" : `${results.length} templates`}</p>
    {results.length ? <div className="template-gallery-grid">
      {results.slice(0, limit).map((item) => <article className="template-gallery-card" key={item.id} data-template-id={item.id}>
        <TemplateArtwork design={item.design} industryId={item.industryId} thumbnail />
        <div className="template-gallery-copy">
          <div className="inline-actions flex-wrap"><span>{item.name}</span><span className="template-tier">{item.plannedTier}</span></div>
          <h2>{item.title}</h2><p>{item.description}</p>
          <Link className="text-link" prefetch={false} href={preview(item.slug)} aria-label={`Preview ${item.title}`}>
            Open sample <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </article>)}
    </div> : <p>No templates match these filters.</p>}
    {results.length > limit && <button className="button button-outline" type="button"
      onClick={() => setLimit((count) => count + pageSize)}>Show more templates</button>}
  </section>;
}
