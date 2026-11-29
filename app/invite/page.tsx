import type { Metadata } from "next";
import { Wordmark } from "../../src/components/ui";
import { Invitation } from "../../src/features/workspace-invitation";
import { currentAccount } from "../../src/server/workspaces";

export const metadata: Metadata = { title: "Workspace invitation", robots: { index: false, follow: false } };

export default async function InvitePage() {
  const account = process.env.SUPABASE_URL ? await currentAccount() : null;
  return <main className="auth-page">
    <Wordmark />
    <section className="panel auth-panel">
      <h1>Join a workspace</h1>
      <Invitation email={account?.user.email} />
    </section>
  </main>;
}
