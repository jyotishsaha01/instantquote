import { paidEmailAllowed } from "../../../src/server/transactional-email-jobs";
import { generatorShareUrl } from "../../../src/domain/generator-sharing";
import { templateFor } from "../../../src/domain/templates";
import { appOrigin, privilegedSupabase } from "../../../src/server/supabase";
import { brandPresentation, resolveBrandTheme } from "../../../src/domain/branding";
import { eleanorLucasDesign } from "../../../src/domain/industry-configs/wedding-photography";
import { isTemplatePhoto, studioArtwork } from "../../../src/domain/template-design";
import type { QuotationPopupPreview } from "../../../src/domain/quotation-popup";
import { catalogueView } from "../../../src/server/product-catalogue";
import { ProductCatalogue } from "../../../src/features/product-catalogue";
import { notFound, redirect } from "next/navigation";
import { hasWorkspacePermission, type WorkspacePermission, type WorkspaceTeam } from "../../../src/domain/workspace-team";
import { personalName } from "../../../src/server/auth";
import OwnerShell from "../../../src/features/owner-shell";
import PublicQuote from "../../../src/features/public-quote";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";
import { builderPricingAccess } from "../../../src/server/pricing-entitlements";
import { pricingStudioAccess } from "../../../src/server/pricing-studio";
import { draftRecoverySeal } from "../../../src/server/draft-recovery";
import { readQuoteDraft } from "../../../src/server/quote-drafts";
import { quoteSetupProgress } from "../../../src/domain/quote-setup";
import { quoteFromSavedDraft, readQuoteSetupChecks } from "../../../src/server/quote-setup";
import { readWorkspaceDashboard } from "../../../src/server/workspace-dashboard";
import { quoteForms, readPublishedQuote } from "../../../src/server/quote-publications";
import { readPrivateTemplate } from "../../../src/server/private-templates";
import { currentAccount, initialWorkspace, workspaceAccess } from "../../../src/server/workspaces";

