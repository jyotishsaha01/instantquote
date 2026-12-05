import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Wordmark } from "../../../src/components/ui";
import { FounderMfa } from "../../../src/features/founder-mfa";
import { FounderStudio } from "../../../src/features/founder-studio";
import { founderAccess, productActivity, productRecords } from "../../../src/server/founder-studio";

export const dynamic = "force-dynamic";

export default async function FounderPage() {
  const access = await founderAccess();
  if (access.status === 401) redirect("/login?next=%2Fapp%2Ffounder");
  if (access.status === 403 && !access.needsMfa) notFound();
  const studio = access.status === 200 ? await Promise.all([productRecords("sandbox"), productActivity()]) : null;
  return <main className="sample-shell founder-shell">
    <header className="sample-nav"><Wordmark /><Link href="/app" className="text-link">Return to workspace</Link></header>
    <div className="view-heading"><div><p className="view-kicker">PRODUCT OPERATIONS</p><h1>Founder Studio</h1>
      <p>Manage the official catalogue, commercial settings and guidance in one place.</p></div></div>
    {studio ? <FounderStudio initial={studio[0]} activity={studio[1]} /> : <FounderMfa />}
  </main>;
}
