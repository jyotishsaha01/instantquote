create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 70),
  contact_email text not null default '' check (
    char_length(contact_email) <= 160 and (contact_email = '' or contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  ),
  locale text not null default 'en-US' check (locale ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,4}$'),
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  currency text not null default 'USD' check (currency in ('USD', 'GBP', 'EUR', 'AUD')),
  brand_color text not null default '#225642' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_path text check (
    logo_path is null or (split_part(logo_path, '/', 1) = id::text
      and logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$')
  ),
  created_at timestamptz not null default now()
);

create table public.workspace_memberships (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role = 'owner'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_memberships_user_id_idx on public.workspace_memberships (user_id);

alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;
revoke all on public.workspaces, public.workspace_memberships from public, anon, authenticated;
grant select on public.workspaces, public.workspace_memberships to authenticated;
grant update (name, contact_email, locale, time_zone, currency, brand_color) on public.workspaces to authenticated;
grant select on public.workspaces to service_role;
grant update (logo_path) on public.workspaces to service_role;

create policy memberships_read_own on public.workspace_memberships
  for select to authenticated using (user_id = (select auth.uid()));

create policy workspace_read_member on public.workspaces for select to authenticated using (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspaces.id and m.user_id = (select auth.uid()))
);
create policy workspace_update_owner on public.workspaces for update to authenticated using (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspaces.id and m.user_id = (select auth.uid()) and m.role = 'owner')
) with check (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspaces.id and m.user_id = (select auth.uid()) and m.role = 'owner')
);

-- Serialize retries for one identity without limiting future agency memberships.
create function private.create_initial_workspace(
  p_name text, p_contact_email text, p_locale text, p_time_zone text, p_currency text, p_brand_color text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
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
revoke all on function private.create_initial_workspace(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function private.create_initial_workspace(text, text, text, text, text, text) to authenticated;

create function public.create_initial_workspace(
  p_name text, p_contact_email text, p_locale text, p_time_zone text, p_currency text, p_brand_color text
) returns uuid
language sql security invoker set search_path = '' as $$
  select private.create_initial_workspace(p_name, p_contact_email, p_locale, p_time_zone, p_currency, p_brand_color);
$$;
revoke all on function public.create_initial_workspace(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_initial_workspace(text, text, text, text, text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('workspace-logos', 'workspace-logos', false, 256000, array['image/webp']);

-- There is no direct write policy. The authorized app route decodes and re-encodes uploads.
create policy workspace_logos_read_member on storage.objects for select to authenticated using (
  bucket_id = 'workspace-logos' and exists (
    select 1 from public.workspace_memberships as m
    where m.workspace_id::text = (storage.foldername(name))[1] and m.user_id = (select auth.uid())
  )
);
