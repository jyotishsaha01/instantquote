import { publishedSlug } from "../../../../../src/domain/quote-publication";
import { validQuotationRevision } from "../../../../../src/domain/quotation-revision";
import { attributedSource, excludedAnalyticsRequest } from "../../../../../src/server/quote-attribution";
import { readJsonObject } from "../../../../../src/server/request-json";
import { appOrigin, privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { currentAccount, failed, workspaceIdFormat } from "../../../../../src/server/workspaces";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const { slug } = await params;
    if (!publishedSlug.test(slug)) return failed(404);
    const input = await readJsonObject(request, 256);
    const { version, visitId, estimated, embedded, attribution } = input ?? {};
    if (!validQuotationRevision(version) || typeof visitId !== "string" || !workspaceIdFormat.test(visitId)
      || typeof estimated !== "boolean" || (embedded !== undefined && embedded !== true) || (attribution !== undefined && (typeof attribution !== "string" || attribution.length > 52))
      || Object.keys(input ?? {}).some((key) => !["version", "visitId", "estimated", "embedded", "attribution"].includes(key))) {
      return failed(400);
    }
    if (excludedAnalyticsRequest(request)) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const source = attributedSource(slug, attribution);
    const account = request.headers.has("cookie") ? await currentAccount() : null;
    const service = privilegedSupabase();
    const { data, error } = await service.rpc("record_quote_form_visit", {
      p_slug: slug, p_version: version, p_visit_id: visitId, p_estimated: estimated, p_actor_id: account?.user.id ?? null, p_source: source,
    });
    if (error) return failed(503);
    if (data && embedded && !estimated && (source === "inline" || source === "popup" || request.headers.get("referer")?.split("?")[0] === appOrigin + "/embed/" + slug)) {
      await service.rpc("record_first_quote_embed", { p_slug: slug, p_version: version, p_actor_id: account?.user.id ?? null });
    }
    return data ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } }) : failed(404);
  } catch {
    return failed(503);
  }
}
