import { canRecover, clearRecovery, formValue, go, rememberSignupDestination, safeNext, validEmail, validPassword } from "../../../src/server/auth";
import { sameOrigin, serverSupabase } from "../../../src/server/supabase";
import { activeWorkspaceCookie } from "../../../src/server/workspaces";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  if (!process.env.SUPABASE_URL) return go("/login", "setup");
  const form = await request.formData().catch(() => null);
  if (!form) return new Response(null, { status: 400 });
  const intent = formValue(form, "intent");
  const next = safeNext(formValue(form, "next"));
  const email = formValue(form, "email").trim().toLowerCase();
  const password = formValue(form, "password");
  const supabase = await serverSupabase();

  if (intent === "logout") {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    await clearRecovery();
    const response = go("/login", error ? "logout-failed" : "logged-out", next === "/invite" ? next : undefined);
    response.cookies.set(activeWorkspaceCookie, "", { path: "/app", maxAge: 0 });
    return response;
  }
  if (intent === "signup") {
    if (!validEmail(email) || !validPassword(password)) return go("/signup", "invalid", next);
    const { error } = await supabase.auth.signUp({ email, password });
    if (error && (!error.status || error.status >= 500)) return go("/signup", "signup-failed", next);
    await rememberSignupDestination(next === "/app" ? "/app/onboarding" : next);
    return go("/signup", "check-email", next);
  }
  if (intent === "login") {
    if (!validEmail(email) || !validPassword(password)) return go("/login", "login-failed", next);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return go("/login", "login-failed", next);
    await clearRecovery();
    return go(next);
  }
  if (intent === "forgot-password") {
    if (!validEmail(email)) return go("/forgot-password", "invalid");
    await supabase.auth.resetPasswordForEmail(email);
    return go("/forgot-password", "check-reset");
  }
  if (intent === "reset-password") {
    if (!(await canRecover(supabase))) return go("/forgot-password", "invalid-link");
    if (!validPassword(password) || password !== formValue(form, "confirm")) return go("/reset-password", "invalid");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return go("/reset-password", "reset-failed");
    await clearRecovery();
    await supabase.auth.signOut({ scope: "global" });
    return go("/login", "password-updated");
  }
  return new Response(null, { status: 400 });
}
