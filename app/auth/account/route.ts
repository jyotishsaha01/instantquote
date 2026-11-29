import { clearRecovery, formValue, go, personalName, validEmail, validPassword } from "../../../src/server/auth";
import { sameOrigin } from "../../../src/server/supabase";
import { currentAccount } from "../../../src/server/workspaces";

const accountPath = "/app/account";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  if (!process.env.SUPABASE_URL) return go("/login", "setup");
  const account = await currentAccount();
  if (!account?.user.email) return go("/login", undefined, accountPath);

  const form = await request.formData().catch(() => null);
  if (!form) return new Response(null, { status: 400 });
  const { supabase, user } = account;
  const intent = formValue(form, "intent");
  if (intent === "name") {
    const name = personalName(form.get("name"));
    if (name === null) return go(accountPath, "invalid-name");
    const { error } = await supabase.auth.updateUser({ data: { display_name: name } });
    return go(accountPath, error ? "account-update-failed" : "name-saved");
  }
  if (intent !== "email" && intent !== "password") return new Response(null, { status: 400 });

  const currentPassword = formValue(form, "currentPassword");
  const email = formValue(form, "email").trim().toLowerCase();
  const password = formValue(form, "password");
  if (intent === "email" && (!validEmail(email) || email === user.email)) return go(accountPath, "invalid-email");
  if (intent === "password" && (!validPassword(password) || password === currentPassword
    || password !== formValue(form, "confirm"))) return go(accountPath, "invalid-password");
  if (!currentPassword || Buffer.byteLength(currentPassword) > 72) return go(accountPath, "reauth-failed");

  // Start a fresh provider session for the verified account, including long-running sessions.
  const verified = await supabase.auth.signInWithPassword({ email: account.user.email, password: currentPassword });
  if (verified.error || verified.data.user?.id !== user.id || !verified.data.session) {
    if (verified.data.session) await supabase.auth.signOut({ scope: "local" });
    return go(accountPath, "reauth-failed");
  }
  await clearRecovery();

  if (intent === "email") {
    const { error } = await supabase.auth.updateUser({ email });
    return go(accountPath, error ? "account-update-failed" : "email-change-requested");
  }

  const { error } = await supabase.auth.updateUser({ password, current_password: currentPassword });
  if (error) return go(accountPath, "account-update-failed");
  const signedOut = await supabase.auth.signOut({ scope: "global" });
  return signedOut.error ? go(accountPath, "password-session-active") : go("/login", "password-updated", accountPath);
}
