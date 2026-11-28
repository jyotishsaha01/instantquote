alter table public.workspaces add column quote_form_publish_limit integer
  check (quote_form_publish_limit >= 0);

create table public.workspace_quote_forms (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  slug text not null unique default ('q-' || replace(gen_random_uuid()::text, '-', '')),
  last_version integer not null default 0 check (last_version >= 0),
  published_version integer,
  created_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, id),
  check (slug ~ '^q-[0-9a-f]{32}$'),
  check (published_version is null or published_version between 1 and last_version)
);

insert into public.workspace_quote_forms (workspace_id, id)
  select workspace_id, workspace_id from public.workspace_quote_drafts;
alter table public.workspace_quote_drafts add column form_id uuid;
update public.workspace_quote_drafts set form_id = workspace_id;
alter table public.workspace_quote_drafts alter column form_id set not null,
  drop constraint workspace_quote_drafts_pkey,
  add primary key (workspace_id, form_id),
  add foreign key (workspace_id, form_id) references public.workspace_quote_forms(workspace_id, id) on delete cascade;
grant insert (form_id) on public.workspace_quote_drafts to service_role;

create table public.workspace_quote_versions (
  workspace_id uuid not null,
  form_id uuid not null,
  version integer not null check (version > 0),
  draft_revision integer not null check (draft_revision > 0),
  configuration jsonb not null check (jsonb_typeof(configuration) = 'object'
    and configuration ? 'schemaVersion' and configuration -> 'schemaVersion' = '1'::jsonb
    and octet_length(configuration::text) <= 65536),
  business_name text not null,
  brand_color text not null check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  currency text not null check (currency in ('USD','GBP','EUR','AUD')),
  logo_path text check (logo_path is null or split_part(logo_path, '/', 1) = workspace_id::text),
  restored_from integer,
  created_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, form_id, version),
  foreign key (workspace_id, form_id) references public.workspace_quote_forms(workspace_id, id) on delete cascade,
  foreign key (workspace_id, form_id, restored_from) references public.workspace_quote_versions(workspace_id, form_id, version),
  check (restored_from is null or restored_from < version)
);

alter table public.workspace_quote_forms add foreign key (workspace_id, id, published_version)
  references public.workspace_quote_versions(workspace_id, form_id, version);
create index workspace_quote_forms_active on public.workspace_quote_forms(workspace_id) where published_version is not null;
create index workspace_quote_versions_logo on public.workspace_quote_versions(logo_path) where logo_path is not null;

alter table public.workspace_quote_forms enable row level security;
alter table public.workspace_quote_versions enable row level security;
revoke all on public.workspace_quote_forms, public.workspace_quote_versions from public, anon, authenticated, service_role;
grant select on public.workspace_quote_forms, public.workspace_quote_versions to authenticated, service_role;
grant insert(workspace_id, id), update(last_version, published_version) on public.workspace_quote_forms to service_role;
grant insert on public.workspace_quote_versions to service_role;
grant select (name, brand_color, currency, quote_form_publish_limit) on public.workspaces to service_role;

create policy quote_forms_read_member on public.workspace_quote_forms for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quote_forms.workspace_id and m.user_id = (select auth.uid()))
);
create policy quote_versions_read_member on public.workspace_quote_versions for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quote_versions.workspace_id and m.user_id = (select auth.uid()))
);

