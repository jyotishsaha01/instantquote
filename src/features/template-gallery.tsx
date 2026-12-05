"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { TemplateArtwork } from "../components/template-artwork";
import { ProductHelp, useProductCatalogue } from "./product-catalogue";
import { templateDesignBatches, tradeDesignBatches } from "../domain/industry-configs/portfolio-designs";
import { searchOfficialTemplates } from "../domain/template-search";
import { isTemplatePhoto } from "../domain/template-design";

const pageSize = 6;
const designOrder = new Map([...templateDesignBatches,...tradeDesignBatches].flat().map((id, index) => [id, index]));

export function TemplateGallery({ workspace = false, canStartCustom = true }: { workspace?: boolean; canStartCustom?: boolean }) {
  const [search, setSearch] = useState("");
  const [industry, setIndustry] = useState("");
  const [tier, setTier] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [redesignedOnly, setRedesignedOnly] = useState(false);
  const { cards, industries: settings } = useProductCatalogue();
  const defaultTemplate = settings[industry]?.defaults;
  const galleryTemplates = [...cards].sort((first, second) =>
    Number(second.id === defaultTemplate) - Number(first.id === defaultTemplate)
    || (designOrder.get(first.id) ?? Number.MAX_SAFE_INTEGER) - (designOrder.get(second.id) ?? Number.MAX_SAFE_INTEGER));
  const industries = [...new Map(cards.map((card) => [card.industryId,card.name]))];
  const matchingTemplates = galleryTemplates.filter((item) =>
    (!industry || item.industryId === industry) && (!tier || item.plannedTier === tier));
  const eligible = redesignedOnly ? matchingTemplates.filter(({ design }) => isTemplatePhoto(design.artwork)) : matchingTemplates;
  const { matches, related } = searchOfficialTemplates(eligible, search, cards);
  const results = matches.length ? matches : related;
  const redesigned = results.filter(({ design }) => isTemplatePhoto(design.artwork));
  function browseAll() {
    setSearch("");
    setIndustry("");
    setTier("");
    setRedesignedOnly(false);
    setLimit(pageSize);
  }
  const visible = redesignedOnly ? results : results.slice(0, limit);
  const preview = (slug: string) => `/templates/${slug}${workspace ? "?workspace=1" : ""}`;
  return <section aria-label="Template gallery" className="space-y-5">
    <div className="template-gallery-filters">
      <label className="input-field"><span>Search templates</span><input type="search" value={search} placeholder="Search by service or industry"
        onChange={(event) => { setSearch(event.target.value); setLimit(pageSize); }} /></label>
      <label className="input-field"><span>Industry</span><select value={industry} onChange={(event) => { setIndustry(event.target.value); setLimit(pageSize); }}>
        <option value="">All industries</option>
        {industries.map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="input-field"><span>Minimum publishing tier</span><select value={tier} onChange={(event) => { setTier(event.target.value); setLimit(pageSize); }}>
        <option value="">All tiers</option><option>Free</option><option>Starter</option><option>Growth</option><option>Agency</option>
      </select></label>
    </div>
    <div className="inline-actions flex-wrap">
      <p className="muted" aria-live="polite">Showing {visible.length} of {results.length} {redesignedOnly ? "redesigned " : ""}
        {results.length === 1 ? "template" : "templates"}{!redesignedOnly && ` · ${redesigned.length} redesigned`}</p>
      <label className="check-field">
        <input type="checkbox" checked={redesignedOnly}
          onChange={(event) => { setRedesignedOnly(event.target.checked); setLimit(pageSize); }} />
        Show all redesigned templates
      </label>
    </div>
    {related.length > 0 && <p className="notice" role="status">No exact matches. These related templates may fit your business.</p>}
    {visible.length ? <div className="template-gallery-grid">
      {visible.map((item) => <article className="template-gallery-card" key={item.id} data-template-id={item.id}>
        <TemplateArtwork design={item.design} industryId={item.industryId} thumbnail />
        <div className="template-gallery-copy">
          <div className="inline-actions flex-wrap"><span>{item.name}</span><span className="template-tier">{item.plannedTier}</span></div>
          <h2>{item.title}</h2><p>{item.description}</p>
          <Link className="text-link" prefetch={false} href={preview(item.slug)} aria-label={`Preview ${item.title}`}>
            Open sample <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </article>)}
    </div> : <div className="panel space-y-3">
      <h2>No relevant templates found</h2>
      <p>Try another search or browse the complete catalogue.</p>
      <div className="inline-actions flex-wrap">
        <button className="button button-outline" type="button" onClick={browseAll}>Browse all templates</button>
        {canStartCustom && <Link className="button button-primary" href="/app/builder?new=custom#new-quote-form">Create a custom quotation</Link>}
      </div>
    </div>}
    {visible.length < results.length && <button className="button button-outline" type="button"
      onClick={() => setLimit((count) => count + pageSize)}>Show more templates</button>}
    <ProductHelp context="templates" />
  </section>;
}
