import "server-only";

import { configuredPricingAccess, existingPricingAccess } from "../domain/pricing-entitlements";
import type { currentAccount } from "./workspaces";
import { privilegedSupabase } from "./supabase";

export async function workspacePricingAccess(workspaceId: string) {
  const { data, error } = await privilegedSupabase().rpc("workspace_pricing_policy", { p_workspace_id: workspaceId });
  if (error) throw error;
  if (data === null) return { token: "legacy", access: existingPricingAccess };
  if (typeof data.token !== "string") throw new Error("Pricing policy is unavailable.");
  return { token: data.token, access: configuredPricingAccess(data.policy) };
}

export async function builderConditionPolicy(workspaceId: string, account: NonNullable<Awaited<ReturnType<typeof currentAccount>>>) {
  const policy = await workspacePricingAccess(workspaceId);
  if (policy.access.authorConditions || account.user.app_metadata.instantquote_founder !== true) return policy;
  const { data, error } = await account.supabase.auth.getClaims();
  if (error || data?.claims.aal !== "aal2") return policy;
  return { ...policy, access: { ...policy.access, authorConditions: true } };
}

export async function builderPricingAccess(workspaceId: string, account: NonNullable<Awaited<ReturnType<typeof currentAccount>>>) {
  return (await builderConditionPolicy(workspaceId, account)).access;
}
