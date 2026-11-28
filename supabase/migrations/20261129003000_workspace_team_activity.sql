create table private.workspace_team_activity (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null,
  member_id uuid,
  invitation_id uuid,
  action text not null check (action in ('invited', 'resent', 'cancelled', 'accepted', 'owner_assigned', 'role_changed', 'removed', 'left')),
  previous_role text,
  new_role text
);
alter table private.workspace_team_activity enable row level security;
revoke all on private.workspace_team_activity from public, anon, authenticated, service_role;
create index workspace_team_activity_recent_idx on private.workspace_team_activity (workspace_id, occurred_at desc, id desc);

-- Existing team, ownership transfer and leave routines already serialize and
-- authorize these writes. Capture the membership change in their transaction.
create function private.record_workspace_membership_activity() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then return null; end if;
  if tg_op = 'INSERT' and new.role = 'owner' then
    insert into private.workspace_team_activity (workspace_id, actor_id, member_id, action, new_role)
      values (new.workspace_id, actor, new.user_id, 'owner_assigned', new.role);
  elsif tg_op = 'UPDATE' and new.role is distinct from old.role then
    insert into private.workspace_team_activity (workspace_id, actor_id, member_id, action, previous_role, new_role)
      values (new.workspace_id, actor, new.user_id, 'role_changed', old.role, new.role);
  elsif tg_op = 'DELETE' and exists (select 1 from public.workspaces where id = old.workspace_id) then
    insert into private.workspace_team_activity (workspace_id, actor_id, member_id, action, previous_role)
      values (old.workspace_id, actor, old.user_id, case when actor = old.user_id then 'left' else 'removed' end, old.role);
  end if;
  return null;
end;
$$;
revoke all on function private.record_workspace_membership_activity() from public, anon, authenticated, service_role;
create trigger record_workspace_membership_activity after insert or update of role or delete on public.workspace_memberships
for each row execute function private.record_workspace_membership_activity();

create function private.lock_workspace_for_owner(p_workspace_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.workspaces w where w.id = p_workspace_id and private.is_workspace_owner(w.id) for no key update;
  return found and private.is_workspace_owner(p_workspace_id);
end;
$$;
revoke all on function private.lock_workspace_for_owner(uuid) from public, anon, authenticated, service_role;

create or replace function private.workspace_team(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_workspace_owner(p_workspace_id) then return null; end if;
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
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id::text, 'action', l.action, 'occurredAt', l.occurred_at,
        'actorEmail', actor.email, 'subjectEmail', coalesce(member.email, invite.email),
        'previousRole', l.previous_role, 'newRole', l.new_role) order by l.occurred_at desc, l.id desc)
      from (
        select * from private.workspace_team_activity
        where workspace_id = p_workspace_id order by occurred_at desc, id desc limit 25
      ) l
      left join auth.users actor on actor.id = l.actor_id
      left join auth.users member on member.id = l.member_id
      left join public.workspace_invitations invite on invite.workspace_id = l.workspace_id and invite.id = l.invitation_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function private.change_workspace_team(
  p_workspace_id uuid, p_action text, p_target_id uuid, p_role text, p_email text, p_token_hash text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target_role text;
  invitation_id uuid;
  changed_at timestamptz;
begin
  if not private.lock_workspace_for_owner(p_workspace_id) then return 'forbidden'; end if;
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
    ) then return 'existing-member'; end if;
    if exists (
      select 1 from public.workspace_invitations i where i.workspace_id = p_workspace_id
        and i.email = p_email and i.issued_at > changed_at - interval '60 seconds'
    ) then return 'invite-limit'; end if;
    if exists (
      select 1 from public.workspace_invitations i where i.workspace_id = p_workspace_id
        and i.email = p_email and i.closed_at is null and i.expires_at > changed_at
    ) then return 'pending-invitation'; end if;
    if (
      select count(*) from public.workspace_invitations where workspace_id = p_workspace_id
        and closed_at is null and expires_at > changed_at
    ) >= 50 then return 'invite-limit'; end if;
    insert into public.workspace_invitations (workspace_id, email, role, token_hash, issued_at, expires_at)
      values (p_workspace_id, p_email, p_role, decode(p_token_hash, 'hex'), changed_at, changed_at + interval '7 days')
    on conflict (workspace_id, email) do update set
      role = excluded.role, token_hash = excluded.token_hash, issued_at = excluded.issued_at,
      expires_at = excluded.expires_at, closed_at = null
    returning id into invitation_id;
    insert into private.workspace_team_activity (workspace_id, actor_id, invitation_id, action, new_role)
      values (p_workspace_id, actor, invitation_id, 'invited', p_role);
    return 'ok';
  end if;

  if p_action = 'revoke' then
    update public.workspace_invitations set closed_at = changed_at
    where workspace_id = p_workspace_id and id = p_target_id and closed_at is null and expires_at > changed_at
    returning role into target_role;
    if not found then return 'not-found'; end if;
    insert into private.workspace_team_activity (workspace_id, actor_id, invitation_id, action, previous_role)
      values (p_workspace_id, actor, p_target_id, 'cancelled', target_role);
    return 'ok';
  end if;

  if p_action is null or p_action not in ('role', 'remove') or
    (p_action = 'role' and (p_role is null or p_role not in ('owner', 'admin', 'member'))) then
    return 'invalid';
  end if;
  select role into target_role from public.workspace_memberships
    where workspace_id = p_workspace_id and user_id = p_target_id;
  if not found then return 'not-found'; end if;
  if target_role = 'owner' and (p_action = 'remove' or p_role <> 'owner') and not exists (
    select 1 from public.workspace_memberships where workspace_id = p_workspace_id
      and role = 'owner' and user_id <> p_target_id
  ) then return 'last-owner'; end if;
  if p_action = 'remove' then
    delete from public.workspace_memberships where workspace_id = p_workspace_id and user_id = p_target_id;
  else
    update public.workspace_memberships set role = p_role where workspace_id = p_workspace_id and user_id = p_target_id;
  end if;
  return 'ok';
