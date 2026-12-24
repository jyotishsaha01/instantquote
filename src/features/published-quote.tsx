import { Wordmark } from "../components/ui";
import type { PublicQuote, QuoteUnavailable } from "../domain/quote-publication";
import { QuoteUnavailableMessage } from "./quote-unavailable";
import { ManagedPopupFrame } from "./managed-popup-frame";
import { ManagedEmbedSize } from "./managed-embed-size";
import { QuoteForm } from "./quote-form";

export function PublishedQuote({ slug, publication, unavailable, attribution, embed = false, sizing, placementPreview = false, popup = false, popupPreview = false, popupFrame }: { slug: string; publication: PublicQuote | null; unavailable?: QuoteUnavailable; attribution?: string; embed?: boolean; sizing?: { parent: string; instance: string }; placementPreview?: boolean; popup?: boolean; popupPreview?: boolean; popupFrame?: { parent: string; instance: string } }) {
  return <main className={embed ? "public-embed" : "public-page"} data-published-version={publication?.version} data-popup={popup || undefined}>
    {!embed && <div className="public-header"><Wordmark prefetch={false} /></div>}
    {publication ? <QuoteForm key={publication.version} quote={publication.quote} publication={{ slug, version: publication.version, embed, attribution, source: popup ? "popup" : embed ? "inline" : "hosted" }}
      popup={popup} preview={popupPreview} customerTest={placementPreview ? { mode: "inspect" } : undefined} /> : <QuoteUnavailableMessage settings={unavailable} />}
    {sizing && <ManagedEmbedSize {...sizing} />}
    {popupFrame && <ManagedPopupFrame {...popupFrame} available={Boolean(publication)} />}
  </main>;
}
