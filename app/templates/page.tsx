import { catalogueView } from "../../src/server/product-catalogue";
import { ProductCatalogue } from "../../src/features/product-catalogue";
import Link from "next/link";
import { Wordmark } from "../../src/components/ui";
import { TemplateGallery } from "../../src/features/template-gallery";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  return <main className="sample-shell template-gallery-shell">
    <header className="sample-nav"><Wordmark prefetch={false} /><Link className="text-link" prefetch={false} href="/app">Open workspace</Link></header>
    <div className="sample-intro"><h1>Quotation templates</h1><p>Try a working sample for your industry before choosing a starting point.</p></div>
    <ProductCatalogue value={await catalogueView()}><TemplateGallery /></ProductCatalogue>
  </main>;
}
