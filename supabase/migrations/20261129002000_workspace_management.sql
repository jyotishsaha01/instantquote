alter table public.workspaces
  add column industry text not null default '' check (char_length(industry) <= 80 and industry !~ '[[:cntrl:]]'),
  add column country_code text not null default '' check (country_code = '' or country_code ~ '^[A-Z]{2}$'),
  add column website_url text not null default '' check (
    website_url = '' or (char_length(website_url) <= 500 and website_url ~ '^https?://[^[:space:]]+$')
  );
grant update (industry, country_code, website_url) on public.workspaces to authenticated;

create table public.workspace_preferences (
  user_id uuid primary key default auth.uid(),
  workspace_id uuid not null,
  foreign key (workspace_id, user_id) references public.workspace_memberships(workspace_id, user_id) on delete cascade
);
alter table public.workspace_preferences enable row level security;
revoke all on public.workspace_preferences from public, anon, authenticated, service_role;
grant select, insert (user_id, workspace_id), update (workspace_id) on public.workspace_preferences to authenticated;
create policy workspace_preference_read_own on public.workspace_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy workspace_preference_insert_own on public.workspace_preferences for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.workspace_memberships m where m.user_id = (select auth.uid())
      and m.workspace_id = workspace_preferences.workspace_id
  ));
create policy workspace_preference_update_own on public.workspace_preferences for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.workspace_memberships m where m.user_id = (select auth.uid())
      and m.workspace_id = workspace_preferences.workspace_id
  ));

-- The default preserves first-workspace creation. Trusted account provisioning can
-- grant additional capacity. Read live app metadata, never user metadata or a client claim.
create function private.workspace_creation_allowed(p_actor uuid, p_settings jsonb) returns boolean
language sql stable security invoker set search_path = '' as $$
  select count(*) < case
    when jsonb_typeof(p_settings -> 'workspace_creation_allowance') = 'number'
      and p_settings ->> 'workspace_creation_allowance' ~ '^[1-9][0-9]{0,8}$'
    then (p_settings ->> 'workspace_creation_allowance')::integer
    else 1 end
  from public.workspace_memberships where user_id = p_actor and role = 'owner';
$$;
revoke all on function private.workspace_creation_allowed(uuid, jsonb) from public, anon, authenticated, service_role;

create function private.can_create_workspace() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.workspace_creation_allowed(u.id, u.raw_app_meta_data) from auth.users u
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  ), false);
$$;

-- The client-generated UUID is also the retry key. The same identity lock used by
-- initial onboarding serializes concurrent creation and allowance checks.
create function private.create_workspace(
  p_id uuid, p_name text, p_contact_email text, p_locale text, p_time_zone text,
  p_currency text, p_brand_color text, p_industry text, p_country_code text, p_website_url text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  settings jsonb;
begin
  select raw_app_meta_data into settings from auth.users
    where id = actor and email_confirmed_at is not null for update;
  if not found then
    raise insufficient_privilege using message = 'Verified account required';
  end if;
  if p_id is null or p_industry is null or btrim(p_industry) = ''
    or p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    raise invalid_parameter_value using message = 'Business industry and country are required';
  end if;
  if exists (select 1 from public.workspace_memberships
    where workspace_id = p_id and user_id = actor and role = 'owner') then
    return p_id;
  end if;
  if not private.workspace_creation_allowed(actor, settings) then
    raise insufficient_privilege using message = 'Workspace creation is unavailable';
  end if;
  insert into public.workspaces (id, name, contact_email, locale, time_zone, currency, brand_color, industry, country_code, website_url)
    values (p_id, btrim(p_name), p_contact_email, p_locale, p_time_zone, p_currency, p_brand_color, btrim(p_industry), p_country_code, p_website_url);
  insert into public.workspace_memberships (workspace_id, user_id, role) values (p_id, actor, 'owner');
  insert into public.workspace_preferences (user_id, workspace_id) values (actor, p_id)
    on conflict (user_id) do update set workspace_id = excluded.workspace_id;
  return p_id;
end;
$$;

-- Use the same workspace lock as the existing team and invitation routines so
-- concurrent ownership changes cannot remove every owner.
create function private.change_workspace_membership(p_workspace_id uuid, p_action text, p_target_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
begin
  perform 1 from public.workspaces w where w.id = p_workspace_id and exists (
    select 1 from public.workspace_memberships m where m.workspace_id = w.id and m.user_id = actor
  ) for no key update;
  if not found then return 'not-found'; end if;
  select m.role into actor_role from public.workspace_memberships m
    join auth.users u on u.id = m.user_id and u.email_confirmed_at is not null
    where m.workspace_id = p_workspace_id and m.user_id = actor;
  if not found then return 'not-found'; end if;

  if p_action = 'leave' then
    if actor_role = 'owner' and not exists (
      select 1 from public.workspace_memberships
      where workspace_id = p_workspace_id and role = 'owner' and user_id <> actor
    ) then return 'last-owner'; end if;
    delete from public.workspace_memberships where workspace_id = p_workspace_id and user_id = actor;
  elsif p_action = 'transfer' then
    if actor_role <> 'owner' then return 'forbidden'; end if;
    if p_target_id is null or p_target_id = actor then return 'invalid'; end if;
    update public.workspace_memberships m set role = 'owner' from auth.users u
      where m.workspace_id = p_workspace_id and m.user_id = p_target_id
        and u.id = m.user_id and u.email_confirmed_at is not null;
    if not found then return 'not-found'; end if;
    update public.workspace_memberships set role = 'admin' where workspace_id = p_workspace_id and user_id = actor;
  else
    return 'invalid';
  end if;
  return 'ok';
end;
$$;

create function public.can_create_workspace() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.can_create_workspace();
$$;
create function public.create_workspace(
  p_id uuid, p_name text, p_contact_email text, p_locale text, p_time_zone text,
  p_currency text, p_brand_color text, p_industry text, p_country_code text, p_website_url text
) returns uuid
language sql security invoker set search_path = '' as $$
  select private.create_workspace(p_id, p_name, p_contact_email, p_locale, p_time_zone,
    p_currency, p_brand_color, p_industry, p_country_code, p_website_url);
$$;
create function public.change_workspace_membership(p_workspace_id uuid, p_action text, p_target_id uuid) returns text
language sql security invoker set search_path = '' as $$
  select private.change_workspace_membership(p_workspace_id, p_action, p_target_id);
$$;
revoke all on function private.can_create_workspace(), public.can_create_workspace(),
  private.create_workspace(uuid, text, text, text, text, text, text, text, text, text),
  public.create_workspace(uuid, text, text, text, text, text, text, text, text, text),
  private.change_workspace_membership(uuid, text, uuid), public.change_workspace_membership(uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.can_create_workspace(), public.can_create_workspace(),
  private.create_workspace(uuid, text, text, text, text, text, text, text, text, text),
  public.create_workspace(uuid, text, text, text, text, text, text, text, text, text),
  private.change_workspace_membership(uuid, text, uuid), public.change_workspace_membership(uuid, text, uuid)
  to authenticated;
