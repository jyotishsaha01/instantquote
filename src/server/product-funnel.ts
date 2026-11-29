import "server-only";

import { privilegedSupabase } from "./supabase";

export async function recordFunnelEvent(event: "sample" | "signup") {
  try {
    await privilegedSupabase().rpc("record_product_funnel_event", { p_event: event });
  } catch {
    // Analytics must not delay account access or affect quotation state.
  }
}
