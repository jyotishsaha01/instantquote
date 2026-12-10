create table template_library.reusable_limits (
  plan text primary key check (plan in ('free','starter','growth','agency')),
  service_limit integer not null check (service_limit >= 0),
  package_limit integer not null check (package_limit >= 0),
  package_add_on boolean not null
);
insert into template_library.reusable_limits values
  ('free',10,2,false),('starter',30,10,false),('growth',100,30,true),('agency',300,75,true);
create table template_library.package_capacity_settings (
  singleton boolean primary key default true check (singleton),
  block_size integer not null check (block_size between 1 and 1000),
  monthly_price integer not null check (monthly_price between 0 and 100000000),
  currency text not null check (currency ~ '^[A-Z]{3}$')
);
insert into template_library.package_capacity_settings values (true,10,200,'USD');
create table template_library.package_capacity_entitlements (
  scope text not null check (scope in ('workspace','agency_owner','agency_pool')),
  pool uuid not null,
  blocks integer not null check (blocks between 0 and 1000000),
  primary key (scope,pool)
);
create table template_library.package_capacity_requests (
  scope text not null check (scope in ('workspace','agency_owner','agency_pool')),
  pool uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  blocks integer not null check (blocks between 0 and 1000000),
  requested_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  primary key (scope,pool)
);

revoke all on template_library.reusable_limits, template_library.package_capacity_settings,
  template_library.package_capacity_entitlements, template_library.package_capacity_requests from public, anon, authenticated, service_role;
grant select on template_library.reusable_limits, template_library.package_capacity_settings,
  template_library.package_capacity_entitlements, template_library.package_capacity_requests to service_role;
grant insert, update on template_library.package_capacity_requests to service_role;

create table public.workspace_reusable_items (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  kind text not null check (kind in ('service','package')),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and definition->>'kind' = kind),
  source jsonb,
  revision integer not null default 1 check (revision > 0),
  enabled boolean not null default true,
  archived_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  unique (workspace_id,id,kind)
);
create index reusable_workspace_kind on public.workspace_reusable_items(workspace_id,kind);
create table template_library.reusable_package_services (
  workspace_id uuid not null,
  package_id uuid not null,
  service_id uuid not null,
  package_kind text generated always as ('package'::text) stored,
  service_kind text generated always as ('service'::text) stored,
  primary key (workspace_id,package_id,service_id),
  foreign key (workspace_id,package_id,package_kind)
    references public.workspace_reusable_items(workspace_id,id,kind) on delete cascade,
  foreign key (workspace_id,service_id,service_kind)
    references public.workspace_reusable_items(workspace_id,id,kind) deferrable initially deferred
);
create index reusable_package_service_usage on template_library.reusable_package_services(workspace_id,service_id);

alter table public.workspace_reusable_items enable row level security;
revoke all on public.workspace_reusable_items, template_library.reusable_package_services from public, anon, authenticated, service_role;
grant select on public.workspace_reusable_items to authenticated;
grant select, insert, update, delete on public.workspace_reusable_items, template_library.reusable_package_services to service_role;
create policy read_reusable_items on public.workspace_reusable_items for select to authenticated using (
  workspace_id in (select m.workspace_id from public.workspace_memberships m
    where m.user_id = (select auth.uid()) and m.role in ('owner','admin'))
);

create function template_library.reusable_scope(p_workspace_id uuid)
returns table(plan text, pool uuid, explicit_pool boolean, scope text)
language sql stable security invoker set search_path = '' as $$
  select plan,pool,explicit_pool,
    case when plan <> 'agency' then 'workspace' when explicit_pool then 'agency_pool' else 'agency_owner' end
  from template_library.quote_template_scope(p_workspace_id);
$$;

create function template_library.lock_reusable_pool(p_scope text, p_pool uuid) returns void
language sql volatile security invoker set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('instantquote:reusable:' || p_scope || ':' || p_pool::text, 310));
$$;

-- Trusted entitlement changes use the same lock as library creation and restoration.
create function template_library.lock_package_capacity() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (old.scope,old.pool) is distinct from (new.scope,new.pool) then
    raise exception 'Change package capacity scope with a separate entitlement';
  end if;
  if tg_op = 'DELETE' then
    perform template_library.lock_reusable_pool(old.scope,old.pool);
    update template_library.package_capacity_requests set reviewed_at = clock_timestamp()
      where scope = old.scope and pool = old.pool and reviewed_at is null;
    return old;
  end if;
  perform template_library.lock_reusable_pool(new.scope,new.pool);
  update template_library.package_capacity_requests set reviewed_at = clock_timestamp()
    where scope = new.scope and pool = new.pool and reviewed_at is null
      and (blocks <= new.blocks or (tg_op = 'UPDATE' and new.blocks < old.blocks));
  return new;
end;
$$;
create trigger lock_package_capacity before insert or update or delete on template_library.package_capacity_entitlements
for each row execute function template_library.lock_package_capacity();

