"use client";

import Link from "next/link";
import { ArrowUpRight, CodeXml, FileText, Inbox, LayoutDashboard, Layers3, LogOut, Plus, Settings as SettingsIcon, Sparkles } from "lucide-react";
import { BrandIcon, Wordmark } from "../components/ui";
import { Builder } from "./builder";
import { Integration, Leads, Onboarding, Overview, Settings, Templates } from "./owner-views";
import { useWorkspace, useWorkspaceContext } from "./workspace";

const links = [
  { id: "overview", path: "", label: "Overview", icon: LayoutDashboard },
  { id: "builder", path: "/builder", label: "Quote builder", icon: FileText },
  { id: "templates", path: "/templates", label: "Templates", icon: Layers3 },
  { id: "leads", path: "/leads", label: "Enquiries", icon: Inbox },
  { id: "integration", path: "/integration", label: "Website", icon: CodeXml },
] as const;

export default function OwnerShell({ section, industry, initialTab }: { section: string; industry?: string; initialTab?: string }) {
  const { draft } = useWorkspace();
  const { root, profile } = useWorkspaceContext();
  const authenticated = root === "/app";
  return <div className="owner-shell">
    <aside className="owner-sidebar">
      <div className="sidebar-top"><Wordmark /><Link href={`${root}/onboarding`} className="sidebar-new"><Plus size={17} /> Guided setup</Link></div>
      <p className="sidebar-label">WORKSPACE</p>
      <nav aria-label="Workspace navigation">{links.map(({ path, id, label, icon: Icon }) =>
        <Link href={`${root}${path}`} className="sidebar-link" aria-current={section === id ? "page" : undefined} key={id}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></Link>
      )}
        {profile && <Link className="sidebar-link" href="/app/settings" aria-current={section === "settings" ? "page" : undefined}><SettingsIcon size={18} /><span>Business settings</span></Link>}
      </nav>
      <div className="sidebar-bottom"><div className="sidebar-profile"><BrandIcon {...draft} /><div><strong>{draft.business.trim() || "Your business"}</strong><small>{authenticated ? "Development workspace" : "Local prototype"}</small></div></div></div>
    </aside>
    <div className="owner-main"><header className="owner-topbar"><span><Sparkles size={15} /> {authenticated ? "Local development" : "Local prototype"}</span><div className="owner-header-actions">
        <Link className="text-link" href="/">Product home <ArrowUpRight size={15} /></Link>
        {authenticated && <form action="/auth/session" method="post"><input type="hidden" name="intent" value="logout" /><button type="submit" className="text-link"><LogOut size={15} /> Sign out</button></form>}
      </div></header>
      <main className="owner-content">
        {authenticated && !["onboarding", "settings"].includes(section) && <p className="simulation-note">Quotes and enquiries are simulated with fictional data in this browser.</p>}
        {section === "onboarding" && <Onboarding key={industry} industry={industry} />}
        {section === "builder" && <Builder key={initialTab} initialTab={initialTab} />}
        {section === "overview" && <Overview />}
        {section === "leads" && <Leads />}
        {section === "integration" && <Integration />}
        {section === "templates" && <Templates />}
        {section === "settings" && <Settings />}
      </main>
    </div>
  </div>;
}
