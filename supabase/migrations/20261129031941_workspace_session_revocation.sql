-- REST and Storage can still validate a signed access token after Auth has
-- revoked its session. Require the live provider session at the membership boundary.
create function private.active_workspace_actor() returns uuid
language sql stable security definer set search_path = '' as $$
  with claims as (
    select (select auth.uid()) as actor, (select auth.jwt()) ->> 'session_id' as session_id
  )
  select s.user_id from claims c
  join auth.sessions s on s.id = case
    when c.session_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.session_id::uuid
  end and s.user_id = c.actor
  join auth.users u on u.id = s.user_id and u.email_confirmed_at is not null
  where s.not_after is null or s.not_after > statement_timestamp();
$$;
revoke all on function private.active_workspace_actor() from public, anon, authenticated, service_role;
grant execute on function private.active_workspace_actor() to authenticated;

-- All private workspace data and the private logo policy resolve through membership.
alter policy memberships_read_own on public.workspace_memberships
  using (user_id = (select private.active_workspace_actor()));
alter policy workspace_preference_read_own on public.workspace_preferences
  using (user_id = (select private.active_workspace_actor()));

-- Privileged team and creation routines do not see membership RLS. Recheck the
-- same session there before looking up or changing workspace membership.

create or replace function private.is_workspace_owner(p_workspace_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.workspace_memberships m join auth.users u on u.id = m.user_id
    where m.workspace_id = p_workspace_id and m.user_id = (select private.active_workspace_actor())
      and m.role = 'owner' and u.email_confirmed_at is not null
  );
$$;

create or replace function private.create_initial_workspace(
  p_name text, p_contact_email text, p_locale text, p_time_zone text, p_currency text, p_brand_color text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.active_workspace_actor();
  workspace uuid;
begin
  perform 1 from auth.users where id = actor and email_confirmed_at is not null for update;
  if not found then
    raise exception 'Verified account required' using errcode = '42501';
  end if;

  select workspace_id into workspace from public.workspace_memberships
    where user_id = actor order by created_at, workspace_id limit 1;
  if found then
    return workspace;
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Invalid time zone' using errcode = '22023';
  end if;

  insert into public.workspaces (name, contact_email, locale, time_zone, currency, brand_color)
    values (btrim(p_name), p_contact_email, p_locale, p_time_zone, p_currency, p_brand_color)
    returning id into workspace;
  insert into public.workspace_memberships (workspace_id, user_id, role)
    values (workspace, actor, 'owner');
  return workspace;
end;
$$;

create or replace function private.can_create_workspace() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.workspace_creation_allowed(u.id, u.raw_app_meta_data) from auth.users u
    where u.id = (select private.active_workspace_actor()) and u.email_confirmed_at is not null
  ), false);
$$;

create or replace function private.create_workspace(
  p_id uuid, p_name text, p_contact_email text, p_locale text, p_time_zone text,
  p_currency text, p_brand_color text, p_industry text, p_country_code text, p_website_url text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.active_workspace_actor();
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

create or replace function private.change_workspace_membership(p_workspace_id uuid, p_action text, p_target_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.active_workspace_actor();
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

create or replace function private.accept_workspace_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.active_workspace_actor();
  actor_email text;
  hashed_token bytea;
  workspace uuid;
  invitation_id uuid;
  invitation_role text;
  accepted_role text;
begin
  if actor is null or p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select lower(email) into actor_email from auth.users where id = actor and email_confirmed_at is not null for share;
  if actor_email is null then return null; end if;
  hashed_token := sha256(convert_to(p_token, 'UTF8'));
  select workspace_id into workspace from public.workspace_invitations
    where token_hash = hashed_token and email = actor_email and closed_at is null and expires_at > clock_timestamp();
  if not found then return null; end if;
  perform 1 from public.workspaces where id = workspace for no key update;
  if not found then return null; end if;
  update public.workspace_invitations set closed_at = clock_timestamp()
    where workspace_id = workspace and token_hash = hashed_token and email = actor_email
      and closed_at is null and expires_at > clock_timestamp()
    returning id, role into invitation_id, invitation_role;
  if not found then return null; end if;
  insert into public.workspace_memberships (workspace_id, user_id, role) values (workspace, actor, invitation_role)
    on conflict (workspace_id, user_id) do nothing;
  select role into strict accepted_role from public.workspace_memberships where workspace_id = workspace and user_id = actor;
  insert into public.workspace_preferences (user_id, workspace_id) values (actor, workspace)
    on conflict (user_id) do update set workspace_id = excluded.workspace_id;
  insert into private.workspace_team_activity (workspace_id, actor_id, member_id, invitation_id, action, new_role)
    values (workspace, actor, actor, invitation_id, 'accepted', accepted_role);
  return workspace;
end;
$$;
