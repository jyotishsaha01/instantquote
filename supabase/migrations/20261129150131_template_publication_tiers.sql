-- Expose the effective server-side plan to the existing policy token workflow.
create or replace function public.workspace_pricing_policy(p_workspace_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('token', a.id::text || ':' || coalesce(p.id::text,'unconfigured'),
    'policy', case when p.id is null then null else jsonb_build_object(
      'plan',a.plan_key,'premium',p.premium,'allowCompositions',p.allow_compositions,
      'allowed',p.allowed_capabilities,'templates',p.allowed_templates,
      'authorConditions',a.plan_key = 'agency' and p.premium
    ) end)
  from (
    select id, industry_key, plan_key from public.workspace_pricing_assignments
    where workspace_id = p_workspace_id order by id desc limit 1
  ) a
  left join lateral (
    select id, premium, allow_compositions, allowed_capabilities, allowed_templates
    from public.pricing_capability_policies
    where (industry_key, plan_key) = (a.industry_key, a.plan_key)
    order by version desc limit 1
  ) p on true;
$$;

-- Template allowlists use stable IDs and can grow with the approved catalogue.
alter table public.pricing_capability_policies
  drop constraint pricing_capability_policies_allowed_templates_check;
