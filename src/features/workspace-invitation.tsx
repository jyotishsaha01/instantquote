"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { invitationTokenFormat } from "../domain/workspace-team";

const invitationKey = "instantquote-pending-invitation";

export function Invitation({ email }: { email?: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function readInvitation() {
      const fragment = window.location.hash.slice(1);
      try {
        if (fragment) {
          if (!invitationTokenFormat.test(fragment)) {
            sessionStorage.removeItem(invitationKey);
            setToken("");
            return;
          }
          sessionStorage.setItem(invitationKey, fragment);
          window.history.replaceState(window.history.state, "", "/invite");
          setToken(fragment);
          return;
        }
        const pending = sessionStorage.getItem(invitationKey) ?? "";
        setToken(invitationTokenFormat.test(pending) ? pending : "");
      } catch {
        setToken(invitationTokenFormat.test(fragment) ? fragment : "");
      }
    }
    readInvitation();
    window.addEventListener("hashchange", readInvitation);
    return () => window.removeEventListener("hashchange", readInvitation);
  }, []);

  async function accept() {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workspaces/invitations/accept", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      try { sessionStorage.removeItem(invitationKey); } catch { /* The browser may disable storage. */ }
      window.location.assign("/app");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "We couldn’t accept the invitation. Try again.");
      setBusy(false);
    }
  }

  if (token === null) return <p>Checking your invitation…</p>;
  if (!token) return <p>Open the original invitation link to join. If the link has expired, ask a workspace owner for a new one.</p>;
  if (!email) return <>
    <p>Sign in or create an account using the email address that received the invitation.</p>
    <div className="auth-links"><Link href="/login?next=%2Finvite">Sign in</Link><Link href="/signup?next=%2Finvite">Create account</Link></div>
  </>;
  return <>
    <p>Accept this invitation as <strong>{email}</strong>.</p>
    {error && <p className="notice error-notice" role="alert">{error}</p>}
    <div className="invitation-actions">
      <button type="button" className="button button-primary" onClick={accept} disabled={busy}>{busy ? "Joining…" : "Accept invitation"} <ArrowRight size={16} /></button>
      <form action="/auth/session" method="post">
        <input type="hidden" name="intent" value="logout" /><input type="hidden" name="next" value="/invite" />
        <button type="submit" className="text-link">Use a different account</button>
      </form>
    </div>
  </>;
}
