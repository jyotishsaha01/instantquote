import "server-only";

import { draftConfiguration } from "../domain/quote-draft";
import { publishedSlug, type PublicQuote, type QuoteFormSummary, type QuoteVersionSummary } from "../domain/quote-publication";
import { privilegedSupabase, type serverSupabase } from "./supabase";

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

export async function readPublishedQuote(slug: string): Promise<(PublicQuote & { logoPath: string | null }) | null> {
  if (!publishedSlug.test(slug) || !process.env.SUPABASE_URL) return null;
  const { data, error } = await privilegedSupabase().rpc("current_workspace_quote", { p_slug: slug });
  if (error) throw error;
  if (!data || !draftConfiguration(data.configuration)) return null;
  const { industry, title, fields, pricing } = data.configuration;
  const quote = { industry, title, fields, pricing, business: data.business, color: data.color, currency: data.currency,
    logo: data.logoPath ? `/api/public-quotes/${slug}/logo?v=${data.version}` : "" };
  return { quote, version: data.version, logoPath: data.logoPath };
}
