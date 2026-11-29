-- A retry can acknowledge the same committed revision after a lost response.
-- Other stale changes continue to conflict under the workspace lock.
create or replace function public.save_quote_form_draft(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_revision integer, p_configuration jsonb
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return 'forbidden';
  end if;
  if p_revision = 0 and p_form_id = p_workspace_id then
    insert into public.workspace_quote_forms (workspace_id, id)
    values (p_workspace_id, p_form_id) on conflict (workspace_id, id) do nothing;
  end if;
  if not exists (select 1 from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id) then
    return 'not-found';
  end if;
  if exists (select 1 from public.workspace_quote_drafts
    where workspace_id = p_workspace_id and form_id = p_form_id
      and revision = p_revision::bigint + 1 and configuration = p_configuration) then
    return 'saved';
  end if;
  if p_revision = 0 then
    insert into public.workspace_quote_drafts (workspace_id, form_id, configuration, revision)
    values (p_workspace_id, p_form_id, p_configuration, 1)
    on conflict (workspace_id, form_id) do nothing;
  else
    update public.workspace_quote_drafts set configuration = p_configuration,
      revision = revision + 1, updated_at = clock_timestamp()
    where workspace_id = p_workspace_id and form_id = p_form_id and revision = p_revision;
  end if;
  return case when found then 'saved' else 'conflict' end;
end;
$$;

grant delete on public.workspace_manual_quotation_drafts to service_role;

create function public.delete_manual_quotation_draft(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  v_version integer;
  v_issued_at timestamptz;
begin
  if not public.lock_workspace_member(p_workspace_id, p_actor_id) or not exists (
    select 1 from public.workspace_memberships
    where workspace_id = p_workspace_id and user_id = p_actor_id and role = 'owner'
  ) then return 'forbidden'; end if;

  if exists (select 1 from public.workspace_quotation_versions
    where workspace_id = p_workspace_id and id = p_quotation_id) then return 'retained'; end if;
  select version, issued_at into v_version, v_issued_at
    from public.workspace_manual_quotation_drafts where workspace_id = p_workspace_id and id = p_quotation_id;
  if not found then return 'not-found'; end if;
  if v_issued_at is not null then return 'retained'; end if;
  if v_version is distinct from p_version then return 'conflict'; end if;

  delete from public.workspace_manual_quotation_drafts
    where workspace_id = p_workspace_id and id = p_quotation_id;
  return 'deleted';
end;
$$;

revoke all on function public.delete_manual_quotation_draft(uuid, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_manual_quotation_draft(uuid, uuid, uuid, integer) to service_role;
