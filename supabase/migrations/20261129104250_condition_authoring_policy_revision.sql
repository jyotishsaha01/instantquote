-- Recheck the authorizing policy within the same workspace and policy locks used
-- by assignment changes. Ordinary edits continue using the existing revision check.
create function public.save_condition_quote_draft(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_revision integer,
  p_configuration jsonb, p_policy_token text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  industry text;
  plan text;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  select industry_key,plan_key into industry,plan from public.workspace_pricing_assignments
    where workspace_id = p_workspace_id order by id desc limit 1;
  if found then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(industry || ':' || plan, 32));
  end if;
  if coalesce(public.workspace_pricing_policy(p_workspace_id) ->> 'token', 'legacy') is distinct from p_policy_token then
    return 'policy-conflict';
  end if;
  return public.save_quote_form_draft(p_workspace_id,p_actor_id,p_form_id,p_revision,p_configuration);
end;
$$;

revoke all on function public.save_condition_quote_draft(uuid,uuid,uuid,integer,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.save_condition_quote_draft(uuid,uuid,uuid,integer,jsonb,text) to service_role;
