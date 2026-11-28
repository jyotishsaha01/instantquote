import { allowRecovery, clearRecovery, go, takeSignupDestination } from "../../../src/server/auth";
import { serverSupabase } from "../../../src/server/supabase";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!process.env.SUPABASE_URL || !tokenHash || !/^[a-zA-Z0-9_-]{10,160}$/.test(tokenHash) || (type !== "email" && type !== "recovery")) {
    return go("/login", "invalid-link");
  }
  const supabase = await serverSupabase();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.session) return go(type === "recovery" ? "/forgot-password" : "/login", "invalid-link");

  if (type === "email") {
    await clearRecovery();
    return go(await takeSignupDestination());
  }
  const claims = await supabase.auth.getClaims(data.session.access_token);
  const sessionId = claims.data?.claims.session_id;
  if (typeof sessionId !== "string") return go("/forgot-password", "invalid-link");
  await allowRecovery(sessionId);
  return go("/reset-password");
}
