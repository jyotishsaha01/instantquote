import { redirect } from "next/navigation";
import OwnerShell from "../../../src/features/owner-shell";
import PublicQuote from "../../../src/features/public-quote";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";
import { currentAccount, initialProfile } from "../../../src/server/workspaces";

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
  const profile = await initialProfile(account.supabase);
  if (!profile && route.active !== "onboarding") redirect("/app/onboarding");
  return <WorkspaceProvider root="/app" profile={profile} scope={profile?.id ?? `pending-${account.user.id}`}>
    {route.publicDemo ? <PublicQuote slug={route.section[1]} embed={route.active === "embed"} /> :
      <OwnerShell section={route.active} industry={route.industry} initialTab={route.tab} />}
  </WorkspaceProvider>;
}
