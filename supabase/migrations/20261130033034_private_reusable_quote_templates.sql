create schema template_library;
revoke all on schema template_library from public, anon, authenticated, service_role;
grant usage on schema template_library to service_role;

create table template_library.quote_template_limits (
  plan text primary key check (plan in ('free','starter','growth','agency')),
  allowance integer not null check (allowance >= 0)
);
insert into template_library.quote_template_limits values ('free',3),('starter',25),('growth',50),('agency',100);
revoke all on template_library.quote_template_limits from public, anon, authenticated, service_role;
grant select on template_library.quote_template_limits to service_role;

-- A trusted pricing assignment may give multiple explicitly enrolled Agency
-- workspaces a shared pool. Without an assignment key, Agency pools follow ownership.
alter table public.workspace_pricing_assignments add column template_pool_key uuid;
create index workspace_pricing_template_pool on public.workspace_pricing_assignments(template_pool_key, workspace_id)
  where template_pool_key is not null;

create table public.workspace_quote_templates (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 250),
  category text not null default '' check (char_length(category) <= 55),
  configuration jsonb not null check (jsonb_typeof(configuration) = 'object' and not configuration ? 'automaticIssuance'),
  pricing_origin text not null check (pricing_origin ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$'),
  revision integer not null default 1 check (revision > 0),
  archived_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id)
);
create table public.workspace_quote_template_favourites (
  workspace_id uuid not null,
  template_id uuid not null,
  user_id uuid not null,
  primary key (workspace_id,template_id,user_id),
  foreign key (workspace_id,template_id) references public.workspace_quote_templates(workspace_id,id) on delete cascade,
  foreign key (workspace_id,user_id) references public.workspace_memberships(workspace_id,user_id) on delete cascade
);
create index workspace_quote_template_favourites_user on public.workspace_quote_template_favourites(workspace_id,user_id);

alter table public.workspace_quote_templates enable row level security;
alter table public.workspace_quote_template_favourites enable row level security;
revoke all on public.workspace_quote_templates, public.workspace_quote_template_favourites
  from public, anon, authenticated, service_role;
grant select on public.workspace_quote_templates, public.workspace_quote_template_favourites to authenticated;
grant select, insert, update, delete on public.workspace_quote_templates to service_role;
grant select, insert, delete on public.workspace_quote_template_favourites to service_role;

create policy read_private_quote_templates on public.workspace_quote_templates for select to authenticated using (
  workspace_id in (select m.workspace_id from public.workspace_memberships m
    where m.user_id = (select auth.uid()) and m.role in ('owner','admin'))
);
create policy read_own_quote_template_favourites on public.workspace_quote_template_favourites for select to authenticated using (
  user_id = (select auth.uid()) and workspace_id in (select m.workspace_id from public.workspace_memberships m
    where m.user_id = (select auth.uid()) and m.role in ('owner','admin'))
);

create function template_library.quote_template_scope(p_workspace_id uuid) returns table(plan text, pool uuid, explicit_pool boolean)
language sql stable security invoker set search_path = '' as $$
  with active_plan as (
    select case when policy #>> '{policy,premium}' = 'true' then
      coalesce(policy #>> '{policy,plan}', 'free') else 'free' end as plan,
      (select a.template_pool_key from public.workspace_pricing_assignments a
        where a.workspace_id = p_workspace_id order by a.id desc limit 1) as assigned_pool
    from (select public.workspace_pricing_policy(p_workspace_id) as policy) effective
  )
  select plan,
    case when plan = 'agency' then coalesce(assigned_pool, (
      select m.user_id from public.workspace_memberships m where m.workspace_id = p_workspace_id and m.role = 'owner'
      order by m.user_id limit 1
    ), p_workspace_id) else p_workspace_id end,
    plan = 'agency' and assigned_pool is not null
  from active_plan;
$$;

create function template_library.quote_template_usage(p_workspace_id uuid, p_plan text, p_pool uuid, p_explicit boolean) returns integer
language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select p_workspace_id as workspace_id
    union
    select m.workspace_id from public.workspace_memberships m
      where p_plan = 'agency' and not p_explicit and m.user_id = p_pool and m.role = 'owner'
    union
    select a.workspace_id from public.workspace_pricing_assignments a
      where p_plan = 'agency' and p_explicit and a.template_pool_key = p_pool
  )
  select count(*)::integer from candidates c
  join public.workspace_quote_templates t on t.workspace_id = c.workspace_id
  where c.workspace_id = p_workspace_id or exists (
    select 1 from template_library.quote_template_scope(c.workspace_id) s
    where s.plan = 'agency' and s.pool = p_pool and s.explicit_pool = p_explicit
  );
$$;

