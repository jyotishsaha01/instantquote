export type SyntheticPlanTier = "free" | "starter" | "growth" | "agency";
export type WorkspacePlanFixtureKind = "entitlement" | "functional";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const plans: readonly SyntheticPlanTier[] = ["free", "starter", "growth", "agency"];

export function workspacePlanFixture(workspaceId: string, plan: SyntheticPlanTier, kind: WorkspacePlanFixtureKind) {
  if (!uuidPattern.test(workspaceId) || !plans.includes(plan)) throw new Error("Invalid workspace plan fixture.");
  if (kind !== "entitlement" && (kind !== "functional" || plan === "free")) {
    throw new Error("All-capability pricing is only available in paid functional fixtures.");
  }

  const id = workspaceId.toLowerCase();
  const industryKey = `qa-${kind}-${id.replaceAll("-", "")}`;
  const premium = plan !== "free";
  const allowCompositions = kind === "functional";
  // The pinned legacy access baseline is PC01–PC20. Per-plan commercial allocations remain undecided.
  const capabilities = Array.from({ length: kind === "functional" ? 32 : 20 }, (_, index) =>
    `'PC${String(index + 1).padStart(2, "0")}'`).join(", ");
  const reference = `QA Phase 4 ${kind} fixture`;
  return {
    industryKey,
    sql: `
      begin;
      select id from public.workspaces where id = '${id}' for no key update;
      insert into public.pricing_capability_policies
        (industry_key, plan_key, version, premium, allow_compositions, allowed_capabilities, decision_reference)
      values ('${industryKey}', '${plan}', 1, ${premium}, ${allowCompositions}, array[${capabilities}], '${reference}')
      on conflict (industry_key, plan_key, version) do nothing;
      do $fixture$
      begin
        if not exists (
          select 1 from public.pricing_capability_policies
          where industry_key = '${industryKey}' and plan_key = '${plan}'
            and version = (select max(version) from public.pricing_capability_policies
              where industry_key = '${industryKey}' and plan_key = '${plan}')
            and version = 1 and premium = ${premium} and allow_compositions = ${allowCompositions}
            and allowed_capabilities = array[${capabilities}] and allowed_templates = '{}'::text[]
            and decision_reference = '${reference}'
        ) then
          raise exception 'Unexpected version or content for isolated QA pricing policy';
        end if;
      end
      $fixture$;
      insert into public.workspace_pricing_assignments (workspace_id, industry_key, plan_key, decision_reference)
      values ('${id}', '${industryKey}', '${plan}', '${reference}');
      commit;
    `,
  };
}
