import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, CirclePlay, CodeXml, Paintbrush, Zap } from "lucide-react";
import { TemplateCards, Wordmark } from "../src/components/ui";
import LandingExample from "../src/features/landing-example";

export default function Home() {
  return <>
    <header className="site-header"><div className="site-wrap site-nav">
      <Wordmark />
      <nav aria-label="Main navigation"><a href="#templates">Templates</a><a href="#how-it-works">How it works</a></nav>
      <div className="site-account-actions">
        <Link className="button button-quiet header-action" href="/login">Sign in</Link>
        <Link className="button button-primary header-action" href="/signup">Create account</Link>
      </div>
    </div></header>
    <main>
      <section className="site-wrap hero">
        <div className="hero-copy">
          <span className="eyebrow"><span /> BUILT FOR SERVICE BUSINESSES</span>
          <h1>Turn quick quotes<br className="hero-break" /> into <em>booked work.</em></h1>
          <p>Give customers an instant estimate, capture the enquiry, and follow up from one workspace. Your brand. Your prices.</p>
          <div className="hero-actions">
            <Link className="button button-primary button-large" href="/sample">Try a sample quote <ArrowRight size={18} /></Link>
            <Link className="button button-quiet button-large" href="/demo"><CirclePlay size={19} /> Explore the demo</Link>
          </div>
          <div className="hero-promise"><Check size={15} /> No code required <span /> <Check size={15} /> Work with sample data</div>
        </div>
        <div className="hero-scene">
          <Image fill preload src="/service-owner.webp" alt="A service business owner holding a tablet" sizes="(max-width: 760px) 100vw, 48vw" />
          <LandingExample />
          <div className="hero-scene-caption"><span /> Live example</div>
        </div>
      </section>
      <section className="template-section" id="templates"><div className="site-wrap">
        <div className="section-heading"><div><span className="eyebrow"><span /> INDUSTRY TEMPLATES</span><h2>Start with what you do best.</h2></div><Link className="text-link" href="/templates">Explore templates <ArrowRight size={16} /></Link></div>
        <TemplateCards destination="/sample" />
      </div></section>
      <section className="site-wrap how-section" id="how-it-works">
        <div className="section-heading"><div><span className="eyebrow"><span /> HOW IT WORKS</span><h2>From pricing to enquiry in three steps.</h2></div></div>
        <div className="how-grid">
          <article><Paintbrush size={23} /><h3>Make it yours</h3><p>Pick a template, add your logo, and set the prices your business charges.</p></article>
          <article><CodeXml size={23} /><h3>Publish and share</h3><p>Open a hosted quote page or copy one line of embed code for your site.</p></article>
          <article><Zap size={23} /><h3>See the next enquiry</h3><p>Walk through the customer’s estimate and see the simulated lead in your workspace.</p></article>
        </div>
      </section>
    </main>
    <footer className="site-footer"><div className="site-wrap"><Wordmark /><span>Interactive local prototype</span><div className="site-account-actions"><Link href="/app">Open workspace</Link><Link href="/app/onboarding">Start setup <ArrowRight size={15} /></Link></div></div></footer>
  </>;
}
