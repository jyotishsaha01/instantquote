-- A stale revision always conflicts. The client can read back a saved draft
-- to recover a lost response without treating a stale write as successful.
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
