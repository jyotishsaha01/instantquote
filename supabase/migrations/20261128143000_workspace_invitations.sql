create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (char_length(email) <= 160 and email = lower(email)
    and email ~ '^[^[:space:]@<>,;:()"]+@[^[:space:]@<>,;:()"]+\.[^[:space:]@<>,;:()"]+$'),
  role text not null check (role in ('admin', 'member')),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  closed_at timestamptz,
  unique (workspace_id, email)
);
alter table public.workspace_invitations enable row level security;
revoke all on public.workspace_invitations from public, anon, authenticated, service_role;

-- The private functions reach Auth email addresses and write rows with no client DML grants.
create function private.is_workspace_owner(p_workspace_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.workspace_memberships m join auth.users u on u.id = m.user_id
    where m.workspace_id = p_workspace_id and m.user_id = (select auth.uid())
      and m.role = 'owner' and u.email_confirmed_at is not null
  );
$$;
revoke all on function private.is_workspace_owner(uuid) from public, anon, authenticated, service_role;

create function private.workspace_team(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_workspace_owner(p_workspace_id) then
    return null;
  end if;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'email', u.email, 'role', m.role,
        'isSelf', m.user_id = (select auth.uid())) order by m.created_at, m.user_id)
      from public.workspace_memberships m join auth.users u on u.id = m.user_id
      where m.workspace_id = p_workspace_id
    ), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role,
        'expiresAt', i.expires_at) order by i.issued_at desc, i.id)
      from public.workspace_invitations i
      where i.workspace_id = p_workspace_id and i.closed_at is null and i.expires_at > now()
    ), '[]'::jsonb)
  );
end;
$$;

create function private.change_workspace_team(
  p_workspace_id uuid, p_action text, p_target_id uuid, p_role text, p_email text, p_token_hash text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target_role text;
  changed_at timestamptz;
begin
  -- A workspace lock serializes team writes and the check for a remaining owner.
  perform 1 from public.workspaces w where w.id = p_workspace_id and private.is_workspace_owner(w.id)
    for no key update;
  if not found or not private.is_workspace_owner(p_workspace_id) then
    return 'forbidden';
  end if;
  changed_at := clock_timestamp();

  if p_action = 'invite' then
    if p_role is null or p_role not in ('admin', 'member') or p_email is null or char_length(p_email) > 160
      or p_email <> lower(p_email)
      or p_email !~ '^[^[:space:]@<>,;:()"]+@[^[:space:]@<>,;:()"]+\.[^[:space:]@<>,;:()"]+$'
      or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
      return 'invalid';
    end if;
    if exists (
      select 1 from public.workspace_memberships m join auth.users u on u.id = m.user_id
      where m.workspace_id = p_workspace_id and lower(u.email) = p_email
    ) then
      return 'existing-member';
    end if;
    if exists (
      select 1 from public.workspace_invitations i where i.workspace_id = p_workspace_id
        and i.email = p_email and i.issued_at > changed_at - interval '60 seconds'
    ) or (
      select count(*) from public.workspace_invitations i where i.workspace_id = p_workspace_id
        and i.email <> p_email and i.closed_at is null and i.expires_at > changed_at
    ) >= 50 then
      return 'invite-limit';
    end if;
    insert into public.workspace_invitations (workspace_id, email, role, token_hash, issued_at, expires_at)
      values (p_workspace_id, p_email, p_role, decode(p_token_hash, 'hex'), changed_at, changed_at + interval '7 days')
    on conflict (workspace_id, email) do update set
      role = excluded.role, token_hash = excluded.token_hash, issued_at = excluded.issued_at,
      expires_at = excluded.expires_at, closed_at = null;
    return 'ok';
  end if;

  if p_action = 'revoke' then
    update public.workspace_invitations set closed_at = changed_at
    where workspace_id = p_workspace_id and id = p_target_id and closed_at is null and expires_at > changed_at;
    return case when found then 'ok' else 'not-found' end;
  end if;

  if p_action is null or p_action not in ('role', 'remove') or
    (p_action = 'role' and (p_role is null or p_role not in ('owner', 'admin', 'member'))) then
    return 'invalid';
  end if;
  select role into target_role from public.workspace_memberships
    where workspace_id = p_workspace_id and user_id = p_target_id;
  if not found then
    return 'not-found';
  end if;
  if target_role = 'owner' and (p_action = 'remove' or p_role <> 'owner') and not exists (
    select 1 from public.workspace_memberships where workspace_id = p_workspace_id
      and role = 'owner' and user_id <> p_target_id
  ) then
    return 'last-owner';
  end if;
  if p_action = 'remove' then
    delete from public.workspace_memberships where workspace_id = p_workspace_id and user_id = p_target_id;
  else
    update public.workspace_memberships set role = p_role where workspace_id = p_workspace_id and user_id = p_target_id;
  end if;
  return 'ok';
end;
$$;

create function private.accept_workspace_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_email text;
  hashed_token bytea;
  workspace uuid;
  invitation_role text;
begin
  if actor is null or p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select lower(email) into actor_email from auth.users where id = actor and email_confirmed_at is not null;
  if actor_email is null then
    return null;
  end if;
  hashed_token := sha256(convert_to(p_token, 'UTF8'));
  select workspace_id into workspace from public.workspace_invitations
    where token_hash = hashed_token and email = actor_email and closed_at is null and expires_at > clock_timestamp();
  if not found then
    return null;
  end if;
  perform 1 from public.workspaces where id = workspace for no key update;
  if not found then
    return null;
  end if;
  update public.workspace_invitations set closed_at = clock_timestamp()
    where workspace_id = workspace and token_hash = hashed_token and email = actor_email
      and closed_at is null and expires_at > clock_timestamp()
    returning role into invitation_role;
  if not found then
    return null;
  end if;
  insert into public.workspace_memberships (workspace_id, user_id, role) values (workspace, actor, invitation_role)
    on conflict (workspace_id, user_id) do nothing;
  return workspace;
end;
$$;

create function public.workspace_team(p_workspace_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.workspace_team(p_workspace_id);
$$;
create function public.change_workspace_team(
  p_workspace_id uuid, p_action text, p_target_id uuid, p_role text, p_email text, p_token_hash text
) returns text
language sql security invoker set search_path = '' as $$
  select private.change_workspace_team(p_workspace_id, p_action, p_target_id, p_role, p_email, p_token_hash);
$$;
create function public.accept_workspace_invitation(p_token text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.accept_workspace_invitation(p_token);
$$;

revoke all on function private.workspace_team(uuid), private.change_workspace_team(uuid, text, uuid, text, text, text),
  private.accept_workspace_invitation(text), public.workspace_team(uuid),
  public.change_workspace_team(uuid, text, uuid, text, text, text), public.accept_workspace_invitation(text)
  from public, anon, authenticated, service_role;
grant execute on function private.workspace_team(uuid), private.change_workspace_team(uuid, text, uuid, text, text, text),
  private.accept_workspace_invitation(text), public.workspace_team(uuid),
  public.change_workspace_team(uuid, text, uuid, text, text, text), public.accept_workspace_invitation(text)
  to authenticated;
