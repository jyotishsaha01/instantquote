import PublicQuote from "../../../src/features/public-quote";
import { PublishedQuote } from "../../../src/features/published-quote";
import { embedParent, websiteInstallationId } from "../../../src/domain/website-integration";
import { connectedInstallation } from "../../../src/server/website-integrations";
import { publishedSlug } from "../../../src/domain/quote-publication";
import { readPublishedQuote, readUnavailableQuote } from "../../../src/server/quote-publications";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ installation?: string; parent?: string; instance?: string; placement?: string }>;
}) {
  const { slug } = await params;
  if (publishedSlug.test(slug)) {
    const { installation, parent, instance, placement } = await searchParams;
    const registered = typeof installation === "string" && websiteInstallationId.test(installation)
      ? await connectedInstallation(installation, slug).catch(() => null) : null;
    const requestedParent = typeof parent === "string" ? embedParent(parent) : null;
    const authorized = installation === undefined || Boolean(registered && (parent === undefined || registered === requestedParent));
    const publication = authorized ? await readPublishedQuote(slug).catch(() => null) : null;
    const sizing = registered && registered === requestedParent && typeof instance === "string" && websiteInstallationId.test(instance)
      ? { parent: registered, instance } : undefined;
    const unavailable = publication ? undefined : await readUnavailableQuote(slug).catch(() => undefined);
    return <PublishedQuote slug={slug} unavailable={unavailable} publication={publication && { quote: publication.quote, version: publication.version }} embed sizing={sizing} placementPreview={placement === "preview"} />;
  }
  return <PublicQuote slug={slug} embed />;
}
