import PublicQuote from "../../../src/features/public-quote";
import { PublishedQuote } from "../../../src/features/published-quote";
import { publishedSlug } from "../../../src/domain/quote-publication";
import { readPublishedQuote } from "../../../src/server/quote-publications";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (publishedSlug.test(slug)) {
    const publication = await readPublishedQuote(slug).catch(() => null);
    return <PublishedQuote slug={slug} publication={publication && { quote: publication.quote, version: publication.version }} embed />;
  }
  return <PublicQuote slug={slug} embed />;
}
