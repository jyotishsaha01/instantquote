import { productQuote, type ProductCapability, type ProductHelp, type ProductIndustry, type ProductMarket, type ProductRecord, type ProductTemplate } from "./product-configuration.ts";
import { officialTemplates, templateFor } from "./templates.ts";
import type { TemplateDesign } from "./template-design.ts";
import type { Quote } from "./quote.ts";

export type CatalogueCard = Pick<(typeof officialTemplates)[number], "id" | "industryId" | "title" | "name" | "description" | "slug" | "design" | "search">
  & { plannedTier: ProductTemplate["tier"]; category: string };
export type CatalogueView = { cards: CatalogueCard[]; samples: Record<string, Quote>; help: ProductHelp[]; markets: Record<string, ProductMarket>; capabilities: Record<string, ProductCapability>; industries: Record<string, ProductIndustry> };
export const builtInCatalogue: CatalogueView = { cards: officialTemplates, samples: {}, help: [], markets: {}, capabilities: {}, industries: {} };

export function productCatalogue(records: ProductRecord[]): CatalogueView {
  const state = new Map(records.map((record) => [record.kind + ":" + record.key,record]));
  const retired = (kind: string, key: string) => state.get(kind + ":" + key)?.active === false;
  const cards: CatalogueCard[] = [];
  const samples: Record<string, Quote> = Object.create(null);
  function add(key: string, template: ProductTemplate) {
    if (retired("industry",template.industry)) return;
    const industry = state.get("industry:" + template.industry)?.snapshot as ProductIndustry | undefined;
    const original = templateFor(key);
    cards.push({ id: key, industryId: template.industry, title: template.name, name: industry?.name ?? original?.name ?? template.industry,
      category: industry?.category ?? original?.category ?? "Services", description: template.description, plannedTier: template.tier,
      slug: original?.slug ?? key.toLowerCase(), design: template.configuration.design as TemplateDesign,
      search: { version: 1, normalizedName: template.name, services: template.services, aliases: template.aliases, related: template.related } });
    samples[key] = productQuote(template);
  }
  for (const card of officialTemplates) {
    if (retired("template",card.id)) continue;
    const record = state.get("template:" + card.id);
    if (record?.active && record.snapshot) { add(card.id,record.snapshot as ProductTemplate); continue; }
    if (retired("industry",card.industryId)) continue;
    const industry = state.get("industry:" + card.industryId)?.snapshot as ProductIndustry | undefined;
    cards.push(industry ? { ...card,name:industry.name,category:industry.category } : card);
  }
  for (const record of records) {
    if (record.kind === "template" && record.active && record.snapshot && !templateFor(record.key))
      add(record.key,record.snapshot as ProductTemplate);
  }
  return { cards,samples,help:records.filter(({kind,active}) => kind === "help" && active).map(({snapshot}) => snapshot as ProductHelp),
    industries:Object.fromEntries(records.filter(({kind,active}) => kind === "industry" && active).map(({key,snapshot}) => [key,snapshot as ProductIndustry])),
    capabilities:Object.fromEntries(records.filter(({kind,active}) => kind === "capability" && active).map(({key,snapshot}) => [key,snapshot as ProductCapability])),
    markets:Object.fromEntries(records.filter(({kind,active}) => kind === "market" && active).map(({key,snapshot}) => [key,snapshot as ProductMarket])) };
}
