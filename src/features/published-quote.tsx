import { Wordmark } from "../components/ui";
import type { PublicQuote, QuoteUnavailable } from "../domain/quote-publication";
import { QuoteUnavailableMessage } from "./quote-unavailable";
import { ManagedEmbedSize } from "./managed-embed-size";
import { QuoteForm } from "./quote-form";

export function PublishedQuote({ slug, publication, unavailable, embed = false, sizing, placementPreview = false }: { slug: string; publication: PublicQuote | null; unavailable?: QuoteUnavailable; embed?: boolean; sizing?: { parent: string; instance: string }; placementPreview?: boolean }) {
  return <main className={embed ? "public-embed" : "public-page"} data-published-version={publication?.version}>
    {!embed && <div className="public-header"><Wordmark /></div>}
    {publication ? <QuoteForm key={publication.version} quote={publication.quote} publication={{ slug, version: publication.version, embed }}
      customerTest={placementPreview ? { mode: "inspect" } : undefined} /> : <QuoteUnavailableMessage settings={unavailable} />}
    {sizing && <ManagedEmbedSize {...sizing} />}
  </main>;
}
