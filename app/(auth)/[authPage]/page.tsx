import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { LoginForm } from "../../../src/components/login-form";
import { PasswordField } from "../../../src/components/password-field";
import { Wordmark } from "../../../src/components/ui";
import { canRecover, safeNext } from "../../../src/server/auth";
import { serverSupabase } from "../../../src/server/supabase";

const pages = {
  login: { title: "Welcome back", description: "Sign in to your business workspace.", action: "Sign in" },
  signup: { title: "Create your account", description: "Verify your email to set up your business workspace.", action: "Create account" },
  "forgot-password": { title: "Reset your password", description: "We’ll send a reset link to your account email.", action: "Send reset link" },
  "reset-password": { title: "Choose a new password", description: "Use a unique password with at least 12 characters.", action: "Update password" },
} as const;

const messages: Record<string, string> = {
  invalid: "Check your email or password. Use at least 12 characters and confirm your new password where prompted.",
  "check-email": "If this address can be registered, a verification link will arrive. Local development messages appear in Mailpit.",
  "email-change-pending": "One address is confirmed. Open the link sent to the other address to complete the change.",
  "email-changed": "Email address updated. Sign in with your new email address.",
  "check-reset": "If this email has an account, a reset link will arrive shortly. Check Mailpit in local development.",
  "login-failed": "We couldn’t sign you in. Check your credentials and verify your email.",
  "signup-failed": "We couldn’t create your account right now. Check the email or try again in a moment.",
  "invalid-link": "This link is invalid or has expired. Request a new link or try signing in.",
  "reset-failed": "We couldn’t update your password. Choose a different password and try again.",
  "password-updated": "Password updated. Sign in with your new password.",
  "logged-out": "You’re signed out.",
  "logout-failed": "We couldn’t sign you out. Please try again.",
  setup: "The local authentication service needs to be configured.",
};

export default async function AuthPage({ params, searchParams }: {
  params: Promise<{ authPage: string }>;
  searchParams: Promise<{ notice?: string; next?: string }>;
}) {
  const [{ authPage }, query] = await Promise.all([params, searchParams]);
  if (!Object.hasOwn(pages, authPage)) notFound();
  const mode = authPage as keyof typeof pages;
  if (mode === "reset-password" && (!process.env.SUPABASE_URL || !(await canRecover(await serverSupabase())))) {
    redirect("/forgot-password?notice=invalid-link");
  }
  const next = safeNext(query.next);
  const notice = typeof query.notice === "string" && Object.hasOwn(messages, query.notice) ? messages[query.notice] : "";
  const page = pages[mode];
  const follow = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  return <main className="auth-page">
    <Wordmark />
    <section className="panel auth-panel">
      <h1>{page.title}</h1><p>{page.description}</p>
      {notice && <p className="notice" role="status">{notice}</p>}
      {mode === "login" ? <LoginForm next={next} failureMessage={messages["login-failed"]} setupMessage={messages.setup} />
        : <form action="/auth/session" method="post">
          <input type="hidden" name="intent" value={mode} />
          <input type="hidden" name="next" value={next} />
          {mode !== "reset-password" && <label className="input-field"><span>Email address</span><input name="email" type="email" autoComplete="email" maxLength={160} required /></label>}
          {mode !== "forgot-password" && <PasswordField name="password" label={mode === "reset-password" ? "New password" : "Password"}
            autoComplete="new-password" help={mode === "signup" ? "Use at least 12 characters." : undefined} />}
          {mode === "reset-password" && <PasswordField name="confirm" label="Confirm new password" autoComplete="new-password" />}
          <button className="button button-primary" type="submit">{page.action} <ArrowRight size={16} /></button>
        </form>}
      <div className="auth-links">
        {mode === "login" ? <><Link href={`/signup${follow}`}>Create account</Link><Link href="/forgot-password">Forgot password?</Link></>
          : <Link href={`/login${follow}`}>Back to sign in</Link>}
      </div>
    </section>
    <Link className="text-link" href="/demo">Explore the fictional demo</Link>
  </main>;
}
