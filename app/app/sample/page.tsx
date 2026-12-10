import { catalogueView, savedProductSample } from "../../../src/server/product-catalogue";
import { ProductCatalogue } from "../../../src/features/product-catalogue";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "../../../src/components/ui";
import { sampleDestination, sampleQuote } from "../../../src/domain/quick-sample";
import { hasWorkspacePermission } from "../../../src/domain/workspace-team";
import { QuickSampleHandoff } from "../../../src/features/quick-sample-handoff";
import { sampleFor } from "../../../src/server/quick-sample";
import { currentAccount, initialWorkspace } from "../../../src/server/workspaces";

export default async function SampleHandoffPage() {
  if (!process.env.SUPABASE_URL) redirect("/sample");
  const account = await currentAccount();
  if (!account) redirect("/login?next=" + encodeURIComponent(sampleDestination));
  const prepared = await sampleFor(account.user.id);
  if (!prepared) return <main className="sample-shell"><Wordmark /><section className="panel sample-panel">
    <h1>No saved sample</h1>
    <p>This signed-in account can access samples it saved in this browser for up to 24 hours.</p>
    <Link className="button button-primary" href="/sample">Create a sample quote</Link>
    <Link className="button button-quiet" href="/app">Open workspace</Link>
  </section></main>;
  const workspace = await initialWorkspace(account);
  const available = workspace?.choices.filter(({ role }) => hasWorkspacePermission(role, "manageForms")) ?? [];
  const data = await catalogueView();
  const configured = await savedProductSample(prepared.sample);
  return <ProductCatalogue value={data}><QuickSampleHandoff quote={sampleQuote(prepared.sample,configured,data.markets[prepared.sample.country]?.currency)} suggestedName={prepared.sample.business}
    workspaceChoices={available.map(({ id, name }) => ({ id, name }))}
    activeWorkspace={workspace?.profile.id} hasWorkspace={Boolean(workspace)} /></ProductCatalogue>;
}
