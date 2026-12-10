-- A verified, browser-bound sample is consumed once across authorized workspaces.
alter table public.workspace_quote_forms add column sample_transfer_id uuid;
create unique index quote_form_sample_transfer on public.workspace_quote_forms(sample_transfer_id)
  where sample_transfer_id is not null;
grant update (sample_transfer_id) on public.workspace_quote_forms to service_role;

create function public.import_quick_quote_sample(
  p_workspace_id uuid, p_actor_id uuid, p_transfer_id uuid, p_configuration jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  existing_workspace uuid;
  form_id uuid;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return null; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_transfer_id::text, 3441));
  select workspace_id,id into existing_workspace,form_id from public.workspace_quote_forms where sample_transfer_id = p_transfer_id;
  if found then
    return case when existing_workspace = p_workspace_id then form_id else null end;
  end if;
  form_id := gen_random_uuid();
  if not public.create_quote_form(p_workspace_id, p_actor_id, form_id, p_configuration) then return null; end if;
  update public.workspace_quote_forms set sample_transfer_id = p_transfer_id where workspace_id = p_workspace_id and id = form_id;
  return form_id;
end;
$$;

revoke all on function public.import_quick_quote_sample(uuid,uuid,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.import_quick_quote_sample(uuid,uuid,uuid,jsonb) to service_role;

-- Only the effective server-assigned policy can advertise Agency authoring.
create or replace function public.workspace_pricing_policy(p_workspace_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('token', a.id::text || ':' || coalesce(p.id::text,'unconfigured'),
    'policy', case when p.id is null then null else jsonb_build_object(
      'premium',p.premium,'allowCompositions',p.allow_compositions,
      'allowed',p.allowed_capabilities,'templates',p.allowed_templates,
      'authorConditions',a.plan_key = 'agency' and p.premium
    ) end)
  from (
    select id, industry_key, plan_key from public.workspace_pricing_assignments
    where workspace_id = p_workspace_id order by id desc limit 1
  ) a
  left join lateral (
    select id, premium, allow_compositions, allowed_capabilities, allowed_templates
    from public.pricing_capability_policies
    where (industry_key, plan_key) = (a.industry_key, a.plan_key)
    order by version desc limit 1
  ) p on true;
$$;

-- Aggregates retain only a UTC day and event count. Test previews never write here.
create table public.product_funnel_counts (
  day date not null,
  event text not null check (event in ('sample','signup','publish','integration','enquiry','upgrade')),
  event_count bigint not null check (event_count > 0),
  primary key (day,event)
);
alter table public.product_funnel_counts enable row level security;
revoke all on public.product_funnel_counts from public, anon, authenticated, service_role;
grant select, insert, update (event_count) on public.product_funnel_counts to service_role;

create function public.record_product_funnel_event(p_event text) returns void
language sql security invoker set search_path = '' as $$
  insert into public.product_funnel_counts as counts (day,event,event_count)
    values ((statement_timestamp() at time zone 'UTC')::date,p_event,1)
  on conflict (day,event) do update set event_count = counts.event_count + 1
    where excluded.event <> 'sample' or counts.event_count < 100000;
$$;
revoke all on function public.record_product_funnel_event(text) from public, anon, authenticated, service_role;
grant execute on function public.record_product_funnel_event(text) to service_role;

create function private.count_builder_funnel_event() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.record_product_funnel_event(tg_argv[0]);
  return new;
end;
$$;
revoke all on function private.count_builder_funnel_event() from public, anon, authenticated, service_role;
create trigger count_first_published_form after insert on public.workspace_quote_versions
for each row when (new.version = 1) execute function private.count_builder_funnel_event('publish');
create trigger count_genuine_quote_enquiry after insert on public.workspace_quote_enquiries
for each row execute function private.count_builder_funnel_event('enquiry');
-- Count a published embed after an external, non-member visit. Setup checks are separate.
alter table public.workspace_quote_forms add column first_embed_measured_at timestamptz;
grant update (first_embed_measured_at) on public.workspace_quote_forms to service_role;

create function public.record_first_quote_embed(p_slug text, p_version integer, p_actor_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.workspace_quote_forms f set first_embed_measured_at = statement_timestamp()
    where f.slug = p_slug and f.published_version = p_version and f.first_embed_measured_at is null
    and not exists (select 1 from public.workspace_memberships m where m.workspace_id = f.workspace_id and m.user_id = p_actor_id);
  if found then perform public.record_product_funnel_event('integration'); end if;
end;
$$;
revoke all on function public.record_first_quote_embed(text,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_first_quote_embed(text,integer,uuid) to service_role;

create function public.copy_quote_form(
  p_workspace_id uuid, p_actor_id uuid, p_source uuid, p_revision integer,
  p_form_id uuid, p_configuration jsonb
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  origin text;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  select f.pricing_origin into origin from public.workspace_quote_forms f
    join public.workspace_quote_drafts d on (d.workspace_id,d.form_id) = (f.workspace_id,f.id)
    where f.workspace_id = p_workspace_id and f.id = p_source and d.revision = p_revision;
  if not found then return 'conflict'; end if;
  insert into public.workspace_quote_forms (workspace_id,id,pricing_origin) values (p_workspace_id,p_form_id,origin);
  insert into public.workspace_quote_drafts (workspace_id,form_id,configuration,revision) values (p_workspace_id,p_form_id,p_configuration,1);
  return 'saved';
end;
$$;
revoke all on function public.copy_quote_form(uuid,uuid,uuid,integer,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.copy_quote_form(uuid,uuid,uuid,integer,uuid,jsonb) to service_role;
