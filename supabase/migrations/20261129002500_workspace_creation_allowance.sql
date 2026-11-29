-- Attribute creation to the earliest surviving owner of each legacy workspace.
-- Transferring or leaving a workspace must not renew its creator's allowance.
create table private.workspace_creations (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  creator_id uuid references auth.users(id) on delete set null
);
alter table private.workspace_creations enable row level security;
revoke all on private.workspace_creations from public, anon, authenticated, service_role;
create index workspace_creations_creator_idx on private.workspace_creations (creator_id);

insert into private.workspace_creations (workspace_id, creator_id)
select distinct on (m.workspace_id) m.workspace_id, m.user_id
from public.workspace_memberships m where m.role = 'owner'
order by m.workspace_id, m.created_at, m.user_id;

create or replace function private.workspace_creation_allowed(p_actor uuid, p_settings jsonb) returns boolean
language sql stable security invoker set search_path = '' as $$
  select count(*) < case
    when jsonb_typeof(p_settings -> 'workspace_creation_allowance') = 'number'
      and p_settings ->> 'workspace_creation_allowance' ~ '^[1-9][0-9]{0,8}$'
    then (p_settings ->> 'workspace_creation_allowance')::integer
    else 1 end
  from private.workspace_creations where creator_id = p_actor;
$$;

-- Both creation routines hold the verified account row lock. Record their
-- creation in the same transaction even when an older client uses onboarding.
create function private.record_workspace_creation() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  settings jsonb;
begin
  if actor is null then return new; end if;
  select raw_app_meta_data into settings from auth.users
    where id = actor and email_confirmed_at is not null;
  if not found or not private.workspace_creation_allowed(actor, settings) then
    raise insufficient_privilege using message = 'Workspace creation is unavailable';
  end if;
  insert into private.workspace_creations (workspace_id, creator_id) values (new.id, actor);
  return new;
end;
$$;
revoke all on function private.record_workspace_creation() from public, anon, authenticated, service_role;
create trigger record_workspace_creation after insert on public.workspaces
for each row execute function private.record_workspace_creation();
