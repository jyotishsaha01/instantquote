create table public.workspace_catalogue_services (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  name text not null check (name = trim(name) and char_length(name) between 1 and 120),
  currency text not null check (currency in ('USD', 'GBP', 'EUR', 'AUD')),
  unit_cents integer not null check (unit_cents between 0 and 100000000),
  version integer not null default 1 check (version > 0),
  archived_at timestamptz,
  primary key (workspace_id, id)
);
create index catalogue_services_by_name on public.workspace_catalogue_services (workspace_id, name, id);
alter table public.workspace_catalogue_services enable row level security;
revoke all on public.workspace_catalogue_services from public, anon, authenticated, service_role;
grant select on public.workspace_catalogue_services to authenticated, service_role;
grant insert, update on public.workspace_catalogue_services to service_role;
create policy catalogue_services_read_manager on public.workspace_catalogue_services for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_catalogue_services.workspace_id
      and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

create function public.save_catalogue_service(
  p_workspace_id uuid, p_actor_id uuid, p_service_id uuid, p_version integer, p_action text,
  p_name text, p_currency text, p_unit_cents integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_catalogue_services%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  if p_version is null or p_version < 0 or p_action is null or p_action not in ('save', 'archive', 'restore') then return 'invalid'; end if;

  select * into existing from public.workspace_catalogue_services
    where (workspace_id, id) = (p_workspace_id, p_service_id);
  if p_action = 'save' then
    if p_name is null or char_length(trim(p_name)) not between 1 and 120 or p_currency is null
      or p_currency not in ('USD', 'GBP', 'EUR', 'AUD') or p_unit_cents is null
      or p_unit_cents not between 0 and 100000000 then return 'invalid'; end if;
    if not found then
      if p_version <> 0 then return 'not-found'; end if;
      insert into public.workspace_catalogue_services (workspace_id, id, name, currency, unit_cents)
        values (p_workspace_id, p_service_id, trim(p_name), p_currency, p_unit_cents);
      return 'created';
    end if;
    if existing.archived_at is not null then return 'conflict'; end if;
    if (existing.name, existing.currency, existing.unit_cents) = (trim(p_name), p_currency, p_unit_cents) then return 'unchanged'; end if;
    if existing.version <> p_version then return 'conflict'; end if;
    update public.workspace_catalogue_services set name = trim(p_name), currency = p_currency,
      unit_cents = p_unit_cents, version = existing.version + 1 where (workspace_id, id) = (p_workspace_id, p_service_id);
    return 'saved';
  end if;

  if not found then return 'not-found'; end if;
  if existing.version <> p_version then return 'conflict'; end if;
  if (p_action = 'archive') = (existing.archived_at is not null) then return 'unchanged'; end if;
  update public.workspace_catalogue_services set archived_at = case when p_action = 'archive' then clock_timestamp() end,
    version = existing.version + 1 where (workspace_id, id) = (p_workspace_id, p_service_id);
  return 'saved';
end;
$$;

revoke all on function public.save_catalogue_service(uuid, uuid, uuid, integer, text, text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_catalogue_service(uuid, uuid, uuid, integer, text, text, text, integer) to service_role;
