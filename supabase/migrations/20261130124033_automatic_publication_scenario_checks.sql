-- Attach server-calculated outcomes to the exact saved draft and test inputs.
-- The publication transaction still rechecks every required current result.
create function public.record_publication_scenario_checks(
  p_workspace_id uuid,p_actor_id uuid,p_form_id uuid,p_revision integer,
  p_digest text,p_currency text,p_time_zone text,p_results jsonb
) returns text language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  if not exists (select 1 from public.workspace_quote_drafts where workspace_id = p_workspace_id
    and form_id = p_form_id and revision = p_revision)
    or not exists (select 1 from public.workspaces where id = p_workspace_id and currency = p_currency and time_zone = p_time_zone)
    then return 'conflict'; end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) > 100 then return 'invalid'; end if;
  if (select count(*) from jsonb_to_recordset(p_results) r(id uuid,revision integer,result jsonb)
    join public.workspace_pricing_scenarios s on s.id = r.id and s.revision = r.revision
    where s.workspace_id = p_workspace_id and s.form_id = p_form_id and s.required)
      <> jsonb_array_length(p_results) then return 'test-conflict'; end if;

  update public.workspace_pricing_scenarios s
    set result = r.result,pricing_digest = p_digest,tested_revision = p_revision,run_at = now()
    from jsonb_to_recordset(p_results) r(id uuid,revision integer,result jsonb)
    where s.workspace_id = p_workspace_id and s.form_id = p_form_id and s.required and s.id = r.id and s.revision = r.revision;
  return 'saved';
end;
$$;
revoke all on function public.record_publication_scenario_checks(uuid,uuid,uuid,integer,text,text,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.record_publication_scenario_checks(uuid,uuid,uuid,integer,text,text,text,jsonb) to service_role;