create function public.reusable_allowance(p_workspace_id uuid, p_actor_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with candidate as (
    select s.* from template_library.reusable_scope(p_workspace_id) s
    where exists (select 1 from public.workspace_memberships m where m.workspace_id = p_workspace_id
      and m.user_id = p_actor_id and m.role in ('owner','admin'))
  ), workspaces as (
    select p_workspace_id as id
    union select m.workspace_id from candidate c join public.workspace_memberships m on m.user_id = c.pool and m.role = 'owner'
      where c.scope = 'agency_owner'
    union select a.workspace_id from candidate c join public.workspace_pricing_assignments a on a.template_pool_key = c.pool
      where c.scope = 'agency_pool'
  ), counts as (
    select count(*) filter (where i.kind = 'service') as services, count(*) filter (where i.kind = 'package') as packages
    from candidate c cross join workspaces w join public.workspace_reusable_items i on i.workspace_id = w.id
    where w.id = p_workspace_id or exists (select 1 from template_library.reusable_scope(w.id) s
      where s.scope = c.scope and s.pool = c.pool)
  )
  select jsonb_build_object('plan',c.plan,
    'services',jsonb_build_object('used',counts.services,'limit',l.service_limit),
    'packages',jsonb_build_object('used',counts.packages,'limit',l.package_limit + case when l.package_add_on then caps.block_size * coalesce(e.blocks,0) else 0 end),
    'capacity',case when l.package_add_on then jsonb_build_object('blockSize',caps.block_size,'blockPrice',caps.monthly_price,
      'currency',caps.currency,'activeBlocks',coalesce(e.blocks,0),'requestedBlocks',coalesce(r.blocks,0)) end)
  from candidate c join template_library.reusable_limits l on l.plan = c.plan
  cross join counts cross join template_library.package_capacity_settings caps
  left join template_library.package_capacity_entitlements e on e.scope = c.scope and e.pool = c.pool
  left join template_library.package_capacity_requests r on r.scope = c.scope and r.pool = c.pool and r.reviewed_at is null;
$$;

create function public.mutate_reusable_item(
  p_workspace_id uuid, p_destination_id uuid, p_actor_id uuid, p_action text,
  p_id uuid, p_new_id uuid, p_revision integer, p_definition jsonb, p_source jsonb,
  p_source_policy text, p_destination_policy text, p_draft jsonb
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  item public.workspace_reusable_items%rowtype;
  next_kind text;
  policy_key text;
  target_scope record;
  allowance jsonb;
  used integer;
  cap integer;
  links uuid[];
begin
  if p_action is null or p_action not in ('create','edit','duplicate','disable','enable','archive','restore','delete','copy','apply','request-capacity')
    or (p_action = 'copy') is distinct from (p_workspace_id <> p_destination_id) then return 'invalid'; end if;
  if not public.lock_workspace_quote_editor(least(p_workspace_id,p_destination_id),p_actor_id) then return 'forbidden'; end if;
  if p_workspace_id <> p_destination_id and not public.lock_workspace_quote_editor(greatest(p_workspace_id,p_destination_id),p_actor_id)
    then return 'forbidden'; end if;

  if p_action in ('create','edit','duplicate','copy','enable','restore','apply','request-capacity') then
    for policy_key in
      select distinct a.industry_key || ':' || a.plan_key
      from (select distinct on (workspace_id) workspace_id,industry_key,plan_key from public.workspace_pricing_assignments
        where workspace_id in (p_workspace_id,p_destination_id) order by workspace_id,id desc) a order by 1
    loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(policy_key,32));
    end loop;
    if coalesce(public.workspace_pricing_policy(p_workspace_id)->>'token','legacy') is distinct from p_source_policy
      or coalesce(public.workspace_pricing_policy(p_destination_id)->>'token','legacy') is distinct from p_destination_policy
      then return 'policy-conflict'; end if;
    if p_action = 'copy' and (select plan from template_library.reusable_scope(p_workspace_id)) <> 'agency'
      then return 'forbidden'; end if;
  end if;

  if p_action in ('create','copy','duplicate','restore','request-capacity') then
    select * into target_scope from template_library.reusable_scope(p_destination_id);
    perform template_library.lock_reusable_pool(target_scope.scope,target_scope.pool);
    allowance := public.reusable_allowance(p_destination_id,p_actor_id);
    if allowance is null then return 'forbidden'; end if;
  end if;
  if p_action = 'request-capacity' then
    if allowance->>'capacity' is null or not exists (select 1 from public.workspace_memberships
      where workspace_id = p_workspace_id and user_id = p_actor_id and role = 'owner') then return 'forbidden'; end if;
    insert into template_library.package_capacity_requests(scope,pool,workspace_id,actor_id,blocks,reviewed_at)
    values (target_scope.scope,target_scope.pool,p_workspace_id,p_actor_id,(p_definition->>'blocks')::integer,
      case when (p_definition->>'blocks')::integer <= (allowance #>> '{capacity,activeBlocks}')::integer then clock_timestamp() end)
    on conflict (scope,pool) do update set blocks = excluded.blocks, workspace_id = excluded.workspace_id,
      actor_id = excluded.actor_id, requested_at = clock_timestamp(), reviewed_at = excluded.reviewed_at;
    return 'saved';
  end if;

  if p_action <> 'create' then
    select * into item from public.workspace_reusable_items where workspace_id = p_workspace_id and id = p_id;
    if not found then return 'not-found'; end if;
    if item.revision is distinct from p_revision then return 'conflict'; end if;
    if (p_action in ('archive','apply','enable','disable','duplicate','copy') and item.archived_at is not null)
      or (p_action = 'apply' and not item.enabled) or (p_action = 'restore' and item.archived_at is null)
      then return 'conflict'; end if;
  elsif p_source is not null then
    if not exists (
      select 1 from public.workspace_quote_drafts d where d.workspace_id = p_workspace_id and d.form_id = (p_source->>'form')::uuid
        and d.revision = (p_draft->>'revision')::integer
    ) then return 'conflict'; end if;
    if exists (select 1 from public.workspace_reusable_items where workspace_id = p_workspace_id and source = p_source)
      then return 'already-saved'; end if;
  end if;

  next_kind := coalesce(item.kind,p_definition->>'kind');
  if p_action in ('create','duplicate','copy','restore') then
    used := (allowance #>> array[next_kind || 's','used'])::integer;
    cap := (allowance #>> array[next_kind || 's','limit'])::integer;
    if cap is null then return 'invalid'; end if;
    if used > cap or (used = cap and p_action <> 'restore') then return 'limit'; end if;
  end if;

  if p_action = 'apply' then
    if (select currency from public.workspaces where id = p_workspace_id) is distinct from p_draft->>'workspaceCurrency'
      then return 'conflict'; end if;
    return public.save_quote_form_draft(p_workspace_id,p_actor_id,(p_draft->>'form')::uuid,
      (p_draft->>'revision')::integer,p_draft->'configuration');
  end if;
  if p_action = 'delete' then
    if exists (select 1 from template_library.reusable_package_services where workspace_id = p_workspace_id and service_id = p_id)
      then return 'referenced'; end if;
    delete from public.workspace_reusable_items where workspace_id = p_workspace_id and id = p_id;
  elsif p_action in ('create','duplicate','copy','edit') then
    if p_definition->>'kind' is distinct from next_kind then return 'invalid'; end if;
    if next_kind = 'package' then
      select array(select (component->>'serviceId')::uuid from jsonb_array_elements(p_definition->'components') component
        where component ? 'serviceId') into links;
      if exists (
        select 1 from unnest(links) x(id)
        where not exists (select 1 from public.workspace_reusable_items s where s.workspace_id = p_destination_id
          and s.id = x.id and s.kind = 'service' and ((s.enabled and s.archived_at is null
            and s.definition->>'currency' = p_definition->>'currency') or exists (
            select 1 from template_library.reusable_package_services prior
            where prior.workspace_id = p_destination_id and prior.package_id = p_id and prior.service_id = s.id
          )))
      ) then return 'invalid-reference'; end if;
    end if;
    if p_action = 'edit' then
      update public.workspace_reusable_items set definition = p_definition, revision = revision + 1, updated_at = clock_timestamp()
        where workspace_id = p_workspace_id and id = p_id;
      delete from template_library.reusable_package_services where workspace_id = p_workspace_id and package_id = p_id;
    else
      insert into public.workspace_reusable_items(workspace_id,id,kind,definition,source,enabled)
      values (p_destination_id,p_new_id,next_kind,p_definition,case when p_action = 'create' then p_source end,coalesce(item.enabled,true));
    end if;
    if next_kind = 'package' then
      insert into template_library.reusable_package_services(workspace_id,package_id,service_id)
      select p_destination_id,case when p_action = 'edit' then p_id else p_new_id end,unnest(links);
    end if;
  else
    update public.workspace_reusable_items set
      enabled = case when p_action = 'enable' then true when p_action = 'disable' then false else enabled end,
      archived_at = case when p_action = 'archive' then clock_timestamp() when p_action = 'restore' then null else archived_at end,
      revision = revision + 1,updated_at = clock_timestamp()
    where workspace_id = p_workspace_id and id = p_id;
  end if;
  return 'saved';
end;
$$;

revoke all on function template_library.reusable_scope(uuid), template_library.lock_reusable_pool(text,uuid),
  template_library.lock_package_capacity(), public.reusable_allowance(uuid,uuid),
  public.mutate_reusable_item(uuid,uuid,uuid,text,uuid,uuid,integer,jsonb,jsonb,text,text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function template_library.reusable_scope(uuid), template_library.lock_reusable_pool(text,uuid),
  public.reusable_allowance(uuid,uuid), public.mutate_reusable_item(uuid,uuid,uuid,text,uuid,uuid,integer,jsonb,jsonb,text,text,jsonb)
  to service_role;
