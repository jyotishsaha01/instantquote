"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, ChartNoAxesCombined, CodeXml, FileText, Inbox, LayoutDashboard, Layers3, LogOut, Plus, Settings as SettingsIcon, Sparkles, UserRound, UsersRound } from "lucide-react";
import { BrandIcon, Wordmark } from "../components/ui";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { AccountSettings, type AccountSettingsValues } from "./account-settings";
import { Builder } from "./builder";
import { Integration, Leads, Onboarding, Overview, Settings, Templates } from "./owner-views";
import { useWorkspace, useWorkspaceContext } from "./workspace";
import { WorkspaceConversionReport } from "./conversion-report";
import { QuotationEmailEditor } from "./quotation-email";
import { ManualQuotations } from "./manual-quotations";
import { Team } from "./workspace-team";

const links = [
  { id: "overview", path: "", label: "Overview", icon: LayoutDashboard },
  { id: "builder", path: "/builder", label: "Quote builder", icon: FileText },
  { id: "templates", path: "/templates", label: "Templates", icon: Layers3 },
  { id: "leads", path: "/leads", label: "Enquiries", icon: Inbox },
  { id: "integration", path: "/integration", label: "Website", icon: CodeXml },
] as const;

type WorkspaceChoice = { id: string; name: string };

function WorkspacePicker({ selected, choices }: { selected: string; choices: WorkspaceChoice[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function switchTo(id: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${id}/active`, { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.assign("/app");
    } catch {
      setError("Couldn’t switch workspaces.");
      setBusy(false);
    }
  }

  return <div className="workspace-picker">
    <label className="input-field"><span>Switch workspace</span>
      <select value={selected} disabled={busy} onChange={(event) => void switchTo(event.target.value)}>
        {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {error && <small role="alert">{error}</small>}
  </div>;
}

export default function OwnerShell({ section, industry, initialTab, canManageTeam, workspaceChoices = [], forms = [], selectedForm, enquiryCount, accountSettings }: {
  section: string; industry?: string; initialTab?: string; canManageTeam?: boolean; workspaceChoices?: WorkspaceChoice[];
  forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary; enquiryCount?: number; accountSettings?: AccountSettingsValues;
}) {
  const { draft } = useWorkspace();
  const { root, profile, canEditProfile } = useWorkspaceContext();
  const authenticated = root === "/app";
  return <div className="owner-shell">
    <aside className="owner-sidebar">
      <div className="sidebar-top"><Wordmark /><Link href={`${root}/onboarding`} className="sidebar-new"><Plus size={17} /> Guided setup</Link></div>
      <p className="sidebar-label">WORKSPACE</p>
      <nav aria-label="Workspace navigation">{links.map(({ path, id, label, icon: Icon }) =>
        <Link href={`${root}${path}`} className="sidebar-link" aria-current={section === id ? "page" : undefined} key={id}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></Link>
      )}
        {profile && canEditProfile && <Link className="sidebar-link" href="/app/quotations" aria-current={section === "quotations" ? "page" : undefined}><FileText size={18} /><span>Quotations</span></Link>}
        {profile && canEditProfile && <Link className="sidebar-link" href="/app/conversion" aria-current={section === "conversion" ? "page" : undefined}><ChartNoAxesCombined size={18} /><span>Conversion</span></Link>}
        {profile && <Link className="sidebar-link" href="/app/settings" aria-current={section === "settings" ? "page" : undefined}><SettingsIcon size={18} /><span>Business settings</span></Link>}
        {authenticated && <Link className="sidebar-link" href="/app/account" aria-current={section === "account" ? "page" : undefined}><UserRound size={18} /><span>My account</span></Link>}
        {canManageTeam && <Link className="sidebar-link" href="/app/team" aria-current={section === "team" ? "page" : undefined}><UsersRound size={18} /><span>Team</span></Link>}
      </nav>
      <div className="sidebar-bottom">
        {profile && workspaceChoices.length > 1 && <WorkspacePicker selected={profile.id} choices={workspaceChoices} />}
        <div className="sidebar-profile"><BrandIcon {...draft} /><div><strong>{draft.business.trim() || "Your business"}</strong><small>{authenticated ? "Development workspace" : "Local prototype"}</small></div></div>
      </div>
    </aside>
    <div className="owner-main"><header className="owner-topbar"><span><Sparkles size={15} /> {authenticated ? "Local development" : "Local prototype"}</span><div className="owner-header-actions">
        <Link className="text-link" href="/">Product home <ArrowUpRight size={15} /></Link>
        {authenticated && <form action="/auth/session" method="post"><input type="hidden" name="intent" value="logout" /><button type="submit" className="text-link"><LogOut size={15} /> Sign out</button></form>}
      </div></header>
      <main className="owner-content">
        {section === "onboarding" && <Onboarding key={industry} industry={industry} />}
        {section === "builder" && <Builder key={initialTab} initialTab={initialTab} forms={forms} selectedForm={selectedForm} />}
        {section === "overview" && <Overview enquiryCount={enquiryCount} liveCount={forms.filter((form) => form.publishedVersion !== null).length} />}
        {section === "leads" && <Leads />}
        {section === "quotations" && profile && canEditProfile && <ManualQuotations key={profile.id} profile={profile} />}
        {section === "integration" && <Integration forms={forms} selectedForm={selectedForm} />}
        {section === "templates" && <Templates />}
        {section === "quotation-emails" && profile && canEditProfile && <QuotationEmailEditor key={profile.id} profile={profile} />}
        {section === "conversion" && profile && canEditProfile && <WorkspaceConversionReport key={profile.id} profile={profile} />}
        {section === "account" && accountSettings && <AccountSettings {...accountSettings} />}
        {section === "settings" && <Settings />}
        {section === "team" && profile && canManageTeam && <Team key={profile.id} workspaceId={profile.id} />}
      </main>
    </div>
  </div>;
}
