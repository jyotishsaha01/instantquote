create table public.workspace_quotation_outcome_events (
  workspace_id uuid not null,
  quotation_id uuid not null,
  revision integer not null,
  event_version integer not null check (event_version > 0),
  previous_status text not null check (previous_status in ('open','won','declined','lost')),
  status text not null check (status in ('open','won','declined','lost') and status <> previous_status),
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by uuid not null,
  primary key (workspace_id, quotation_id, event_version),
  foreign key (workspace_id, quotation_id, revision)
    references public.workspace_quotation_versions(workspace_id, id, revision) on delete cascade
);
create index quotation_outcome_revision on public.workspace_quotation_outcome_events (workspace_id, quotation_id, revision);
alter table public.workspace_quotation_outcome_events enable row level security;
revoke all on public.workspace_quotation_outcome_events from public, anon, authenticated, service_role;
grant select, insert on public.workspace_quotation_outcome_events to service_role;

create function public.record_quotation_outcome(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_revision integer, p_version integer, p_status text
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  active_revision integer;
  previous public.workspace_quotation_outcome_events%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  select revision into active_revision from public.workspace_quotation_versions
    where workspace_id = p_workspace_id and id = p_quotation_id order by revision desc limit 1;
  if not found then return 'not-found'; end if;
  if active_revision is distinct from p_revision then return 'conflict'; end if;

  select * into previous from public.workspace_quotation_outcome_events
    where workspace_id = p_workspace_id and quotation_id = p_quotation_id order by event_version desc limit 1;
  if coalesce(previous.event_version, 0) is distinct from p_version then return 'conflict'; end if;
  if coalesce(previous.status, 'open') is distinct from p_status then
    insert into public.workspace_quotation_outcome_events
      (workspace_id, quotation_id, revision, event_version, previous_status, status, recorded_by)
    values (p_workspace_id, p_quotation_id, active_revision, p_version + 1, coalesce(previous.status, 'open'), p_status, p_actor_id);
  end if;
  return 'saved';
end;
$$;

revoke all on function public.record_quotation_outcome(uuid, uuid, uuid, integer, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_quotation_outcome(uuid, uuid, uuid, integer, integer, text) to service_role;
