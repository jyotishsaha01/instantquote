import "server-only";

import { createHash } from "node:crypto";

import { eleanorLucas, eleanorLucasDesign } from "../domain/industry-configs/wedding-photography";
import { customerQuote } from "../domain/customer-quote";
import { workspaceCountry } from "../domain/markets";
import { legacyCurrencyPrices } from "../domain/quote";
import { draftConfiguration, type DraftConfiguration } from "../domain/quote-draft";
import { resolveBrandTheme } from "../domain/branding";
import { defaultUnavailable, publishedSlug, quoteUnavailable, type QuoteUnavailable, type PublicQuote, type QuoteFormSummary, type QuoteVersionSummary } from "../domain/quote-publication";
import { privilegedSupabase, type serverSupabase } from "./supabase";
import { coverBucket, logoBucket } from "./workspaces";

type Client = Awaited<ReturnType<typeof serverSupabase>>;

export async function quoteForms(client: Client, workspaceId: string): Promise<QuoteFormSummary[]> {
  const { data, error } = await client.from("workspace_quote_forms")
    .select("id,slug,last_version,published_version,paused_version,unavailable_settings,draft:workspace_quote_drafts(title:configuration->>title)")
    .eq("workspace_id", workspaceId).order("created_at").order("id");
  if (error) throw error;
  return data.map((row) => ({
    id: row.id, slug: row.slug, lastVersion: row.last_version, publishedVersion: row.published_version, pausedVersion: row.paused_version,
    unavailable: quoteUnavailable(row.unavailable_settings) ?? defaultUnavailable,
    title: (Array.isArray(row.draft) ? row.draft[0]?.title : (row.draft as { title?: string } | null)?.title) || "Untitled quote",
  }));
}

export async function quoteHistory(client: Client, workspaceId: string, formId: string, actor: string, last: number, current: number | null, before = 2_147_483_647): Promise<QuoteVersionSummary[]> {
  const [history, limits] = await Promise.all([
    client.from("workspace_quote_versions").select("version,title:configuration->>title,created_at,time_zone,restored_from,published_by,publisher_label,change_summary")
      .eq("workspace_id", workspaceId).eq("form_id", formId).lt("version", before).order("version", { ascending: false }).limit(20),
    privilegedSupabase().rpc("quote_restore_limit", { p_workspace_id: workspaceId }),
  ]);
  if (history.error || limits.error) throw history.error ?? limits.error;
  if (typeof limits.data !== "number") throw new Error("Version retention is unavailable.");
  return history.data.map((row) => ({
    version: row.version, title: row.title, createdAt: row.created_at, timeZone: row.time_zone, restoredFrom: row.restored_from,
    publishedBy: row.published_by === actor ? "You" : row.publisher_label ?? (row.published_by ? "Workspace teammate" : undefined),
    changes: row.change_summary,
    restorable: row.version !== current && last - row.version - (current !== null && current > row.version ? 1 : 0) < limits.data,
  }));
}

export async function readPublishedQuote(slug: string): Promise<(PublicQuote & { logoPath: string | null; coverPath: string | null }) | null> {
  if (!publishedSlug.test(slug) || !process.env.SUPABASE_URL) return null;
  const { data, error } = await privilegedSupabase().rpc("current_workspace_quote", { p_slug: slug });
  if (error) throw error;
  if (!data || !draftConfiguration(data.configuration)) return null;
  const logoPath = data.configuration.experience?.showLogo === false ? null : data.logoPath;
  const coverPath = data.configuration.experience?.showCover === false ? null : data.coverPath;
  return projectQuote({ ...data, logoPath, coverPath }, {
    logo: logoPath ? `/api/public-quotes/${slug}/logo?v=${data.version}` : "",
    cover: coverPath ? `/api/public-quotes/${slug}/cover?v=${data.version}` : undefined,
  });
}

type Snapshot = {
  configuration: DraftConfiguration; version: number; business: string; color: string; currency: PublicQuote["quote"]["currency"];
  logoPath: string | null; coverPath: string | null; branding?: unknown; description?: string | null;
  locale?: string | null; timeZone?: string | null;
};
function projectQuote(data: Snapshot, images: { logo: string; cover?: string }) {
  const quote = customerQuote({
    ...legacyCurrencyPrices(data.configuration, data.currency),
    locale: data.locale ?? undefined, timeZone: data.timeZone ?? undefined,
    countryCode: workspaceCountry(undefined, data.timeZone ?? "UTC"),
    business: data.business, color: data.color, currency: data.currency, ...images,
    ...(data.branding ? { branding: resolveBrandTheme(data.color, data.branding) } : {}),
    description: data.description || (data.configuration.design?.artwork === eleanorLucasDesign.artwork ? eleanorLucas.tagline : undefined),
  });
  return { quote, version: data.version, logoPath: data.logoPath, coverPath: data.coverPath };
}

export async function readHistoricalQuote(client: Client, workspace: string, form: string, version: number) {
  const { data, error } = await client.from("workspace_quote_versions")
    .select("configuration,version,business_name,brand_color,currency,logo_path,branding,cover_path,business_description,locale,time_zone")
    .eq("workspace_id", workspace).eq("form_id", form).eq("version", version).maybeSingle();
  if (error) throw error;
  if (!data || !draftConfiguration(data.configuration)) return null;
  const images = `/api/workspaces/${workspace}/quote-preview?form=${form}&version=${version}&image=`;
  return projectQuote({
    configuration: data.configuration, version: data.version, business: data.business_name, color: data.brand_color, currency: data.currency,
    logoPath: data.logo_path, coverPath: data.cover_path, branding: data.branding, description: data.business_description,
    locale: data.locale, timeZone: data.time_zone,
  }, { logo: data.logo_path ? images + "logo" : "", cover: data.cover_path ? images + "cover" : undefined });
}

export async function readUnavailableQuote(slug: string): Promise<QuoteUnavailable> {
  if (!publishedSlug.test(slug) || !process.env.SUPABASE_URL) return defaultUnavailable;
  const { data, error } = await privilegedSupabase().from("workspace_quote_forms").select("unavailable_settings")
    .eq("slug", slug).is("published_version", null).gt("last_version", 0).maybeSingle();
  if (error) throw error;
  const settings = quoteUnavailable(data?.unavailable_settings);
  return settings ? { ...settings, message: settings.message || defaultUnavailable.message } : defaultUnavailable;
}

export async function publishedQuoteImage(request: Request, slug: string, image: "logo" | "cover") {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const quote = await readPublishedQuote(slug);
    const path = image === "logo" ? quote?.logoPath : quote?.coverPath;
    if (!quote || !path || new URL(request.url).searchParams.get("v") !== String(quote.version)) {
      return new Response(null, { status: 404, headers });
    }
    // Revalidate the live pointer before a browser or cache can reuse any stored image.
    const etag = `"${createHash("sha256").update(JSON.stringify([slug, quote.version, image, path])).digest("base64url")}"`;
    const publicHeaders = { ...headers, "Cache-Control": "public, no-cache, must-revalidate", ETag: etag };
    const validators = request.headers.get("if-none-match")?.split(",") ?? [];
    if (validators.some((validator) => ["*", etag].includes(validator.trim().replace(/^W\//, "")))) {
      return new Response(null, { status: 304, headers: publicHeaders });
    }
    const { data } = await privilegedSupabase().storage.from(image === "logo" ? logoBucket : coverBucket).download(path);
    return data ? new Response(data, { headers: { ...publicHeaders, "Content-Type": "image/webp" } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
