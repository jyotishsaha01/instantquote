import { notFound, redirect } from "next/navigation";
import { hasWorkspacePermission, type WorkspacePermission, type WorkspaceTeam } from "../../../src/domain/workspace-team";
import { personalName } from "../../../src/server/auth";
import OwnerShell from "../../../src/features/owner-shell";
import PublicQuote from "../../../src/features/public-quote";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";
import { readQuoteDraft } from "../../../src/server/quote-drafts";
import { workspaceEnquiryCount } from "../../../src/server/quote-enquiries";
import { quoteForms } from "../../../src/server/quote-publications";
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
    const destination = ["/app", ...route.section].join("/") + (query.size ? `?${query}` : "");
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const workspace = await initialWorkspace(account);
  const profile = workspace?.profile ?? null;
  if (!profile && !["onboarding", "account", "workspaces"].includes(route.active)) redirect("/app/onboarding");
  const permission = protectedSections[route.active];
  if (permission && (!workspace || !hasWorkspacePermission(workspace.role, permission))) notFound();
  const tracksDraft = !route.publicDemo && ["overview", "builder", "onboarding"].includes(route.active);
  const tracksForms = !route.publicDemo && ["overview", "builder", "integration"].includes(route.active);
  const forms = profile && tracksForms ? await quoteForms(account.supabase, profile.id) : [];
  const enquiryCount = profile && workspace && hasWorkspacePermission(workspace.role, "manageEnquiries") && route.active === "overview"
    ? await workspaceEnquiryCount(account.supabase, profile.id).catch(() => undefined) : undefined;
  const selectable = route.active === "integration" ? forms.filter((form) => form.publishedVersion !== null) : forms;
  if (tracksForms && route.form && !selectable.some((form) => form.id === route.form)) notFound();
  const selected = selectable.find((form) => form.id === route.form)
    ?? selectable.find((form) => form.id === profile?.id) ?? selectable[0];
  const formId = route.active === "onboarding" ? profile?.id : selected?.id ?? profile?.id;
  const result = profile && tracksDraft ? await readQuoteDraft(account.supabase, profile.id, formId)
    .then((record) => ({ record, failed: false })).catch(() => ({ record: null, failed: true })) : undefined;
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
    canEditProfile={workspace?.canEditProfile ?? true} scope={scope} initialDraft={result?.record} draftLoadFailed={result?.failed} formId={formId}>
    {route.publicDemo ? <PublicQuote slug={route.section[1]} embed={route.active === "embed"} /> :
      <OwnerShell section={route.active} industry={route.industry} initialTab={route.tab}
        accountSettings={route.active === "account" ? {
          name: personalName(account.user.user_metadata?.display_name) ?? "", email: account.user.email ?? "", notice: route.notice,
        } : undefined}
        role={workspace?.role} workspaceChoices={workspace?.choices} forms={forms} selectedForm={selected}
        enquiryCount={enquiryCount} management={management} />}
  </WorkspaceProvider>;
}
