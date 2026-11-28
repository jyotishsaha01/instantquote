create function private.validate_workspace_time_zone() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from pg_catalog.pg_timezone_names
    where lower(name) = lower(new.time_zone)
  ) then
    raise check_violation using message = 'Choose a valid IANA time zone.';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_workspace_time_zone() from public, anon, authenticated, service_role;
create trigger validate_workspace_time_zone
before insert or update of time_zone on public.workspaces
for each row execute function private.validate_workspace_time_zone();

-- Earlier versions have no recorded publication time zone.
alter table public.workspace_quote_versions add column time_zone text;
grant select (time_zone) on public.workspaces to service_role;

create function private.capture_quote_version_time_zone() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- The publication transaction already holds the workspace lock.
  select time_zone into strict new.time_zone from public.workspaces where id = new.workspace_id;
  return new;
end;
$$;

revoke all on function private.capture_quote_version_time_zone() from public, anon, authenticated, service_role;
create trigger capture_quote_version_time_zone
before insert on public.workspace_quote_versions
for each row execute function private.capture_quote_version_time_zone();
