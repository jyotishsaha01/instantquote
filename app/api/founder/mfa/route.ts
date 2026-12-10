import { currentAccount, failed, json } from "../../../../src/server/workspaces";
import { sameOrigin } from "../../../../src/server/supabase";
import { readJsonObject } from "../../../../src/server/request-json";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const account = await currentAccount();
    if (!account) return failed(401);
    if (account.user.app_metadata.instantquote_founder !== true) return failed(403);
    const { data: factors,error } = await account.supabase.auth.mfa.listFactors();
    if (error) return failed(403);
    const input = await readJsonObject(request, 256);
    const verified = factors.totp.filter(({status}) => status === "verified");
    if (input?.action === "prepare") {
      if (verified.length) return json({ factors:verified.map(({id,friendly_name}) => ({id,label:friendly_name || "Authenticator"})) });
      const { data: enrollment,error: setupError } = await account.supabase.auth.mfa.enroll({
        factorType:"totp", friendlyName:"InstantQuote Founder Studio", issuer:"InstantQuote",
      });
      if (setupError || !enrollment) return json({ error:"Couldn’t prepare an authenticator. Sign in again or finish setting up the existing factor." },403);
      return json({ factors:[{id:enrollment.id,label:"New authenticator"}],setup:enrollment.totp.secret });
    }
    if (input?.action !== "verify" || typeof input.code !== "string" || !/^\d{6}$/.test(input.code)
      || typeof input.factor !== "string" || !factors.all.some(({id,factor_type}) => id === input.factor && factor_type === "totp")) return failed(400);
    const result = await account.supabase.auth.mfa.challengeAndVerify({ factorId:input.factor, code:input.code });
    return result.error ? json({error:"Couldn’t verify that code. Enter the current code from your authenticator."},403) : json({verified:true});
  } catch { return failed(503); }
}
