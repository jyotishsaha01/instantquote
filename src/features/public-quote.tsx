"use client";

import Link from "next/link";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { Wordmark } from "../components/ui";
import { QuoteForm } from "./quote-form";
import { PublishedQuote } from "./published-quote";
import { useWorkspace, useWorkspaceContext } from "./workspace";
import { applyBusiness } from "../domain/business-profile";

export default function PublicQuote({ slug, embed = false, hostedFallback = false }: { slug: string; embed?: boolean; hostedFallback?: boolean }) {
  const { publications } = useWorkspace();
  const { root, profile, store: { addLead } } = useWorkspaceContext();
  const published = Object.hasOwn(publications, slug) ? publications[slug] : undefined;
  if (hostedFallback && !published) return <PublishedQuote slug={slug} publication={null} />;
  return <main className={embed ? "public-embed" : "public-page"}>
    {!embed && <div className="public-header"><Wordmark /><Link href={`${root}/integration`} className="text-link"><ArrowLeft size={16} /> Workspace</Link></div>}
    {published ? <QuoteForm key={published.date} quote={profile ? applyBusiness(published.quote, profile) : published.quote} onEnquiry={(enquiry) => addLead({
      ...enquiry, currency: published.quote.currency, service: published.quote.title,
    })} /> :
    <div className="panel public-empty"><FileQuestion size={32} /><h1>Quote unavailable</h1><p>Publish a local quote from this browser to open it here.</p>
      {!embed && <Link href={`${root}/builder`} className="button button-primary">Open quote builder</Link>}
    </div>}
  </main>;
}
