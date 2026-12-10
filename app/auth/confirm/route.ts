import { sampleDestination } from "../../../src/domain/quick-sample";
import { recordFunnelEvent } from "../../../src/server/product-funnel";
import { sampleFor } from "../../../src/server/quick-sample";
import { allowRecovery, clearRecovery, go, takeSignupDestination, temporaryAuthClient } from "../../../src/server/auth";
import { serverSupabase } from "../../../src/server/supabase";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!process.env.SUPABASE_URL || !tokenHash || !/^[a-zA-Z0-9_-]{10,160}$/.test(tokenHash) || (type !== "email" && type !== "recovery" && type !== "email_change")) {
    return go("/login", "invalid-link");
  }
  if (type === "email_change") {
    // Confirmation may arrive in a different browser. Keep its existing identity untouched.
    const auth = temporaryAuthClient().auth;
    const { data, error } = await auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) return go("/login", "invalid-link");
    if (!data.session) return go("/login", "email-change-pending");
    await auth.signOut({ scope: "local" });
    return go("/login", "email-changed");
  }

  const supabase = await serverSupabase();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type === "email" ? "signup" : "recovery" });
  if (error || !data.session) return go(type === "recovery" ? "/forgot-password" : "/login", "invalid-link");

  if (type === "email") {
    await clearRecovery();
    const destination = await takeSignupDestination();
    await recordFunnelEvent("signup");
    return go(destination === "/app/onboarding" && await sampleFor(data.session.user.id) ? sampleDestination : destination);
  }
  const claims = await supabase.auth.getClaims(data.session.access_token);
  const sessionId = claims.data?.claims.session_id;
  if (typeof sessionId !== "string") return go("/forgot-password", "invalid-link");
  await allowRecovery(sessionId);
  return go("/reset-password");
}
