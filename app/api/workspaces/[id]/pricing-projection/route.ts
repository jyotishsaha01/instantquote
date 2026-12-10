import { projectedSellingRate } from "../../../../../src/domain/pricing-library";
import { readJsonObject } from "../../../../../src/server/request-json";
import { sameOrigin } from "../../../../../src/server/supabase";
import { failed, json, workspaceAccess } from "../../../../../src/server/workspaces";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return failed(403);
  try {
    const access = await workspaceAccess((await params).id, "manageForms");
    if (access.status !== 200) return failed(access.status);
    const input = await readJsonObject(request, 384);
    if (!input || Object.keys(input).some((key) => !["capability","cost","rate"].includes(key))
      || (input.capability !== "PC25" && input.capability !== "PC26")) return failed(400);
    const sellingRate = projectedSellingRate(input.capability, input.cost, input.rate);
    return sellingRate === null ? json({ error: "Check the internal cost and the pricing percentage." }, 422) : json({ sellingRate });
  } catch {
    return failed(503);
  }
}
