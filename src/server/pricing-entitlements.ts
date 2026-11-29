import "server-only";

import { configuredPricingAccess, existingPricingAccess } from "../domain/pricing-entitlements";
import { privilegedSupabase } from "./supabase";

export async function workspacePricingAccess(workspaceId: string) {
  const { data, error } = await privilegedSupabase().rpc("workspace_pricing_policy", { p_workspace_id: workspaceId });
  if (error) throw error;
  if (data === null) return { token: "legacy", access: existingPricingAccess };
  if (typeof data.token !== "string") throw new Error("Pricing policy is unavailable.");
  return { token: data.token, access: configuredPricingAccess(data.policy) };
}