end;
$$;

create function private.resend_workspace_invitation(p_workspace_id uuid, p_invitation_id uuid, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  invitation public.workspace_invitations;
  changed_at timestamptz;
begin
  if not private.lock_workspace_for_owner(p_workspace_id) then return jsonb_build_object('status', 'forbidden'); end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'invalid'); end if;
  changed_at := clock_timestamp();
  select * into invitation from public.workspace_invitations
    where id = p_invitation_id and workspace_id = p_workspace_id and closed_at is null and expires_at > changed_at;
  if not found then return jsonb_build_object('status', 'not-found'); end if;
  if invitation.issued_at > changed_at - interval '60 seconds' then return jsonb_build_object('status', 'invite-limit'); end if;
  if exists (
    select 1 from public.workspace_memberships m join auth.users u on u.id = m.user_id
    where m.workspace_id = p_workspace_id and lower(u.email) = invitation.email
  ) then return jsonb_build_object('status', 'existing-member'); end if;
  update public.workspace_invitations set token_hash = decode(p_token_hash, 'hex'), issued_at = changed_at,
    expires_at = changed_at + interval '7 days' where id = invitation.id and workspace_id = p_workspace_id;
  insert into private.workspace_team_activity (workspace_id, actor_id, invitation_id, action, new_role)
    values (p_workspace_id, auth.uid(), invitation.id, 'resent', invitation.role);
  return jsonb_build_object('status', 'ok', 'email', invitation.email);
end;
$$;

create function public.resend_workspace_invitation(p_workspace_id uuid, p_invitation_id uuid, p_token_hash text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.resend_workspace_invitation(p_workspace_id, p_invitation_id, p_token_hash);
$$;
revoke all on function private.resend_workspace_invitation(uuid, uuid, text), public.resend_workspace_invitation(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function private.resend_workspace_invitation(uuid, uuid, text), public.resend_workspace_invitation(uuid, uuid, text)
  to authenticated;

create or replace function private.accept_workspace_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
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
