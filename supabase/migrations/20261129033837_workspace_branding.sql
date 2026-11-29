create function private.valid_branding(value jsonb) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select jsonb_typeof(value) = 'object'
    and value - array['primary','secondary','background','text','font','button','cta'] = '{}'::jsonb
    and not exists (
      select 1 from jsonb_each(case when jsonb_typeof(value) = 'object' then value else '{}'::jsonb end) as item(key, content)
      where jsonb_typeof(content) <> 'string' or not coalesce(case
        when key in ('primary', 'secondary', 'background', 'text') then (content #>> '{}') ~ '^#[0-9a-fA-F]{6}$'
        when key = 'font' then (content #>> '{}') in ('sans','serif','mono')
        when key = 'button' then (content #>> '{}') in ('rounded','square','pill')
        when key = 'cta' then char_length(btrim(content #>> '{}')) between 1 and 40 and (content #>> '{}') !~ '[[:cntrl:]]'
        else false end, false)
    );
$$;
revoke all on function private.valid_branding(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.valid_branding(jsonb) to authenticated, service_role;

alter table public.workspaces
  add column branding jsonb not null default '{}' check (not (branding ? 'primary') and private.valid_branding(branding)),
  add column business_info jsonb not null default '{}' check (
    jsonb_typeof(business_info) = 'object'
    and business_info - array['phone','address','description','taxRegistration','validityDays','terms'] = '{}'::jsonb
    and (not (business_info ? 'phone') or coalesce(jsonb_typeof(business_info -> 'phone') = 'string'
      and (business_info ->> 'phone') ~ '^(\+?[0-9(). -]{4,40})?$', false))
    and (not (business_info ? 'address') or coalesce(jsonb_typeof(business_info -> 'address') = 'string'
      and char_length(business_info ->> 'address') <= 450, false))
    and (not (business_info ? 'description') or coalesce(jsonb_typeof(business_info -> 'description') = 'string'
      and char_length(business_info ->> 'description') <= 350, false))
    and (not (business_info ? 'taxRegistration') or coalesce(jsonb_typeof(business_info -> 'taxRegistration') = 'string'
      and char_length(business_info ->> 'taxRegistration') <= 100, false))
    and (not (business_info ? 'terms') or coalesce(jsonb_typeof(business_info -> 'terms') = 'string'
      and char_length(business_info ->> 'terms') <= 2000, false))
    and (not (business_info ? 'validityDays') or coalesce(case
      when jsonb_typeof(business_info -> 'validityDays') = 'number' and (business_info ->> 'validityDays') ~ '^[0-9]{1,3}$'
      then (business_info ->> 'validityDays')::integer between 0 and 365 end, false))
  ),
  add column cover_path text check (cover_path is null or (
    split_part(cover_path, '/', 1) = id::text and cover_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
  ));
grant update (branding, business_info) on public.workspaces to authenticated;
grant select (branding, business_info, cover_path, website_url), update (cover_path) on public.workspaces to service_role;

alter table public.workspace_quote_drafts add constraint quote_draft_appearance_check
  check (not (configuration ? 'appearance') or coalesce(private.valid_branding(configuration -> 'appearance'), false));
alter table public.workspace_quote_versions
  add column branding jsonb check (branding is null or private.valid_branding(branding)),
  add column cover_path text check (cover_path is null or split_part(cover_path, '/', 1) = workspace_id::text),
  add column business_description text;

create index workspace_cover_path_idx on public.workspaces (cover_path) where cover_path is not null;
create index quote_version_cover_idx on public.workspace_quote_versions (workspace_id, cover_path) where cover_path is not null;
create index quotation_snapshot_cover_idx on public.workspace_quotation_versions
  (workspace_id, (snapshot ->> 'coverPath')) where (snapshot ->> 'coverPath') is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('workspace-covers', 'workspace-covers', false, 1000000, array['image/webp']);

create policy workspace_cover_download_member on storage.objects for select to authenticated using (
  bucket_id = 'workspace-covers'
  and (select storage.allow_any_operation(array['object.get_authenticated_info', 'object.get_authenticated']))
  and exists (select 1 from public.workspaces w where w.cover_path = objects.name)
);

create function public.replace_workspace_cover(p_workspace_id uuid, p_actor_id uuid, p_previous_path text, p_new_path text)
returns boolean language sql security invoker set search_path = '' as $$
  with updated as (
    update public.workspaces w set cover_path = p_new_path
    where w.id = p_workspace_id and w.cover_path is not distinct from p_previous_path
      and exists (select 1 from public.workspace_memberships m
        where m.workspace_id = w.id and m.user_id = p_actor_id and m.role in ('owner','admin'))
    returning 1
  )
  select exists (select 1 from updated);
$$;
revoke all on function public.replace_workspace_cover(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.replace_workspace_cover(uuid, uuid, text, text) to service_role;

-- The publication transaction has already locked the workspace. Retain exact
-- historical appearance on restore, including legacy versions with no theme.
create function private.snapshot_form_branding() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.restored_from is not null then
    select v.branding, v.cover_path, v.business_description
      into strict new.branding, new.cover_path, new.business_description
      from public.workspace_quote_versions v
      where (v.workspace_id, v.form_id, v.version) = (new.workspace_id, new.form_id, new.restored_from);
  else
    select jsonb_build_object('primary', new.brand_color) || w.branding || coalesce(new.configuration -> 'appearance', '{}'::jsonb),
      w.cover_path, nullif(w.business_info ->> 'description', '')
      into strict new.branding, new.cover_path, new.business_description
      from public.workspaces w where w.id = new.workspace_id;
    new.brand_color := new.branding ->> 'primary';
  end if;
  return new;
end;
$$;
revoke all on function private.snapshot_form_branding() from public, anon, authenticated, service_role;
create trigger snapshot_form_branding before insert on public.workspace_quote_versions
for each row execute function private.snapshot_form_branding();

create or replace function public.current_workspace_quote(p_slug text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('configuration', v.configuration, 'version', v.version,
    'business', v.business_name, 'color', v.brand_color, 'currency', v.currency, 'logoPath', v.logo_path,
    'branding', v.branding, 'coverPath', v.cover_path, 'description', v.business_description)
  from public.workspace_quote_forms f join public.workspace_quote_versions v
    on (v.workspace_id, v.form_id, v.version) = (f.workspace_id, f.id, f.published_version)
  where f.slug = p_slug;
$$;

create function private.snapshot_issued_branding() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  theme jsonb;
  cover text;
  details jsonb;
begin
  -- A new revision copies the earlier immutable snapshot.
  if new.revision > 1 then return new; end if;
  select jsonb_strip_nulls(jsonb_build_object(
    'address', nullif(w.business_info ->> 'address', ''), 'taxRegistration', nullif(w.business_info ->> 'taxRegistration', ''),
    'website', nullif(w.website_url, '')
  )) into strict details from public.workspaces w where w.id = new.workspace_id;
  if new.enquiry_id is null then
    select jsonb_build_object('primary', w.brand_color) || w.branding, w.cover_path
      into strict theme, cover from public.workspaces w where w.id = new.workspace_id;
  else
    select v.branding, v.cover_path into strict theme, cover
    from public.workspace_quote_enquiries e join public.workspace_quote_versions v
      on (v.workspace_id, v.form_id, v.version) = (e.workspace_id, e.form_id, e.quote_version)
    where (e.workspace_id, e.id) = (new.workspace_id, new.enquiry_id);
  end if;
  new.snapshot := new.snapshot || jsonb_strip_nulls(jsonb_build_object('branding', theme, 'coverPath', cover,
    'businessDetails', case when details <> '{}'::jsonb then details end));
  return new;
end;
$$;
revoke all on function private.snapshot_issued_branding() from public, anon, authenticated, service_role;
create trigger snapshot_issued_branding before insert on public.workspace_quotation_versions
for each row execute function private.snapshot_issued_branding();