create function public.quote_template_allowance(p_workspace_id uuid, p_actor_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('plan', s.plan, 'limit', l.allowance, 'used',
    template_library.quote_template_usage(p_workspace_id,s.plan,s.pool,s.explicit_pool))
  from template_library.quote_template_scope(p_workspace_id) s join template_library.quote_template_limits l on l.plan = s.plan
  where exists (select 1 from public.workspace_memberships m where m.workspace_id = p_workspace_id
    and m.user_id = p_actor_id and m.role in ('owner','admin'));
$$;

create function public.mutate_quote_template(
  p_workspace_id uuid, p_destination_id uuid, p_actor_id uuid, p_action text,
  p_id uuid, p_new_id uuid, p_revision integer, p_details jsonb, p_configuration jsonb,
  p_source_policy text, p_destination_policy text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  source public.workspace_quote_templates%rowtype;
  origin text;
  target_scope record;
  allowance integer;
  used integer;
  policy_key text;
begin
  if p_action is null or p_action not in ('save','edit','details','favourite','archive','restore','delete','duplicate','copy','use')
    or (p_action = 'copy') is distinct from (p_workspace_id <> p_destination_id) then return 'invalid'; end if;
  -- All mutations lock workspace rows in the same order as cross-workspace copies.
  if not public.lock_workspace_quote_editor(least(p_workspace_id,p_destination_id),p_actor_id) then return 'forbidden'; end if;
  if p_workspace_id <> p_destination_id
    and not public.lock_workspace_quote_editor(greatest(p_workspace_id,p_destination_id),p_actor_id) then return 'forbidden'; end if;

  if p_action in ('save','edit','restore','duplicate','copy','use') then
    for policy_key in
      select distinct a.industry_key || ':' || a.plan_key
      from (select distinct on (workspace_id) workspace_id, industry_key,plan_key
        from public.workspace_pricing_assignments where workspace_id in (p_workspace_id,p_destination_id)
        order by workspace_id,id desc) a order by 1
    loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(policy_key,32));
    end loop;
    if coalesce(public.workspace_pricing_policy(p_workspace_id)->>'token','legacy') is distinct from p_source_policy
      or coalesce(public.workspace_pricing_policy(p_destination_id)->>'token','legacy') is distinct from p_destination_policy
      then return 'policy-conflict'; end if;
    if p_action = 'copy' and (select plan from template_library.quote_template_scope(p_workspace_id)) <> 'agency'
      then return 'forbidden'; end if;
  end if;

  if p_action = 'save' then
    select f.pricing_origin into origin from public.workspace_quote_forms f
      join public.workspace_quote_drafts d on (f.workspace_id,f.id) = (d.workspace_id,d.form_id)
      where f.workspace_id = p_workspace_id and f.id = p_id and d.revision = p_revision;
    if not found then return 'conflict'; end if;
  else
    select * into source from public.workspace_quote_templates where workspace_id = p_workspace_id and id = p_id;
    if not found then return 'not-found'; end if;
    origin := source.pricing_origin;
    if p_action <> 'favourite' and source.revision is distinct from p_revision then return 'conflict'; end if;
    if (p_action in ('archive','edit','duplicate','copy','use') and source.archived_at is not null)
      or (p_action = 'restore' and source.archived_at is null) then return 'conflict'; end if;
  end if;

  if p_action in ('save','restore','duplicate','copy') then
    select * into target_scope from template_library.quote_template_scope(p_destination_id);
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'instantquote:private-template:' || target_scope.explicit_pool::text || ':' || target_scope.pool::text, 39));
    select l.allowance into allowance from template_library.quote_template_limits l where l.plan = target_scope.plan;
    if not found then return 'policy-conflict'; end if;
    used := template_library.quote_template_usage(p_destination_id,target_scope.plan,target_scope.pool,target_scope.explicit_pool);
    if used > allowance or (used = allowance and p_action <> 'restore') then return 'limit'; end if;
  end if;

  case p_action
    when 'use' then
      insert into public.workspace_quote_forms(workspace_id,id,pricing_origin) values (p_workspace_id,p_new_id,origin);
      insert into public.workspace_quote_drafts(workspace_id,form_id,configuration,revision)
        values (p_workspace_id,p_new_id,p_configuration,1);
    when 'save','duplicate','copy' then
      insert into public.workspace_quote_templates(workspace_id,id,name,description,category,pricing_origin,configuration)
        values (p_destination_id,p_new_id,p_details->>'name',p_details->>'description',p_details->>'category',origin,p_configuration);
    when 'edit' then
      update public.workspace_quote_templates set configuration = p_configuration, revision = revision + 1, updated_at = clock_timestamp()
        where workspace_id = p_workspace_id and id = p_id;
    when 'details' then
      update public.workspace_quote_templates set name = p_details->>'name',description = p_details->>'description',
        category = p_details->>'category',revision = revision + 1,updated_at = clock_timestamp()
        where workspace_id = p_workspace_id and id = p_id;
    when 'archive','restore' then
      update public.workspace_quote_templates set archived_at = case when p_action = 'archive' then clock_timestamp() else null end,
        revision = revision + 1, updated_at = clock_timestamp() where workspace_id = p_workspace_id and id = p_id;
    when 'delete' then
      delete from public.workspace_quote_templates where workspace_id = p_workspace_id and id = p_id;
    when 'favourite' then
      if (p_details->>'favourite')::boolean then
        insert into public.workspace_quote_template_favourites(workspace_id,template_id,user_id)
          values (p_workspace_id,p_id,p_actor_id) on conflict do nothing;
      else
        delete from public.workspace_quote_template_favourites where workspace_id = p_workspace_id and template_id = p_id and user_id = p_actor_id;
      end if;
  end case;
  return 'saved';
end;
$$;

revoke all on function template_library.quote_template_scope(uuid), template_library.quote_template_usage(uuid,text,uuid,boolean),
  public.quote_template_allowance(uuid,uuid), public.mutate_quote_template(uuid,uuid,uuid,text,uuid,uuid,integer,jsonb,jsonb,text,text)
  from public, anon, authenticated, service_role;
grant execute on function template_library.quote_template_scope(uuid), template_library.quote_template_usage(uuid,text,uuid,boolean),
  public.quote_template_allowance(uuid,uuid), public.mutate_quote_template(uuid,uuid,uuid,text,uuid,uuid,integer,jsonb,jsonb,text,text)
  to service_role;
