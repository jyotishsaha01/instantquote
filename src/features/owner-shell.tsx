"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Suspense, useEffect, useRef, type ComponentProps } from "react";
import { ArrowUpRight, Bookmark, CalendarDays, ChartNoAxesCombined, CodeXml, FileText, Inbox, LayoutDashboard, Layers3, LogOut, Plus, Settings as SettingsIcon, Sparkles, UserRound, UsersRound, Wrench } from "lucide-react";
import { BrandIcon, Wordmark } from "../components/ui";
import type { QuoteFormSummary } from "../domain/quote-publication";
import { hasWorkspacePermission, type WorkspaceChoice, type WorkspaceRole } from "../domain/workspace-team";
import { AccountSettings, type AccountSettingsValues } from "./account-settings";
import { Builder } from "./builder";
import type { GeneratorSharing } from "../domain/generator-sharing";
import type { QuotationPopupPreview } from "../domain/quotation-popup";
import { DemoOverview, Integration, Leads, Onboarding, Settings, Templates } from "./owner-views";
import { GuidedSetup, type SetupProgress } from "./guided-setup";
import { WorkspaceDashboard } from "./workspace-dashboard";
import type { WorkspaceDashboardData } from "../server/workspace-dashboard";
import { useWorkspace, useWorkspaceContext } from "./workspace";
import { WorkspaceConversionReport } from "./conversion-report";
import { TransactionalEmailSettings } from "./transactional-email";
import { WorkspaceBookings } from "./workspace-bookings";
import { ManualQuotations } from "./manual-quotations";
import { Team } from "./workspace-team";
import { ServiceLibrary } from "./service-library";
import { PrivateTemplateLibrary } from "./private-template-library";
import { ProductHelp } from "./product-catalogue";
import { WorkspaceManagement, WorkspacePicker, type WorkspaceManagementValues } from "./workspace-management";

const PricingStudio = dynamic(() => import("./pricing-studio").then((module) => module.PricingStudio));

const links = [
  { id: "overview", path: "", label: "Overview", icon: LayoutDashboard },
  { id: "builder", path: "/builder", label: "Quote builder", icon: FileText },
  { id: "templates", path: "/templates", label: "Templates", icon: Layers3 },
  { id: "leads", path: "/leads", label: "Enquiries", icon: Inbox },
  { id: "integration", path: "/integration", label: "Website", icon: CodeXml },
] as const;

