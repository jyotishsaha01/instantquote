"use client";

import Link from "next/link";
import { ArrowUpRight, CodeXml, FileText, Inbox, LayoutDashboard, Layers3, Plus, Sparkles } from "lucide-react";
import { BrandIcon, Wordmark } from "../components/ui";
import { Builder } from "./builder";
import { Integration, Leads, Onboarding, Overview, Templates } from "./owner-views";
import { useWorkspace } from "./workspace";

const links = [
  { id: "overview", href: "/app", label: "Overview", icon: LayoutDashboard },
  { id: "builder", href: "/app/builder", label: "Quote builder", icon: FileText },
  { id: "templates", href: "/app/templates", label: "Templates", icon: Layers3 },
  { id: "leads", href: "/app/leads", label: "Enquiries", icon: Inbox },
  { id: "integration", href: "/app/integration", label: "Website", icon: CodeXml },
] as const;

export default function OwnerShell({ section, industry, initialTab }: { section: string; industry?: string; initialTab?: string }) {
  const { draft } = useWorkspace();
  return <div className="owner-shell">
    <aside className="owner-sidebar">
      <div className="sidebar-top"><Wordmark /><Link href="/app/onboarding" className="sidebar-new"><Plus size={17} /> Guided setup</Link></div>
      <p className="sidebar-label">WORKSPACE</p>
      <nav aria-label="Workspace navigation">{links.map(({ href, id, label, icon: Icon }) =>
        <Link href={href} className="sidebar-link" aria-current={section === id ? "page" : undefined} key={id}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></Link>
      )}</nav>
      <div className="sidebar-bottom"><div className="sidebar-profile"><BrandIcon {...draft} /><div><strong>{draft.business.trim() || "Your business"}</strong><small>Local workspace</small></div></div></div>
    </aside>
    <div className="owner-main"><header className="owner-topbar"><span><Sparkles size={15} /> Local prototype</span><Link className="text-link" href="/">Product home <ArrowUpRight size={15} /></Link></header>
      <main className="owner-content">
        {section === "onboarding" && <Onboarding key={industry} industry={industry} />}
        {section === "builder" && <Builder key={initialTab} initialTab={initialTab} />}
        {section === "overview" && <Overview />}
        {section === "leads" && <Leads />}
        {section === "integration" && <Integration />}
        {section === "templates" && <Templates />}
      </main>
    </div>
  </div>;
}
