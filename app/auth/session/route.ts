import { sampleDestination } from "../../../src/domain/quick-sample";
import { bindSample } from "../../../src/server/quick-sample";
import { canRecover, clearRecovery, formValue, go, rememberSignupDestination, safeNext, validEmail, validPassword } from "../../../src/server/auth";
import { sameOrigin, serverSupabase } from "../../../src/server/supabase";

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
    return go("/login", error ? "logout-failed" : "logged-out", next === "/invite" ? next : undefined);
  }
  if (intent === "signup") {
    if (!validEmail(email) || !validPassword(password)) return go("/signup", "invalid", next);
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error && (!error.status || error.status >= 500)) return go("/signup", "signup-failed", next);
    if (next === sampleDestination && !error && data.user) await bindSample(data.user.id);
    await rememberSignupDestination(next === "/app" ? "/app/onboarding" : next);
    return go("/signup", "check-email", next);
  }
  if (intent === "login") {
    if (!validEmail(email) || !validPassword(password)) return go("/login", "login-failed", next);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return go("/login", "login-failed", next);
    if (next === sampleDestination && data.user) await bindSample(data.user.id);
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
