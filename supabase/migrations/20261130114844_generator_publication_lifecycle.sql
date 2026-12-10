-- A suspended publication retains its snapshot but releases its active slot.
-- Public readers, traffic and enquiry writes already require a live pointer.
alter table public.workspace_quote_forms
  add column paused_version integer,
  add column unavailable_settings jsonb not null default '{"message":""}',
  add foreign key (workspace_id,id,paused_version) references public.workspace_quote_versions(workspace_id,form_id,version),
  add check (paused_version is null or published_version is null and paused_version between 1 and last_version),
  add check (jsonb_typeof(unavailable_settings) = 'object'
    and unavailable_settings - array['message','contact'] = '{}'::jsonb
    and coalesce(jsonb_typeof(unavailable_settings->'message') = 'string' and char_length(unavailable_settings->>'message') <= 280,false)
    and (not unavailable_settings ? 'contact' or coalesce(jsonb_typeof(unavailable_settings->'contact') = 'object'
      and (unavailable_settings->'contact') - array['kind','value'] = '{}'::jsonb
      and unavailable_settings #>> '{contact,kind}' in ('email','phone')
      and jsonb_typeof(unavailable_settings #> '{contact,value}') = 'string'
      and char_length(unavailable_settings #>> '{contact,value}') between 1 and 160,false)));
grant update(paused_version,unavailable_settings) on public.workspace_quote_forms to service_role;

alter table public.workspace_quote_drafts add column restored_from integer,
  add foreign key (workspace_id,form_id,restored_from) references public.workspace_quote_versions(workspace_id,form_id,version);
grant update(restored_from) on public.workspace_quote_drafts to service_role;

alter table public.workspace_quote_versions
  add column publication_intent text check (publication_intent ~ '^[0-9a-f]{64}$'),
  add column publisher_label text check (char_length(publisher_label) <= 100);
create unique index quote_publication_intent on public.workspace_quote_versions(workspace_id,form_id,publication_intent)
  where publication_intent is not null;

create table template_library.quote_restore_limits (
  plan text primary key check (plan in ('free','starter','growth','agency')),
  allowance integer not null check (allowance between 0 and 1000)
);
insert into template_library.quote_restore_limits values ('free',5),('starter',15),('growth',30),('agency',50);
revoke all on template_library.quote_restore_limits from public,anon,authenticated,service_role;
grant select on template_library.quote_restore_limits to service_role;

create function public.quote_restore_limit(p_workspace_id uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  select allowance from template_library.quote_restore_limits
  where plan = (select case when p #>> '{policy,premium}' = 'true' then
    case when p #>> '{policy,plan}' in ('starter','growth','agency') then p #>> '{policy,plan}' else 'free' end
    else 'free' end from (select public.workspace_pricing_policy(p_workspace_id) p) as policy);
$$;

-- Restoration now supplies a mutable draft. Its provenance is independent of
-- the branding, assets and regional context captured on explicit publication.
create or replace function private.snapshot_form_branding() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  select jsonb_build_object('primary',new.brand_color) || w.branding || coalesce(new.configuration->'appearance','{}'::jsonb),
    w.cover_path, nullif(w.business_info->>'description','')
    into strict new.branding,new.cover_path,new.business_description
    from public.workspaces w where w.id = new.workspace_id;
  new.brand_color := new.branding->>'primary';
  return new;
end;
$$;
create or replace function private.snapshot_quote_locale() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  select w.locale into new.locale from public.workspaces w where w.id = new.workspace_id;
  return new;
end;
$$;

create or replace function public.change_quote_publication(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_action text,
  p_last_version integer, p_published_version integer, p_revision integer, p_restore_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  source public.workspace_quote_versions%rowtype;
  intent text := nullif(current_setting('instantquote.publication_intent',true),'');
  cap integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  select * into selected from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id;
  if not found then return 'not-found'; end if;
  if p_action = 'publish' and exists (
    select 1 from public.workspace_quote_versions where workspace_id = p_workspace_id and form_id = p_form_id
      and publication_intent = intent and published_by = p_actor_id
  ) then return 'replay'; end if;
  if selected.last_version is distinct from p_last_version or selected.published_version is distinct from p_published_version then return 'conflict'; end if;

  if p_action = 'archive' then
    update public.workspace_quote_forms set published_version = null, paused_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
    return 'saved';
  elsif p_action <> 'publish' then return 'invalid';
  end if;

  select d.configuration,d.revision,w.name,w.brand_color,coalesce(d.configuration->>'currencyOverride',w.currency),
    w.logo_path,d.restored_from,jsonb_build_object('primary',w.brand_color) || w.branding || coalesce(d.configuration->'appearance','{}'::jsonb),
    w.cover_path,nullif(w.business_info->>'description',''),w.locale,w.time_zone
  into source.configuration,source.draft_revision,source.business_name,source.brand_color,source.currency,
    source.logo_path,source.restored_from,source.branding,source.cover_path,source.business_description,source.locale,source.time_zone
  from public.workspace_quote_drafts d join public.workspaces w on w.id = d.workspace_id
  where d.workspace_id = p_workspace_id and d.form_id = p_form_id and d.revision = p_revision;
  if not found then return 'conflict'; end if;

  if source.restored_from is null and exists (
    select 1 from public.workspace_quote_versions v
    where (v.workspace_id,v.form_id,v.version) = (p_workspace_id,p_form_id,coalesce(selected.published_version,selected.paused_version))
      and row(v.configuration,v.business_name,v.currency,v.logo_path,v.branding,v.cover_path,v.business_description,v.locale,v.time_zone)
          is not distinct from row(source.configuration,source.business_name,source.currency,source.logo_path,source.branding,
            source.cover_path,source.business_description,source.locale,source.time_zone)
  ) then return 'unchanged'; end if;

  if selected.published_version is null and selected.paused_version is null then
    select quote_form_publish_limit into cap from public.workspaces where id = p_workspace_id;
    if cap is not null and (select count(*) from public.workspace_quote_forms
      where workspace_id = p_workspace_id and published_version is not null) >= cap then return 'limit'; end if;
  end if;

  insert into public.workspace_quote_versions (workspace_id,form_id,version,draft_revision,configuration,business_name,
    brand_color,currency,logo_path,restored_from,published_by,publication_intent,publisher_label)
  values (p_workspace_id,p_form_id,selected.last_version+1,source.draft_revision,source.configuration,source.business_name,
    source.brand_color,source.currency,source.logo_path,source.restored_from,p_actor_id,intent,
    nullif(current_setting('instantquote.publisher_label',true),''));
  update public.workspace_quote_forms set last_version = selected.last_version+1,
    published_version = case when selected.paused_version is null then selected.last_version+1 end,
    paused_version = case when selected.paused_version is not null then selected.last_version+1 end
    where workspace_id = p_workspace_id and id = p_form_id;
  if source.restored_from is not null then
    update public.workspace_quote_drafts set restored_from = null where workspace_id = p_workspace_id and form_id = p_form_id;
  end if;
  return 'saved';
end;
$$;

create function public.publish_generator(
  p_workspace_id uuid,p_actor_id uuid,p_form_id uuid,p_last_version integer,p_published_version integer,p_paused_version integer,
  p_revision integer,p_policy_token text,p_pricing_digest text,p_workspace_currency text,p_workspace_time_zone text,
  p_intent text,p_publisher_label text
) returns text language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  if exists (select 1 from public.workspace_quote_versions where workspace_id = p_workspace_id and form_id = p_form_id
    and publication_intent = p_intent and published_by = p_actor_id) then return 'replay'; end if;
  if not exists (select 1 from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id
    and paused_version is not distinct from p_paused_version) then return 'conflict'; end if;
  perform set_config('instantquote.publication_intent',p_intent,true);
  perform set_config('instantquote.publisher_label',coalesce(p_publisher_label,''),true);
  return public.publish_tested_quote(p_workspace_id,p_actor_id,p_form_id,p_last_version,p_published_version,p_revision,
    p_policy_token,p_pricing_digest,p_workspace_currency,p_workspace_time_zone);
end;
$$;

create function public.manage_generator_publication(
  p_workspace_id uuid,p_actor_id uuid,p_form_id uuid,p_action text,p_last_version integer,
  p_published_version integer,p_paused_version integer,p_revision integer,p_restore_version integer,
  p_policy_token text,p_configuration jsonb,p_backup_title text,p_unavailable_settings jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  draft public.workspace_quote_drafts%rowtype;
  assignment public.workspace_pricing_assignments;
  current_version integer;
  cap integer;
  backup uuid;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return '{"status":"forbidden"}'; end if;
  select * into selected from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id;
  if not found then return '{"status":"not-found"}'; end if;
  if selected.last_version is distinct from p_last_version or selected.published_version is distinct from p_published_version
    or selected.paused_version is distinct from p_paused_version then return '{"status":"conflict"}'; end if;

  if p_action in ('restore','resume') then
    select * into assignment from public.workspace_pricing_assignments where workspace_id = p_workspace_id order by id desc limit 1;
    if found then perform pg_advisory_xact_lock(hashtextextended(assignment.industry_key || ':' || assignment.plan_key,32)); end if;
    if coalesce(public.workspace_pricing_policy(p_workspace_id)->>'token','legacy') is distinct from p_policy_token
      then return '{"status":"policy-conflict"}'; end if;
  end if;

  if p_action = 'pause' and selected.published_version is not null then
    update public.workspace_quote_forms set paused_version = published_version,published_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
  elsif p_action = 'resume' and selected.paused_version is not null then
    select quote_form_publish_limit into cap from public.workspaces where id = p_workspace_id;
    if cap is not null and (select count(*) from public.workspace_quote_forms
      where workspace_id = p_workspace_id and published_version is not null) >= cap then return '{"status":"limit"}'; end if;
    update public.workspace_quote_forms set published_version = paused_version,paused_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
  elsif p_action = 'archive' then
    update public.workspace_quote_forms set published_version = null,paused_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
  elsif p_action = 'availability' then
    update public.workspace_quote_forms set unavailable_settings = p_unavailable_settings
      where workspace_id = p_workspace_id and id = p_form_id;
  elsif p_action = 'restore' then
    current_version := coalesce(selected.published_version,selected.paused_version);
    if p_restore_version is null or p_restore_version = current_version or not exists (
      select 1 from public.workspace_quote_versions where workspace_id = p_workspace_id and form_id = p_form_id and version = p_restore_version
    ) then return '{"status":"not-found"}'; end if;
    if (select count(*) from public.workspace_quote_versions where workspace_id = p_workspace_id and form_id = p_form_id
      and version > p_restore_version and version is distinct from current_version) >= public.quote_restore_limit(p_workspace_id)
      then return '{"status":"retention"}'; end if;
    select * into draft from public.workspace_quote_drafts
      where workspace_id = p_workspace_id and form_id = p_form_id and revision = p_revision;
    if not found then return '{"status":"conflict"}'; end if;
    if draft.configuration is distinct from p_configuration and not exists (
      select 1 from public.workspace_quote_versions where workspace_id = p_workspace_id and form_id = p_form_id
        and version = selected.last_version and configuration = draft.configuration
    ) then
      backup := gen_random_uuid();
      insert into public.workspace_quote_forms(workspace_id,id,pricing_origin) values(p_workspace_id,backup,selected.pricing_origin);
      insert into public.workspace_quote_drafts(workspace_id,form_id,revision,configuration)
        values(p_workspace_id,backup,1,jsonb_set(draft.configuration,'{title}',to_jsonb(p_backup_title)));
    end if;
    update public.workspace_quote_drafts set configuration = p_configuration,revision = revision+1,
      restored_from = p_restore_version,updated_at = clock_timestamp()
      where workspace_id = p_workspace_id and form_id = p_form_id;
  else
    return '{"status":"conflict"}';
  end if;
  return jsonb_strip_nulls(jsonb_build_object('status','saved','backup',backup));
end;
$$;

revoke all on function public.quote_restore_limit(uuid),
  public.publish_generator(uuid,uuid,uuid,integer,integer,integer,integer,text,text,text,text,text,text),
  public.manage_generator_publication(uuid,uuid,uuid,text,integer,integer,integer,integer,integer,text,jsonb,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.quote_restore_limit(uuid),
  public.publish_generator(uuid,uuid,uuid,integer,integer,integer,integer,text,text,text,text,text,text),
  public.manage_generator_publication(uuid,uuid,uuid,text,integer,integer,integer,integer,integer,text,jsonb,text,jsonb)
  to service_role;
