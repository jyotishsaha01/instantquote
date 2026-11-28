create table public.workspace_quote_drafts (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  configuration jsonb not null check (
    jsonb_typeof(configuration) = 'object' and configuration ? 'schemaVersion'
    and configuration -> 'schemaVersion' = '1'::jsonb and octet_length(configuration::text) <= 65536
  ),
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.workspace_quote_drafts enable row level security;
revoke all on public.workspace_quote_drafts from public, anon, authenticated, service_role;
grant select on public.workspace_quote_drafts to authenticated, service_role;
grant insert (workspace_id, configuration, revision),
  update (configuration, revision, updated_at) on public.workspace_quote_drafts to service_role;

create policy quote_drafts_read_member on public.workspace_quote_drafts for select to authenticated using (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspace_quote_drafts.workspace_id and m.user_id = (select auth.uid()))
);

-- Only the server can submit a validated configuration. Recheck its authenticated
-- actor under the same workspace lock used by team membership changes.
create function public.save_workspace_quote_draft(
  p_workspace_id uuid, p_actor_id uuid, p_revision integer, p_configuration jsonb
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = p_workspace_id for no key update;
  if not found or not exists (
    select 1 from public.workspace_memberships as m
    where m.workspace_id = p_workspace_id and m.user_id = p_actor_id and m.role in ('owner', 'admin')
  ) then
    return 'forbidden';
  end if;

  if p_revision = 0 then
    insert into public.workspace_quote_drafts (workspace_id, configuration, revision)
    values (p_workspace_id, p_configuration, 1)
    on conflict (workspace_id) do nothing;
  else
    update public.workspace_quote_drafts
    set configuration = p_configuration, revision = revision + 1, updated_at = clock_timestamp()
    where workspace_id = p_workspace_id and revision = p_revision;
  end if;
  return case when found then 'saved' else 'conflict' end;
end;
$$;

revoke all on function public.save_workspace_quote_draft(uuid, uuid, integer, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_workspace_quote_draft(uuid, uuid, integer, jsonb) to service_role;
