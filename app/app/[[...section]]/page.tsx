import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import OwnerShell from "../../../src/features/owner-shell";
import PublicQuote from "../../../src/features/public-quote";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";
import { readQuoteDraft } from "../../../src/server/quote-drafts";
import { activeWorkspaceCookie, currentAccount, initialWorkspace } from "../../../src/server/workspaces";

export default async function Page(props: OwnerRoute) {
  const route = await ownerRoute(props, true);
  if (!process.env.SUPABASE_URL) redirect("/login?notice=setup");
  const account = await currentAccount();
  if (!account) {
    const query = new URLSearchParams();
    if (route.industry) query.set("industry", route.industry);
    if (route.tab) query.set("tab", route.tab);
    const destination = ["/app", ...route.section].join("/") + (query.size ? `?${query}` : "");
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const preferred = (await cookies()).get(activeWorkspaceCookie)?.value;
  const workspace = await initialWorkspace(account, preferred);
  const profile = workspace?.profile ?? null;
  if (!profile && route.active !== "onboarding") redirect("/app/onboarding");
  if (route.active === "team" && !workspace?.canManageTeam) notFound();
  const tracksDraft = !route.publicDemo && ["overview", "builder", "onboarding"].includes(route.active);
  const result = profile && tracksDraft ? await readQuoteDraft(account.supabase, profile.id)
    .then((record) => ({ record, failed: false })).catch(() => ({ record: null, failed: true })) : undefined;
  const scope = profile?.id ?? `pending-${account.user.id}`;
  return <WorkspaceProvider key={`${account.user.id}:${scope}:${tracksDraft}`} root="/app" profile={profile}
    canEditProfile={workspace?.canEditProfile ?? true} scope={scope} initialDraft={result?.record} draftLoadFailed={result?.failed}>
    {route.publicDemo ? <PublicQuote slug={route.section[1]} embed={route.active === "embed"} /> :
      <OwnerShell section={route.active} industry={route.industry} initialTab={route.tab}
        canManageTeam={workspace?.canManageTeam} workspaceChoices={workspace?.choices} />}
  </WorkspaceProvider>;
}
