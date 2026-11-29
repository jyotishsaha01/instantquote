create table public.workspace_quote_setup_checks (
  workspace_id uuid not null,
  form_id uuid not null,
  check_kind text not null check (check_kind in ('pricing', 'share', 'enquiry')),
  version integer not null check (version > 0),
  primary key (workspace_id, form_id, check_kind),
  foreign key (workspace_id, form_id) references public.workspace_quote_forms (workspace_id, id) on delete cascade
);

alter table public.workspace_quote_setup_checks enable row level security;
revoke all on public.workspace_quote_setup_checks from public, anon, authenticated, service_role;
grant select on public.workspace_quote_setup_checks to authenticated, service_role;
grant insert, update (version) on public.workspace_quote_setup_checks to service_role;

create policy quote_setup_read_manager on public.workspace_quote_setup_checks for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quote_setup_checks.workspace_id
      and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

create function public.record_quote_setup_check(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_kind text, p_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  v_current integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return 'forbidden';
  end if;

  if p_kind = 'pricing' then
    select revision into v_current from public.workspace_quote_drafts
      where workspace_id = p_workspace_id and form_id = p_form_id;
  elsif p_kind in ('share', 'enquiry') then
    select published_version into v_current from public.workspace_quote_forms
      where workspace_id = p_workspace_id and id = p_form_id;
  end if;
  if v_current is null or v_current is distinct from p_version then return 'stale'; end if;

  insert into public.workspace_quote_setup_checks as checks (workspace_id, form_id, check_kind, version)
    values (p_workspace_id, p_form_id, p_kind, p_version)
    on conflict (workspace_id, form_id, check_kind) do update set version = excluded.version
      where checks.version < excluded.version;
  return 'saved';
end;
$$;
revoke all on function public.record_quote_setup_check(uuid, uuid, uuid, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.record_quote_setup_check(uuid, uuid, uuid, text, integer) to service_role;
