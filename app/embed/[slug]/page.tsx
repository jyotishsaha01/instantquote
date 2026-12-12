import { headers } from "next/headers";
import { quoteAttribution } from "../../../src/server/quote-attribution";
import PublicQuote from "../../../src/features/public-quote";
import { PublishedQuote } from "../../../src/features/published-quote";
import { embedParent, websiteInstallationId } from "../../../src/domain/website-integration";
import { connectedInstallation } from "../../../src/server/website-integrations";
import { publishedSlug } from "../../../src/domain/quote-publication";
import { appOrigin } from "../../../src/server/supabase";
import { readPublishedQuote, readUnavailableQuote } from "../../../src/server/quote-publications";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ installation?: string; parent?: string; instance?: string; placement?: string; display?: string }>;
}) {
  const { slug } = await params;
  if (publishedSlug.test(slug)) {
    const { installation, parent, instance, placement, display } = await searchParams;
    const registered = typeof installation === "string" && websiteInstallationId.test(installation)
      ? await connectedInstallation(installation, slug).catch(() => null) : null;
    const requestedParent = typeof parent === "string" ? embedParent(parent) : null;
    const instanceId = typeof instance === "string" && websiteInstallationId.test(instance) ? instance : null;
    const popup = display === "popup";
    const popupPreview = popup && placement === "popup-preview" && installation === undefined && requestedParent === appOrigin;
    const scopedParent = registered && registered === requestedParent ? registered : null;
    const authorized = popup ? Boolean(instanceId && (popupPreview || scopedParent))
      : installation === undefined || Boolean(registered && (parent === undefined || scopedParent));
    const publication = authorized ? await readPublishedQuote(slug).catch(() => null) : null;
    const sizing = scopedParent && instanceId ? { parent: scopedParent, instance: instanceId } : undefined;
    const popupFrame = popup && (popupPreview || scopedParent) && instanceId && requestedParent
      ? { parent: requestedParent, instance: instanceId } : undefined;
    const unavailable = publication ? undefined : await readUnavailableQuote(slug).catch(() => undefined);
    const frame = (await headers()).get("sec-fetch-dest") === "iframe";
    const attribution = publication && frame && !popupPreview && placement !== "preview"
      ? quoteAttribution(slug, popup ? "popup" : "inline") : undefined;
    return <PublishedQuote slug={slug} attribution={attribution} unavailable={unavailable} publication={publication && { quote: publication.quote, version: publication.version }} embed sizing={popup ? undefined : sizing} placementPreview={placement === "preview"}
      popup={popup} popupPreview={popupPreview} popupFrame={popupFrame} />;
  }
  return <PublicQuote slug={slug} embed />;
}