const protectedSections: Partial<Record<string, WorkspacePermission>> = {
  "pricing-studio": "manageForms", "private-templates": "manageForms", "service-library": "manageForms", quotations: "prepareQuotations", bookings: "manageQuotations", conversion: "viewAnalytics", "quotation-emails": "manageAutomation", team: "manageTeam",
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
    if (route.template) query.set("template", route.template);
    if (route.startCustom) query.set("new", "custom");
    if (route.setup) query.set("setup", route.setup);
    if (route.share) query.set("share", "1");
    if (route.health) query.set("health", "1");
    if (route.connection && route.website) {
      query.set("connect", route.connection);
      query.set("site", route.website);
    }
    const destination = ["/app", ...route.section].join("/") + (query.size ? `?${query}` : "");
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const workspace = await initialWorkspace(account);
  const profile = workspace?.profile ?? null;
  if (!profile && !["onboarding", "account", "workspaces"].includes(route.active)) redirect("/app/onboarding");
  const permission = protectedSections[route.active];
  if (permission && (!workspace || !hasWorkspacePermission(workspace.role, permission))) notFound();
  const canManageForms = Boolean(workspace && hasWorkspacePermission(workspace.role, "manageForms"));
  const canUseStudio = Boolean(profile && canManageForms && ["builder", "pricing-studio"].includes(route.active)
    && await pricingStudioAccess(profile.id, account).catch(() => null));
  if (route.active === "pricing-studio" && !canUseStudio) notFound();
  if (route.active === "onboarding" && profile && !canManageForms) notFound();
  if (route.startCustom && !canManageForms) notFound();
  const templateAccess = route.template && profile && canManageForms ? await workspaceAccess(profile.id, "manageForms") : null;
  const editingTemplate = route.template && templateAccess?.status === 200 ? await readPrivateTemplate(templateAccess, route.template) : null;
  if (route.template && !editingTemplate) notFound();
  const canSendEmail = Boolean(profile && workspace && hasWorkspacePermission(workspace.role, "manageAutomation")
    && ["quotations","quotation-emails"].includes(route.active) && await paidEmailAllowed(privilegedSupabase(),profile.id).catch(() => false));
  const isOverview = route.active === "overview";
  const isOnboarding = route.active === "onboarding";
  const tracksDraft = (route.active === "builder" && !editingTemplate) || (canManageForms && (isOverview || isOnboarding));
  const tracksForms = (route.active === "builder" && !editingTemplate) || route.active === "integration" || route.active === "service-library" || (canManageForms && (isOverview || isOnboarding));
  const dashboard = profile && isOverview ? readWorkspaceDashboard(account.supabase, profile.id) : undefined;
  const formResult = profile && tracksForms ? await quoteForms(account.supabase, profile.id).catch((error: unknown) => {
    if (!isOverview && !isOnboarding) throw error;
    return null;
  }) : [];
  const forms = formResult ?? [];
  const selectable = route.active === "integration" ? forms.filter((form) => form.lastVersion > 0) : forms;
  if (formResult && tracksForms && route.form && !selectable.some((form) => form.id === route.form)) notFound();
  const selected = selectable.find((form) => form.id === route.form)
    ?? ((isOnboarding || isOverview || route.active === "integration") && !route.industry ? selectable.find((form) => form.publishedVersion !== null) : undefined)
    ?? selectable.find((form) => form.id === profile?.id) ?? selectable[0];
  const formId = isOnboarding && route.industry && !route.form ? profile?.id : selected?.id ?? profile?.id;
  const [result, checks, pricing] = await Promise.all([
    profile && tracksDraft ? readQuoteDraft(account.supabase, profile.id, formId)
      .then((record) => ({ record, failed: false })).catch(() => ({ record: null, failed: true })) : undefined,
    profile && formId && selected && canManageForms && (isOverview || isOnboarding)
      ? readQuoteSetupChecks(account.supabase, profile.id, formId).catch(() => null) : {},
    profile && canManageForms && (route.active === "builder" || route.active === "service-library")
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
  const integrationQuote = route.active === "integration" && selected?.publishedVersion
    ? (await readPublishedQuote(selected.slug).catch(() => null))?.quote : undefined;
  let integrationPreview: QuotationPopupPreview | undefined;
  if (integrationQuote && canManageForms) {
    const brand = resolveBrandTheme(integrationQuote.color, integrationQuote.branding);
    const style = brandPresentation(brand);
    const artwork = integrationQuote.design?.artwork;
    const photo = artwork && isTemplatePhoto(artwork)
      ? studioArtwork(artwork) ? [`/api/catalogue-artwork/${artwork}/small`, `/api/catalogue-artwork/${artwork}/cover`]
        : [`/templates/${artwork}-small.webp`, `/templates/${artwork}.webp`]
      : [];
    integrationPreview = {
      business: integrationQuote.business, title: integrationQuote.title, color: brand.primary,
      background: brand.background, ink: style["--brand-text"], description: integrationQuote.description,
      logo: integrationQuote.logo || undefined,
      image: integrationQuote.experience?.showCover === false ? undefined : integrationQuote.cover || photo[1],
      smallImage: integrationQuote.experience?.showCover === false || integrationQuote.cover ? undefined : photo[0],
      editorial: artwork === eleanorLucasDesign.artwork,
    };
  }
  const integrationShare = integrationQuote && selected ? {
    url: generatorShareUrl(appOrigin, selected.slug), title: integrationQuote.title, business: integrationQuote.business,
    segment: templateFor(integrationQuote.industry)?.name,
  } : undefined;
  const scope = profile?.id ?? `pending-${account.user.id}`;
  const canRecoverDraft = route.active === "builder" && canManageForms && !editingTemplate?.archived_at && profile && formId;
  const recoverySeal = canRecoverDraft ? draftRecoverySeal(account.user.id, profile.id, editingTemplate ? "template" : "form",
    editingTemplate?.id ?? formId) : undefined;
  const catalogue = ["templates","builder","onboarding","settings"].includes(route.active) ? await catalogueView() : undefined;
  return <ProductCatalogue value={catalogue}><WorkspaceProvider key={`${account.user.id}:${scope}:${tracksDraft}:${editingTemplate?.id ?? formId ?? ""}:${Boolean(recoverySeal)}`} root="/app" profile={profile}
    editorAccount={recoverySeal ? account.user.id : undefined} recoverySeal={recoverySeal} canEditProfile={!editingTemplate?.archived_at && (workspace?.canEditProfile ?? true)} scope={scope} pricingAccess={pricing} initialDraft={editingTemplate ? { configuration: editingTemplate.configuration, revision: editingTemplate.revision } : result?.record} templateId={editingTemplate?.id} draftLoadFailed={result?.failed} formId={formId}>
    {route.publicDemo ? <PublicQuote slug={route.section[1]} embed={route.active === "embed"} /> :
      <OwnerShell section={route.active} canSendEmail={canSendEmail} industry={route.industry} initialTab={route.tab}
        accountSettings={route.active === "account" ? {
          name: personalName(account.user.user_metadata?.display_name) ?? "", email: account.user.email ?? "", notice: route.notice,
        } : undefined}
        role={workspace?.role} canUseStudio={canUseStudio} showFounderStudio={account.user.app_metadata.instantquote_founder === true}
        restoredDraft={route.active === "builder" && route.notice === "restored-draft"}
        restoreBackup={route.notice === "restored-draft" && forms.some(({ id }) => id === route.backup) ? route.backup : undefined} studioForm={route.form} workspaceChoices={workspace?.choices} forms={forms} selectedForm={selected} editingTemplate={editingTemplate ? { name: editingTemplate.name, archived: Boolean(editingTemplate.archived_at) } : undefined} startCustom={route.startCustom}
        integrationPreview={integrationPreview} integrationShare={integrationShare} dashboard={dashboard} setupProgress={progress} setupPreferenceKey={`instantquote.setup.${account.user.id}.${scope}`}
        guideForm={guideForm} setupCheck={setupCheck} setupCheckUnavailable={Boolean(guideForm && route.setup && !setupCheck)}
        setupUnavailable={isOnboarding && formResult === null} onboardingFormId={route.form} management={management} />}
  </WorkspaceProvider></ProductCatalogue>;
}
