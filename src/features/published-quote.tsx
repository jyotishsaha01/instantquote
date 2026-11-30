import { Wordmark } from "../components/ui";
import type { PublicQuote, QuoteUnavailable } from "../domain/quote-publication";
import { QuoteUnavailableMessage } from "./quote-unavailable";
import { QuoteForm } from "./quote-form";

export function PublishedQuote({ slug, publication, unavailable, embed = false }: { slug: string; publication: PublicQuote | null; unavailable?: QuoteUnavailable; embed?: boolean }) {
  return <main className={embed ? "public-embed" : "public-page"}>
    {!embed && <div className="public-header"><Wordmark /></div>}
    {publication ? <QuoteForm key={publication.version} quote={publication.quote} publication={{ slug, version: publication.version, embed }} /> : <QuoteUnavailableMessage settings={unavailable} />}
  </main>;
}
