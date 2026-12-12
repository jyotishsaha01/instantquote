import type { Metadata } from "next";
import { cache } from "react";
import { generatorShareUrl } from "../../../src/domain/generator-sharing";
import { isTemplatePhoto, studioArtwork } from "../../../src/domain/template-design";
import { appOrigin } from "../../../src/server/supabase";
import { quoteAttribution } from "../../../src/server/quote-attribution";
import PublicQuote from "../../../src/features/public-quote";
import { PublishedQuote } from "../../../src/features/published-quote";
import { publishedSlug } from "../../../src/domain/quote-publication";
import { readPublishedQuote, readUnavailableQuote } from "../../../src/server/quote-publications";

export const dynamic = "force-dynamic";

const publicationFor = cache((slug: string) => readPublishedQuote(slug).catch(() => null));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!publishedSlug.test(slug)) return {};
  const publication = await publicationFor(slug);
  if (!publication) return { title: "Quotation unavailable", description: "This quotation is currently unavailable.", robots: { index: false, follow: false } };
  const { quote } = publication;
  const url = generatorShareUrl(appOrigin, slug);
  const title = quote.title + " · " + quote.business;
  const description = quote.description || "Choose your services and get a personalized quotation from " + quote.business + ".";
  const artwork = quote.design?.artwork;
  const templateCover = artwork && isTemplatePhoto(artwork)
    ? studioArtwork(artwork) ? "/api/catalogue-artwork/" + artwork + "/cover" : "/templates/" + artwork + ".webp"
    : undefined;
  const image = quote.experience?.showCover === false ? undefined : quote.cover || templateCover;
  const images = image ? [{ url: new URL(image, appOrigin), alt: quote.business }] : [];
  return { title, description, alternates: { canonical: url },
    openGraph: { type: "website", title, description, url, siteName: quote.business, images } };
}


export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ via?: string | string[] }> }) {
  const { slug } = await params;
  if (publishedSlug.test(slug)) {
    const publication = await publicationFor(slug);
    const unavailable = publication ? undefined : await readUnavailableQuote(slug).catch(() => undefined);
    const { via } = await searchParams;
    const source = via === "shared" || via === "qr" || via === "button" ? via : "unknown";
    return <PublishedQuote slug={slug} attribution={publication ? quoteAttribution(slug, source) : undefined} unavailable={unavailable} publication={publication && { quote: publication.quote, version: publication.version }} />;
  }
  return <PublicQuote slug={slug} hostedFallback />;
}
