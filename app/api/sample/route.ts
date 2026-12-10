import { currentCatalogue } from "../../../src/server/product-catalogue";
import { templateFor } from "../../../src/domain/templates";
import { quickSample, sampleDestination } from "../../../src/domain/quick-sample";
import { firstSampleToday, prepareSample } from "../../../src/server/quick-sample";
import { recordFunnelEvent } from "../../../src/server/product-funnel";
import { readJsonObject } from "../../../src/server/request-json";
import { sameOrigin } from "../../../src/server/supabase";
import { currentAccount, failed, json } from "../../../src/server/workspaces";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  if (!process.env.SUPABASE_URL) return failed(503);
  try {
    const body = await readJsonObject(request, 2048);
    if (body?.event === "sample" && Object.keys(body).length === 1) {
      if (await firstSampleToday()) await recordFunnelEvent("sample");
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    const catalogue = await currentCatalogue();
    const sample = quickSample(body, (id) => catalogue.cards.some((card) => card.id === (templateFor(id)?.id ?? id)));
    if (!sample) return json({ error: "Check the sample template, region and price." }, 400);
    const version = catalogue.samples[templateFor(sample.template)?.id ?? sample.template]?.design?.revision;
    if (sample.release !== undefined && sample.release !== version)
      return json({error:"This template has an updated version. Reopen its preview before saving."},409);
    const account = await currentAccount();
    await prepareSample({ ...sample,...(version && {release:version}) }, account?.user.id);
    return json({ next: account ? sampleDestination : "/signup?next=" + encodeURIComponent(sampleDestination) });
  } catch {
    return failed(503);
  }
}
