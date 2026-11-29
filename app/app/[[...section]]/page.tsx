import { notFound, redirect } from "next/navigation";
import { hasWorkspacePermission, type WorkspacePermission, type WorkspaceTeam } from "../../../src/domain/workspace-team";
import { personalName } from "../../../src/server/auth";
import OwnerShell from "../../../src/features/owner-shell";
import PublicQuote from "../../../src/features/public-quote";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";
import { builderPricingAccess } from "../../../src/server/pricing-entitlements";
import { readQuoteDraft } from "../../../src/server/quote-drafts";
import { quoteSetupProgress } from "../../../src/domain/quote-setup";
import { quoteFromSavedDraft, readQuoteSetupChecks } from "../../../src/server/quote-setup";
import { readWorkspaceDashboard } from "../../../src/server/workspace-dashboard";
import { quoteForms, readPublishedQuote } from "../../../src/server/quote-publications";
import { currentAccount, initialWorkspace } from "../../../src/server/workspaces";

const protectedSections: Partial<Record<string, WorkspacePermission>> = {
  quotations: "prepareQuotations", conversion: "viewAnalytics", "quotation-emails": "manageAutomation", team: "manageTeam",
};

export default async function Page(props: OwnerRoute) {
  const route = await ownerRoute(props, true);
  if (!process.env.SUPABASE_URL) redirect("/login?notice=setup");
  const account = await currentAccount();
  if (!account) {
    const query = new URLSearchParams();
    if (route.industry) query.set("industry", route.industry);
    if (route.tab) query.set("tab", route.tab);
    if (route.form) query.set("form", route.form);
    if (route.setup) query.set("setup", route.setup);
    const destination = ["/app", ...route.section].join("/") + (query.size ? `?${query}` : "");
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const workspace = await initialWorkspace(account);
  const profile = workspace?.profile ?? null;
  if (!profile && !["onboarding", "account", "workspaces"].includes(route.active)) redirect("/app/onboarding");
  const permission = protectedSections[route.active];
  if (permission && (!workspace || !hasWorkspacePermission(workspace.role, permission))) notFound();
  const canManageForms = Boolean(workspace && hasWorkspacePermission(workspace.role, "manageForms"));
  if (route.active === "onboarding" && profile && !canManageForms) notFound();
  const isOverview = route.active === "overview";
  const isOnboarding = route.active === "onboarding";
  const tracksDraft = route.active === "builder" || (canManageForms && (isOverview || isOnboarding));
  const tracksForms = route.active === "builder" || route.active === "integration" || (canManageForms && (isOverview || isOnboarding));
  const dashboard = profile && isOverview ? readWorkspaceDashboard(account.supabase, profile.id) : undefined;
  const formResult = profile && tracksForms ? await quoteForms(account.supabase, profile.id).catch((error: unknown) => {
    if (!isOverview && !isOnboarding) throw error;
    return null;
  }) : [];
  const forms = formResult ?? [];
  const selectable = route.active === "integration" ? forms.filter((form) => form.publishedVersion !== null) : forms;
  if (formResult && tracksForms && route.form && !selectable.some((form) => form.id === route.form)) notFound();
  const selected = selectable.find((form) => form.id === route.form)
    ?? ((isOnboarding || isOverview) && !route.industry ? selectable.find((form) => form.publishedVersion !== null) : undefined)
    ?? selectable.find((form) => form.id === profile?.id) ?? selectable[0];
  const formId = isOnboarding && route.industry && !route.form ? profile?.id : selected?.id ?? profile?.id;
  const [result, checks, pricing] = await Promise.all([
    profile && tracksDraft ? readQuoteDraft(account.supabase, profile.id, formId)
      .then((record) => ({ record, failed: false })).catch(() => ({ record: null, failed: true })) : undefined,
    profile && formId && selected && canManageForms && (isOverview || isOnboarding)
      ? readQuoteSetupChecks(account.supabase, profile.id, formId).catch(() => null) : {},
    profile && canManageForms && route.active === "builder"
      ? builderPricingAccess(profile.id, account).catch(() => ({ allowed: [], compositions: false, templates: [], premium: false, authorConditions: false }))
      : undefined,
  ]);
  const progress = canManageForms && formResult && !result?.failed && checks
    ? quoteSetupProgress(result?.record?.revision ?? 0, selected?.publishedVersion ?? null, checks) : null;
  const guideForm = isOnboarding && !route.industry ? selected : undefined;
  let setupCheck;
  if (guideForm && profile && route.setup === "pricing" && result?.record) {
    setupCheck = { workspaceId: profile.id, action: route.setup, version: result.record.revision, quote: quoteFromSavedDraft(result.record, profile) } as const;
  } else if (guideForm && profile && route.setup === "enquiry" && guideForm.publishedVersion) {
    const publication = await readPublishedQuote(guideForm.slug).catch(() => null);
    if (publication?.version === guideForm.publishedVersion) {
      setupCheck = { workspaceId: profile.id, action: route.setup, version: publication.version, quote: publication.quote } as const;
    }
  }
  const management = route.active === "workspaces" ? await Promise.all([
    account.supabase.rpc("can_create_workspace"),
    workspace?.canManageTeam && profile ? account.supabase.rpc("workspace_team", { p_workspace_id: profile.id }) : null,
  ]).then(([creation, team]) => {
    if (creation.error || team?.error) throw creation.error ?? team?.error;
    return {
      canCreate: creation.data === true, role: workspace?.role,
      otherMembers: (team?.data as WorkspaceTeam | null | undefined)?.members.filter((member) => !member.isSelf) ?? [],
    };
  }) : undefined;
  const scope = profile?.id ?? `pending-${account.user.id}`;
  return <WorkspaceProvider key={`${account.user.id}:${scope}:${tracksDraft}:${formId ?? ""}`} root="/app" profile={profile}
    canEditProfile={workspace?.canEditProfile ?? true} scope={scope} pricingAccess={pricing} initialDraft={result?.record} draftLoadFailed={result?.failed} formId={formId}>
    {route.publicDemo ? <PublicQuote slug={route.section[1]} embed={route.active === "embed"} /> :
      <OwnerShell section={route.active} industry={route.industry} initialTab={route.tab}
        accountSettings={route.active === "account" ? {
          name: personalName(account.user.user_metadata?.display_name) ?? "", email: account.user.email ?? "", notice: route.notice,
        } : undefined}
        role={workspace?.role} workspaceChoices={workspace?.choices} forms={forms} selectedForm={selected}
        dashboard={dashboard} setupProgress={progress} setupPreferenceKey={`instantquote.setup.${account.user.id}.${scope}`}
        guideForm={guideForm} setupCheck={setupCheck} setupCheckUnavailable={Boolean(guideForm && route.setup && !setupCheck)}
        setupUnavailable={isOnboarding && formResult === null} onboardingFormId={route.form} management={management} />}
  </WorkspaceProvider>;
}
