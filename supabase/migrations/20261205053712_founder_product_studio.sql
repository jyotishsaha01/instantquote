create table public.product_configurations (
  environment text not null check (environment in ('live','sandbox')),
  kind text not null check (kind in ('industry','template','theme','capability','market','limits','entitlement','feature','help','notification')),
  key text not null check (key ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  revision integer not null check (revision > 0),
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 90000),
  active_version integer,
  primary key (environment,kind,key)
);
create table public.product_configuration_versions (
  environment text not null,
  kind text not null,
  key text not null,
  version integer not null check (version > 0),
  snapshot jsonb not null,
  active boolean not null,
  actor uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  action text not null check (action in ('activate','retire')),
  primary key (environment,kind,key,version),
  foreign key (environment,kind,key) references public.product_configurations(environment,kind,key)
);
alter table public.product_configurations add foreign key (environment,kind,key,active_version)
  references public.product_configuration_versions(environment,kind,key,version);
create table public.product_configuration_audit (
  id bigint generated always as identity primary key,
  environment text not null,
  kind text not null,
  key text not null,
  revision integer not null,
  version integer,
  actor uuid not null,
  action text not null check (action in ('save','activate','retire','restore')),
  recorded_at timestamptz not null default clock_timestamp()
);

alter table public.product_configurations enable row level security;
alter table public.product_configuration_versions enable row level security;
alter table public.product_configuration_audit enable row level security;
revoke all on public.product_configurations, public.product_configuration_versions, public.product_configuration_audit
  from public,anon,authenticated,service_role;
grant select,insert,update on public.product_configurations to service_role;
grant select,insert on public.product_configuration_versions, public.product_configuration_audit to service_role;
grant execute on function private.active_workspace_actor() to authenticated;

-- Reuse the revocable provider session used by workspace authorization.
create function public.founder_session_active() returns boolean
language sql stable security invoker set search_path = '' as $$
  select (select private.active_workspace_actor()) is not null and (select auth.jwt())->>'aal' = 'aal2';
$$;
revoke all on function public.founder_session_active() from public,anon,authenticated,service_role;
grant execute on function public.founder_session_active() to authenticated;

grant update on template_library.reusable_limits,template_library.quote_template_limits,
  template_library.quote_restore_limits,template_library.package_capacity_settings to service_role;
grant insert on public.pricing_capability_policies to service_role;

create function public.change_product_configuration(
  p_environment text,p_kind text,p_key text,p_revision integer,p_action text,p_snapshot jsonb,
  p_actor uuid,p_restore_version integer,p_catalogue_epoch bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item public.product_configurations%rowtype;
  payload jsonb := p_snapshot;
  next_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('instantquote-product-' || p_environment, 315));
  select * into item from public.product_configurations
    where (environment,kind,key) = (p_environment,p_kind,p_key);

  if coalesce(item.revision,0) <> p_revision then return '{"status":"conflict"}'; end if;
  if p_action in ('activate','retire') and p_catalogue_epoch is distinct from
    (select coalesce(max(id),0) from public.product_configuration_audit
      where environment = p_environment and action in ('activate','retire')) then return '{"status":"conflict"}'; end if;

  if p_action = 'restore' then
    select snapshot into payload from public.product_configuration_versions where
      (environment,kind,key,version) = (p_environment,p_kind,p_key,p_restore_version);
    if not found then return '{"status":"missing"}'; end if;
  elsif p_action in ('activate','retire') and item.key is null then return '{"status":"missing"}';
  end if;

  if p_action in ('activate','retire') then
    select coalesce(max(version),0)+1 into next_version from public.product_configuration_versions
      where (environment,kind,key) = (p_environment,p_kind,p_key);
    insert into public.product_configuration_versions(environment,kind,key,version,snapshot,active,actor,action) values
      (p_environment,p_kind,p_key,next_version,payload,p_action = 'activate',p_actor,p_action);
  end if;

  insert into public.product_configurations(environment,kind,key,revision,draft,active_version) values
    (p_environment,p_kind,p_key,p_revision+1,case when p_action in ('activate','retire') then item.draft else payload end,next_version)
    on conflict (environment,kind,key) do update set revision = excluded.revision, draft = excluded.draft,
      active_version = coalesce(excluded.active_version,product_configurations.active_version);

  if p_environment = 'live' and p_action = 'activate' and p_kind = 'limits' then
    update template_library.quote_template_limits set allowance = (payload->>'privateTemplates')::integer
      where quote_template_limits.plan = p_key;
    update template_library.quote_restore_limits set allowance = (payload->>'versions')::integer
      where quote_restore_limits.plan = p_key;
    update template_library.reusable_limits set service_limit = (payload->>'services')::integer,
      package_limit = (payload->>'packages')::integer where reusable_limits.plan = p_key;
  elsif p_environment = 'live' and p_action = 'activate' and p_kind = 'feature' and p_key = 'package-capacity' then
    update template_library.package_capacity_settings set block_size = (payload->>'blockSize')::integer,
      monthly_price = (payload->>'monthlyPrice')::integer where singleton;
    update template_library.reusable_limits set package_add_on = (payload->>'enabled')::boolean
      where reusable_limits.plan in ('growth','agency');
  elsif p_environment = 'live' and p_action = 'activate' and p_kind = 'entitlement' then
    perform pg_advisory_xact_lock(hashtextextended((payload->>'industryKey') || ':' || (payload->>'plan'),32));
    insert into public.pricing_capability_policies(industry_key,plan_key,version,premium,allow_compositions,
      allowed_capabilities,allowed_templates,decision_reference)
    select payload->>'industryKey',payload->>'plan',coalesce(max(version),0)+1,
      (payload->>'premium')::boolean,(payload->>'allowCompositions')::boolean,
      array(select jsonb_array_elements_text(payload->'allowed')),array(select jsonb_array_elements_text(payload->'templates')),
      payload->>'decision'
    from public.pricing_capability_policies where (industry_key,plan_key) = (payload->>'industryKey',payload->>'plan');
  end if;

  insert into public.product_configuration_audit(environment,kind,key,revision,version,actor,action)
    values(p_environment,p_kind,p_key,p_revision+1,coalesce(next_version,p_restore_version),p_actor,p_action);
  return jsonb_build_object('status','saved','revision',p_revision+1,'version',next_version);
end;
$$;
revoke all on function public.change_product_configuration(text,text,text,integer,text,jsonb,uuid,integer,bigint)
  from public,anon,authenticated,service_role;
grant execute on function public.change_product_configuration(text,text,text,integer,text,jsonb,uuid,integer,bigint) to service_role;

-- Keep the template's release identity even if the customer changes appearance.
alter table public.workspace_quote_forms add column product_version integer check (product_version > 0);
grant update(product_version) on public.workspace_quote_forms to service_role;
create function private.pin_product_template_release() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.configuration #> '{design,revision}' is not null then
    update public.workspace_quote_forms f set product_version = v.version
    from public.product_configuration_versions v
    where (f.workspace_id,f.id) = (new.workspace_id,new.form_id)
      and f.product_version is null and v.environment = 'live' and v.kind = 'template' and v.active
      and v.key = f.pricing_origin and v.key = new.configuration #>> '{design,templateId}'
      and v.version = (new.configuration #>> '{design,revision}')::integer - 1;
  end if;
  return new;
end;
$$;
revoke all on function private.pin_product_template_release() from public,anon,authenticated,service_role;
create trigger pin_product_template_release after insert on public.workspace_quote_drafts
for each row execute function private.pin_product_template_release();
