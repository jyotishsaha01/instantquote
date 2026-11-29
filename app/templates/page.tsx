import Link from "next/link";
import { Wordmark } from "../../src/components/ui";
import { TemplateGallery } from "../../src/features/template-gallery";

export default function TemplatesPage() {
  return <main className="sample-shell template-gallery-shell">
    <header className="sample-nav"><Wordmark /><Link className="text-link" href="/app">Open workspace</Link></header>
    <div className="sample-intro"><h1>Quotation templates</h1><p>Try a working sample for your industry before choosing a starting point.</p></div>
    <TemplateGallery />
  </main>;
}
