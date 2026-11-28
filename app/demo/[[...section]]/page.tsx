import OwnerShell from "../../../src/features/owner-shell";
import { ownerRoute, type OwnerRoute } from "../../../src/features/owner-routes";
import { WorkspaceProvider } from "../../../src/features/workspace";

export default async function Page(props: OwnerRoute) {
  const route = await ownerRoute(props);
  return <WorkspaceProvider root="/demo" profile={null}>
    <OwnerShell section={route.active} industry={route.industry} initialTab={route.tab} />
  </WorkspaceProvider>;
}
