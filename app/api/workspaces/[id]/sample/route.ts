import { currentCatalogue, savedProductSample } from "../../../../../src/server/product-catalogue";
import { sampleDraft } from "../../../../../src/domain/quick-sample";
import { pricingRestriction } from "../../../../../src/domain/pricing-entitlements";
import { workspacePricingAccess } from "../../../../../src/server/pricing-entitlements";
import { clearSample, sampleFor } from "../../../../../src/server/quick-sample";
import { privilegedSupabase, sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, selectWorkspace, workspaceAccess } from "../../../../../src/server/workspaces";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const prepared = await sampleFor(access.user.id);
    if (!prepared) return json({ error: "This sample has expired or belongs to a different account." }, 404);
    const catalogue = await currentCatalogue();
    const configuration = sampleDraft(prepared.sample,await savedProductSample(prepared.sample),
      catalogue.markets[prepared.sample.country]?.currency);
    const policy = await workspacePricingAccess(access.row.id);
    // Previewed policy features remain in the draft. Existing publication checks enforce eligibility.
    const restriction = pricingRestriction(configuration, policy.access, prepared.sample.template);
    const { data, error } = await privilegedSupabase().rpc("import_quick_quote_sample", {
      p_workspace_id: access.row.id, p_actor_id: access.user.id, p_transfer_id: prepared.id, p_configuration: configuration,
    });
    if (error) return failed(503);
    if (!data) return json({ error: "This sample is no longer available for this workspace." }, 409);
    const selected = await selectWorkspace(access, access.row.id);
    if (!selected.ok) return selected;
    await clearSample();
    return json({ id: data, ...(restriction && { notice: restriction }) }, 201);
  } catch {
    return failed(503);
  }
}