export default function OwnerShell({ section, industry, initialTab, role, workspaceChoices = [], forms = [], selectedForm, dashboard, integrationPreview, integrationShare,
  setupProgress = null, setupPreferenceKey = "", guideForm, setupCheck, setupUnavailable, setupCheckUnavailable, onboardingFormId, accountSettings, management, editingTemplate, startCustom, canUseStudio, canSendEmail, showFounderStudio, studioForm, restoredDraft, restoreBackup }: {
  section: string; industry?: string; initialTab?: string; role?: WorkspaceRole; workspaceChoices?: WorkspaceChoice[];
  forms?: QuoteFormSummary[]; selectedForm?: QuoteFormSummary; dashboard?: Promise<WorkspaceDashboardData>; integrationPreview?: QuotationPopupPreview; integrationShare?: GeneratorSharing; setupProgress?: SetupProgress | null;
  setupPreferenceKey?: string; guideForm?: QuoteFormSummary; setupCheck?: ComponentProps<typeof GuidedSetup>["check"];
  setupUnavailable?: boolean; setupCheckUnavailable?: boolean; onboardingFormId?: string;
  canUseStudio?: boolean; canSendEmail?: boolean; showFounderStudio?: boolean; studioForm?: string; restoredDraft?: boolean; restoreBackup?: string; editingTemplate?: { name: string; archived: boolean }; startCustom?: boolean; accountSettings?: AccountSettingsValues; management?: WorkspaceManagementValues;
}) {
  const { draft } = useWorkspace();
  const { root, profile, prepareDraftExit } = useWorkspaceContext();
  const authenticated = root === "/app";
  const identity = profile ? { logo: profile.logoUrl, business: profile.name, color: profile.color }
    : authenticated ? { logo: "", business: "Your business", color: "#225642" } : draft;
  const canManageForms = Boolean(role && hasWorkspacePermission(role, "manageForms"));
  const manualDraftGuard = useRef<(() => Promise<boolean>) | undefined>(undefined);
  const canExport = Boolean(role && hasWorkspacePermission(role, "exportWorkspaceData"));
  const canDelete = Boolean(role && hasWorkspacePermission(role, "deleteQuotationDraft"));
  const canManageTeam = role && hasWorkspacePermission(role, "manageTeam");
  const canManageQuotations = role && hasWorkspacePermission(role, "manageQuotations");
  const canPrepareQuotations = role && hasWorkspacePermission(role, "prepareQuotations");
  const canViewAnalytics = role && hasWorkspacePermission(role, "viewAnalytics");
  useEffect(() => {
    if (!authenticated) return;
    function revalidateRestoredPage(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", revalidateRestoredPage);
    return () => window.removeEventListener("pageshow", revalidateRestoredPage);
  }, [authenticated]);
  return <div className="owner-shell">
    <aside className="owner-sidebar">
      <div className="sidebar-top"><Wordmark />{(!authenticated || !profile || canManageForms) &&
        <Link href={`${root}/onboarding`} className="sidebar-new" aria-current={section === "onboarding" ? "page" : undefined}><Plus size={17} /> Guided setup</Link>}</div>
      {authenticated && <WorkspacePicker choices={workspaceChoices} beforeSwitch={() => manualDraftGuard.current?.()} />}
      <p className="sidebar-label">WORKSPACE</p>
      <nav aria-label="Workspace navigation">{(!authenticated || profile) && links.map(({ path, id, label, icon: Icon }) =>
        <Link href={`${root}${path}`} className="sidebar-link" aria-current={section === id ? "page" : undefined} key={id}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></Link>
      )}
        {profile && canManageForms && <Link className="sidebar-link" href="/app/private-templates" aria-current={section === "private-templates" || editingTemplate ? "page" : undefined}><Bookmark size={18} /><span>Private templates</span></Link>}
        {profile && canManageForms && <Link className="sidebar-link" href="/app/service-library" aria-current={section === "service-library" ? "page" : undefined}><Wrench size={18} /><span>Services and packages</span></Link>}
        {profile && canPrepareQuotations && <Link className="sidebar-link" href="/app/quotations" aria-current={section === "quotations" ? "page" : undefined}><FileText size={18} /><span>Quotations</span></Link>}
        {profile && canManageQuotations && <Link className="sidebar-link" href="/app/bookings" aria-current={section === "bookings" ? "page" : undefined}><CalendarDays size={18} /><span>Booking requests</span></Link>}
        {profile && canViewAnalytics && <Link className="sidebar-link" href="/app/conversion" aria-current={section === "conversion" ? "page" : undefined}><ChartNoAxesCombined size={18} /><span>Business performance</span></Link>}
        {profile && <Link className="sidebar-link" href="/app/settings" aria-current={section === "settings" ? "page" : undefined}><SettingsIcon size={18} /><span>Business settings</span></Link>}
        {authenticated && <Link className="sidebar-link" href="/app/account" aria-current={section === "account" ? "page" : undefined}><UserRound size={18} /><span>My account</span></Link>}
        {showFounderStudio && <Link className="sidebar-link" href="/app/founder"><Sparkles size={18} /><span>Founder Studio</span></Link>}
        {canManageTeam && <Link className="sidebar-link" href="/app/team" aria-current={section === "team" ? "page" : undefined}><UsersRound size={18} /><span>Team</span></Link>}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-profile"><BrandIcon {...identity} /><div><strong>{identity.business.trim() || "Your business"}</strong><small>{authenticated ? "Development workspace" : "Local prototype"}</small></div></div>
      </div>
    </aside>
    <div className="owner-main"><header className="owner-topbar"><span><Sparkles size={15} /> {authenticated ? "Local development" : "Local prototype"}</span><div className="owner-header-actions">
        <Link className="text-link" href="/">Product home <ArrowUpRight size={15} /></Link>
        {authenticated && <form action="/auth/session" method="post" onSubmit={async (event) => {
          if (!prepareDraftExit) return;
          event.preventDefault();
          const form = event.currentTarget;
          if (await prepareDraftExit() || window.confirm("Sign out and leave without saving your latest edits?")) form.submit();
        }}><input type="hidden" name="intent" value="logout" /><button type="submit" className="text-link"><LogOut size={15} /> Sign out</button></form>}
      </div></header>
      <main className="owner-content">
        {section === "onboarding" && (setupUnavailable
          ? <div className="notice error-notice" role="alert">Guided setup couldn’t be loaded. <a className="text-link" href="/app/onboarding">Try again</a>.</div>
          : guideForm ? <>
            {setupCheckUnavailable && <p className="notice" role="status">This check isn’t available for the current form version. Follow the steps below.</p>}
            <GuidedSetup form={guideForm} progress={setupProgress} check={setupCheck} />
          </> : <Onboarding key={industry} industry={industry} formId={onboardingFormId} />)}
        {section === "builder" && <ProductHelp context="builder" />}
        {section === "builder" && <Builder key={startCustom ? "custom" : initialTab} initialTab={initialTab} startCustom={startCustom} forms={forms} selectedForm={selectedForm} editingTemplate={editingTemplate} canUseStudio={canUseStudio} restoredDraft={restoredDraft} restoreBackup={restoreBackup} />}
        {section === "pricing-studio" && profile && canUseStudio && <PricingStudio key={profile.id} workspace={profile.id} initialForm={studioForm} />}
        {section === "overview" && (authenticated ? profile && dashboard &&
          <Suspense fallback={<p className="notice" role="status">Loading dashboard…</p>}>
            <WorkspaceDashboard profile={profile} data={dashboard} canManageForms={canManageForms} forms={forms} setup={setupProgress} preferenceKey={setupPreferenceKey} />
          </Suspense>
          : <DemoOverview />)}
        {section === "leads" && <Leads canManageEnquiries={role && hasWorkspacePermission(role, "manageEnquiries")} canExport={canExport} />}
        {section === "quotations" && profile && canPrepareQuotations && <ManualQuotations key={profile.id} profile={profile} canIssue={Boolean(canManageQuotations)} canExport={canExport} canDelete={canDelete} canSendEmail={canSendEmail} switchGuard={manualDraftGuard} />}
        {section === "bookings" && profile && canManageQuotations && <WorkspaceBookings key={profile.id} profile={profile} />}
        {section === "integration" && <Integration forms={forms} selectedForm={selectedForm} preview={integrationPreview} share={integrationShare} />}
        {section === "templates" && <Templates />}
        {section === "private-templates" && profile && canManageForms && <PrivateTemplateLibrary key={profile.id} workspaceId={profile.id} workspaces={workspaceChoices} />}
        {section === "service-library" && profile && canManageForms && <ServiceLibrary key={profile.id} profile={profile} forms={forms}
          workspaces={workspaceChoices} owner={role === "owner"} />}
        {section === "quotation-emails" && profile && role && hasWorkspacePermission(role, "manageAutomation") && <TransactionalEmailSettings key={profile.id} profile={profile} paid={Boolean(canSendEmail)} />}
        {section === "conversion" && profile && canViewAnalytics && <WorkspaceConversionReport key={profile.id} profile={profile} />}
        {section === "account" && accountSettings && <AccountSettings {...accountSettings} />}
        {section === "workspaces" && management && <WorkspaceManagement {...management} />}
        {section === "settings" && <Settings />}
        {section === "team" && profile && canManageTeam && <Team key={profile.id} workspaceId={profile.id} timeSettings={profile} />}
      </main>
    </div>
  </div>;
}
