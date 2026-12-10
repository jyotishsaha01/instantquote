-- Only the authorized application path can create a detached copy. The source
-- and its immutable publications are never updated by this operation.
create function public.recover_quote_draft(
  p_workspace_id uuid, p_actor_id uuid, p_kind text, p_source uuid,
  p_source_revision integer, p_form_id uuid, p_configuration jsonb, p_policy_token text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  assignment public.workspace_pricing_assignments;
  origin text;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  select * into assignment from public.workspace_pricing_assignments
    where workspace_id = p_workspace_id order by id desc limit 1;
  if found then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(assignment.industry_key || ':' || assignment.plan_key,32));
  end if;
  if coalesce(public.workspace_pricing_policy(p_workspace_id)->>'token','legacy') is distinct from p_policy_token
    then return 'conflict'; end if;

  if p_kind = 'form' then
    select f.pricing_origin into origin from public.workspace_quote_forms f
      join public.workspace_quote_drafts d on (d.workspace_id,d.form_id) = (f.workspace_id,f.id)
      where f.workspace_id = p_workspace_id and f.id = p_source and d.revision = p_source_revision;
  elsif p_kind = 'template' then
    select pricing_origin into origin from public.workspace_quote_templates
      where workspace_id = p_workspace_id and id = p_source and revision = p_source_revision and archived_at is null;
  else return 'conflict';
  end if;
  if not found or p_source = p_form_id then return 'conflict'; end if;

  if exists (select 1 from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id) then
    if exists (
      select 1 from public.workspace_quote_forms f join public.workspace_quote_drafts d
        on (d.workspace_id,d.form_id) = (f.workspace_id,f.id)
      where f.workspace_id = p_workspace_id and f.id = p_form_id and f.last_version = 0
        and f.pricing_origin = origin and d.revision = 1 and d.configuration = p_configuration
    ) then return 'saved'; end if;
    return 'conflict';
  end if;
  insert into public.workspace_quote_forms (workspace_id,id,pricing_origin) values (p_workspace_id,p_form_id,origin);
  insert into public.workspace_quote_drafts (workspace_id,form_id,configuration,revision) values (p_workspace_id,p_form_id,p_configuration,1);
  return 'saved';
end;
$$;
revoke all on function public.recover_quote_draft(uuid,uuid,text,uuid,integer,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.recover_quote_draft(uuid,uuid,text,uuid,integer,uuid,jsonb,text) to service_role;
