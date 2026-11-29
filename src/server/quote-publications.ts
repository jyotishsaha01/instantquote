import "server-only";

import { publicExperience } from "../domain/quote-experience";
import { workspaceCountry } from "../domain/markets";
import { activeField, activeOptions } from "../domain/field-library";
import { publicPricingLibrary } from "../domain/pricing-library";
import { activeDeposit, activePriceValue, activeTip } from "../domain/pricing-model";
import { legacyCurrencyPrices } from "../domain/quote";
import { draftConfiguration, type DraftConfiguration } from "../domain/quote-draft";
import { resolveBrandTheme } from "../domain/branding";
import { publishedSlug, type PublicQuote, type QuoteFormSummary, type QuoteVersionSummary } from "../domain/quote-publication";
import { privilegedSupabase, type serverSupabase } from "./supabase";
import { coverBucket, logoBucket } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export async function quoteForms(client: Client, workspaceId: string): Promise<QuoteFormSummary[]> {
  const { data, error } = await client.from("workspace_quote_forms")
    .select("id,slug,last_version,published_version,draft:workspace_quote_drafts(title:configuration->>title)")
    .eq("workspace_id", workspaceId).order("created_at").order("id");
  if (error) throw error;
  return data.map((row) => ({
    id: row.id, slug: row.slug, lastVersion: row.last_version, publishedVersion: row.published_version,
    title: (Array.isArray(row.draft) ? row.draft[0]?.title : (row.draft as { title?: string } | null)?.title) || "Untitled quote",
  }));
}

export async function quoteHistory(client: Client, workspaceId: string, formId: string, before = 2_147_483_647): Promise<QuoteVersionSummary[]> {
  const { data, error } = await client.from("workspace_quote_versions")
    .select("version,title:configuration->>title,created_at,time_zone,restored_from")
    .eq("workspace_id", workspaceId).eq("form_id", formId).lt("version", before).order("version", { ascending: false }).limit(20);
  if (error) throw error;
  return data.map((row) => ({
    version: row.version, title: row.title, createdAt: row.created_at, timeZone: row.time_zone, restoredFrom: row.restored_from,
  }));
}

export async function readPublishedQuote(slug: string): Promise<(PublicQuote & { logoPath: string | null; coverPath: string | null }) | null> {
  if (!publishedSlug.test(slug) || !process.env.SUPABASE_URL) return null;
  const { data, error } = await privilegedSupabase().rpc("current_workspace_quote", { p_slug: slug });
  if (error) throw error;
  if (!data || !draftConfiguration(data.configuration)) return null;
  const { industry, title, fields, pricing, pricingModel, fieldRegion, experience, conditions, design } = legacyCurrencyPrices<DraftConfiguration>(data.configuration, data.currency);
  const active = new Set(fields.filter(activeField).map(({ id }) => id));
  const publicFields = fields.filter((field) => active.has(field.id)
    && (!field.settings?.serviceAddressFor || active.has(field.settings.serviceAddressFor))
    && (!field.settings?.pricingInputFor || pricingModel?.library?.rules.some(({ id, enabled }) => enabled && id === field.settings?.pricingInputFor)))
    .map((field) => {
      const options = activeOptions(field);
      if (field.measure?.tiersEnabled !== false) return { ...field, options };
      const { tiers: _tiers, tiersEnabled: _enabled, ...measure } = field.measure;
      return { ...field, measure, options };
    });
  const publicPricing = pricingModel && { ...pricingModel,
    rules: pricingModel.rules.filter(({ enabled }) => enabled !== false),
    taxes: pricingModel.taxes.filter(({ enabled }) => enabled !== false),
    tip: activeTip(pricingModel), deposit: activeDeposit(pricingModel),
    ...(pricingModel.library && { library: publicPricingLibrary(pricingModel.library, publicFields) }),
  };
  const currentPricing = { base: activePriceValue(pricing, "base"), minimum: activePriceValue(pricing, "minimum"),
    surcharge: activePriceValue(pricing, "surcharge"), discount: activePriceValue(pricing, "discount") };
  const quote = { industry, title, fields: publicFields, pricing: currentPricing, fieldRegion, experience: publicExperience(experience), design,
    ...(conditions && { conditions: { ...conditions, rules: conditions.rules.map((rule) => ({ ...rule, name: "Customer condition" })) } }),
    pricingModel: publicPricing, locale: data.locale ?? undefined, timeZone: data.timeZone ?? undefined,
    countryCode: workspaceCountry(undefined, data.timeZone ?? "UTC"), business: data.business, color: data.color, currency: data.currency,
    logo: data.logoPath ? `/api/public-quotes/${slug}/logo?v=${data.version}` : "",
    ...(data.branding && { branding: resolveBrandTheme(data.color, data.branding) }),
    ...(data.coverPath && { cover: `/api/public-quotes/${slug}/cover?v=${data.version}` }),
    ...(data.description && { description: data.description }) };
  return { quote, version: data.version, logoPath: data.logoPath, coverPath: data.coverPath };
}

export async function publishedQuoteImage(request: Request, slug: string, image: "logo" | "cover") {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const quote = await readPublishedQuote(slug);
    const path = image === "logo" ? quote?.logoPath : quote?.coverPath;
    if (!quote || !path || new URL(request.url).searchParams.get("v") !== String(quote.version)) {
      return new Response(null, { status: 404, headers });
    }
    const { data } = await privilegedSupabase().storage.from(image === "logo" ? logoBucket : coverBucket).download(path);
    return data ? new Response(data, { headers: { ...headers, "Content-Type": "image/webp" } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
