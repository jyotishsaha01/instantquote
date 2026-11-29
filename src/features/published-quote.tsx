import { FileQuestion } from "lucide-react";
import { Wordmark } from "../components/ui";
import type { PublicQuote } from "../domain/quote-publication";
import { QuoteForm } from "./quote-form";

export function PublishedQuote({ slug, publication, embed = false }: { slug: string; publication: PublicQuote | null; embed?: boolean }) {
  return <main className={embed ? "public-embed" : "public-page"}>
    {!embed && <div className="public-header"><Wordmark /></div>}
    {publication ? <QuoteForm key={publication.version} quote={publication.quote} publication={{ slug, version: publication.version, embed }} /> : <div className="panel public-empty">
      <FileQuestion size={32} /><h1>Quote unavailable</h1><p>Ask the business for its current quotation link.</p>
    </div>}
  </main>;
}