-- All form writes serialize with membership and branding changes for this workspace.
create function public.lock_workspace_quote_editor(p_workspace_id uuid, p_actor_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = p_workspace_id for no key update;
  return found and exists (select 1 from public.workspace_memberships
    where workspace_id = p_workspace_id and user_id = p_actor_id and role in ('owner', 'admin'));
end;
$$;

create function public.save_quote_form_draft(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_revision integer, p_configuration jsonb
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return 'forbidden';
  end if;
  if p_revision = 0 and p_form_id = p_workspace_id then
    insert into public.workspace_quote_forms (workspace_id, id)
    values (p_workspace_id, p_form_id) on conflict (workspace_id, id) do nothing;
  end if;
  if not exists (select 1 from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id) then
    return 'not-found';
  end if;
  if p_revision = 0 then
    insert into public.workspace_quote_drafts (workspace_id, form_id, configuration, revision)
    values (p_workspace_id, p_form_id, p_configuration, 1)
    on conflict (workspace_id, form_id) do nothing;
  else
    update public.workspace_quote_drafts set configuration = p_configuration,
      revision = revision + 1, updated_at = clock_timestamp()
    where workspace_id = p_workspace_id and form_id = p_form_id and revision = p_revision;
  end if;
  return case when found then 'saved' else 'conflict' end;
end;
$$;

create or replace function public.save_workspace_quote_draft(
  p_workspace_id uuid, p_actor_id uuid, p_revision integer, p_configuration jsonb
) returns text language sql security invoker set search_path = '' as $$
  select public.save_quote_form_draft(p_workspace_id, p_actor_id, p_workspace_id, p_revision, p_configuration);
$$;

create function public.create_quote_form(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_configuration jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return false;
  end if;
  insert into public.workspace_quote_forms (workspace_id, id) values (p_workspace_id, p_form_id);
  insert into public.workspace_quote_drafts (workspace_id, form_id, configuration, revision)
    values (p_workspace_id, p_form_id, p_configuration, 1);
  return true;
end;
$$;

create function public.change_quote_publication(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_action text,
  p_last_version integer, p_published_version integer, p_revision integer, p_restore_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  source public.workspace_quote_versions%rowtype;
  cap integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return 'forbidden';
  end if;
  select * into selected from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id;
  if not found then return 'not-found'; end if;
  if selected.last_version is distinct from p_last_version or selected.published_version is distinct from p_published_version then
    return 'conflict';
  end if;

  if p_action = 'archive' then
    update public.workspace_quote_forms set published_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
    return 'saved';
  elsif p_action = 'publish' then
    select d.configuration,d.revision,w.name,w.brand_color,
      coalesce(d.configuration ->> 'currencyOverride', w.currency),w.logo_path
    into source.configuration,source.draft_revision,source.business_name,source.brand_color,source.currency,source.logo_path
    from public.workspace_quote_drafts d join public.workspaces w on w.id = d.workspace_id
    where d.workspace_id = p_workspace_id and d.form_id = p_form_id and d.revision = p_revision;
    if not found then return 'conflict'; end if;
  elsif p_action = 'restore' then
    select * into source from public.workspace_quote_versions
      where workspace_id = p_workspace_id and form_id = p_form_id and version = p_restore_version;
    if not found then return 'not-found'; end if;
  else
    return 'invalid';
  end if;

  if selected.published_version is null then
    select quote_form_publish_limit into cap from public.workspaces where id = p_workspace_id;
    if cap is not null and (select count(*) from public.workspace_quote_forms
      where workspace_id = p_workspace_id and published_version is not null) >= cap then
      return 'limit';
    end if;
  end if;

  insert into public.workspace_quote_versions
    (workspace_id, form_id, version, draft_revision, configuration, business_name, brand_color, currency, logo_path, restored_from)
  values (p_workspace_id, p_form_id, selected.last_version + 1, source.draft_revision, source.configuration,
    source.business_name, source.brand_color, source.currency, source.logo_path,
    case when p_action = 'restore' then p_restore_version end);
  update public.workspace_quote_forms set last_version = selected.last_version + 1, published_version = selected.last_version + 1
    where workspace_id = p_workspace_id and id = p_form_id;
  return 'saved';
end;
$$;

create function public.current_workspace_quote(p_slug text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('configuration', v.configuration, 'version', v.version,
    'business', v.business_name, 'color', v.brand_color, 'currency', v.currency, 'logoPath', v.logo_path)
  from public.workspace_quote_forms f join public.workspace_quote_versions v
    on (v.workspace_id, v.form_id, v.version) = (f.workspace_id, f.id, f.published_version)
  where f.slug = p_slug;
$$;

revoke all on function public.lock_workspace_quote_editor(uuid, uuid),
  public.save_quote_form_draft(uuid, uuid, uuid, integer, jsonb), public.create_quote_form(uuid, uuid, uuid, jsonb),
  public.change_quote_publication(uuid, uuid, uuid, text, integer, integer, integer, integer), public.current_workspace_quote(text)
  from public, anon, authenticated, service_role;
grant execute on function public.lock_workspace_quote_editor(uuid, uuid),
  public.save_quote_form_draft(uuid, uuid, uuid, integer, jsonb), public.create_quote_form(uuid, uuid, uuid, jsonb),
  public.change_quote_publication(uuid, uuid, uuid, text, integer, integer, integer, integer), public.current_workspace_quote(text)
  to service_role;
