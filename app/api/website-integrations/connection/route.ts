import { connectionProof, websiteAddress } from "../../../../src/domain/website-integration";
import { readJsonObject } from "../../../../src/server/request-json";
import { privilegedSupabase } from "../../../../src/server/supabase";
import { integrationProofHash } from "../../../../src/server/website-integrations";
import { readPublishedQuote } from "../../../../src/server/quote-publications";
import { json } from "../../../../src/server/workspaces";

export async function POST(request: Request) {
  try {
    const input = await readJsonObject(request, 2048);
    const site = websiteAddress(input?.website);
    if (!site || site.protocol !== "https:" || typeof input?.verifier !== "string" || !connectionProof.test(input.verifier)) {
      return json({ error: "Start a new connection in WordPress." }, 400);
    }
    const service = privilegedSupabase();
    const now = new Date().toISOString();
    const { data, error } = await service.from("workspace_website_integrations")
      .update({ connected_at: now, connection_expires_at: null, step: "verify", updated_at: now })
      .eq("website", site.href).eq("connection_hash", integrationProofHash(input.verifier))
      .eq("method", "inline").in("platform", ["wordpress", "elementor"])
      .gt("connection_expires_at", now).is("connected_at", null)
      .select("id,form:workspace_quote_forms(slug)").maybeSingle();
    if (error) throw error;
    if (!data) return json({ error: "Approve this connection in InstantQuote, then try again in WordPress." }, 404);
    const form = data.form as unknown as { slug: string } | null;
    if (!form) return json({ error: "The connected quotation is unavailable." }, 404);
    const current = await readPublishedQuote(form.slug).catch(() => null);
    return json({ installation: data.id, slug: form.slug, title: current?.quote.title ?? "Published quotation" });
  } catch {
    return json({ error: "The connection couldn’t be completed. Start a new connection in WordPress." }, 503);
  }
}
