-- Billing is deliberately unconfigured. A trusted administrator can append
-- versioned policies and assignments. Application credentials can only read them.
create table public.pricing_capability_policies (
  id bigint generated always as identity primary key,
  industry_key text not null check (industry_key ~ '^[a-z0-9][a-z0-9-]{0,49}$'),
  plan_key text not null check (plan_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  version integer not null check (version > 0),
  premium boolean not null,
  allow_compositions boolean not null default false check (not allow_compositions or premium),
  allowed_capabilities text[] not null check (cardinality(allowed_capabilities) <= 32),
  allowed_templates text[] not null default '{}' check (cardinality(allowed_templates) <= 60),
  decision_reference text not null check (char_length(btrim(decision_reference)) between 1 and 200),
  created_at timestamptz not null default clock_timestamp(),
  unique (industry_key, plan_key, version)
);

create table public.workspace_pricing_assignments (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  industry_key text not null check (industry_key ~ '^[a-z0-9][a-z0-9-]{0,49}$'),
  plan_key text not null check (plan_key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  decision_reference text not null check (char_length(btrim(decision_reference)) between 1 and 200),
  created_at timestamptz not null default clock_timestamp()
);
create index workspace_pricing_assignments_latest on public.workspace_pricing_assignments (workspace_id, id desc);

alter table public.pricing_capability_policies enable row level security;
alter table public.workspace_pricing_assignments enable row level security;
revoke all on public.pricing_capability_policies, public.workspace_pricing_assignments
  from public, anon, authenticated, service_role;
grant select on public.pricing_capability_policies, public.workspace_pricing_assignments to service_role;

create function private.lock_pricing_policy() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.industry_key || ':' || new.plan_key, 32));
  return new;
end;
$$;

create function private.lock_pricing_assignment() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = new.workspace_id for no key update;
  return new;
end;
$$;

revoke all on function private.lock_pricing_policy(), private.lock_pricing_assignment()
  from public, anon, authenticated, service_role;
create trigger lock_pricing_policy before insert on public.pricing_capability_policies
for each row execute function private.lock_pricing_policy();
create trigger lock_pricing_assignment before insert on public.workspace_pricing_assignments
for each row execute function private.lock_pricing_assignment();

create function public.workspace_pricing_policy(p_workspace_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('token', a.id::text || ':' || coalesce(p.id::text,'unconfigured'),
    'policy', case when p.id is null then null else jsonb_build_object(
      'premium',p.premium,'allowCompositions',p.allow_compositions,
      'allowed',p.allowed_capabilities,'templates',p.allowed_templates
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

-- The app validates the configuration against this exact policy. Recheck its
-- identity while holding the same locks that serialize publication and policy changes.
create function public.change_entitled_quote_publication(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_action text,
  p_last_version integer, p_published_version integer, p_revision integer,
  p_restore_version integer, p_policy_token text
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  industry text;
  plan text;
  actual text;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  if p_action in ('publish','restore') then
    select industry_key,plan_key into industry,plan from public.workspace_pricing_assignments
      where workspace_id = p_workspace_id order by id desc limit 1;
    if found then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(industry || ':' || plan, 32));
    end if;
    actual := coalesce(public.workspace_pricing_policy(p_workspace_id) ->> 'token', 'legacy');
    if actual is distinct from p_policy_token then return 'policy-conflict'; end if;
    perform pg_catalog.set_config('instantquote.pricing_policy_token', actual, true);
  end if;
  return public.change_quote_publication(p_workspace_id,p_actor_id,p_form_id,p_action,
    p_last_version,p_published_version,p_revision,p_restore_version);
end;
$$;

create function private.require_pricing_publication_policy() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  actual text := coalesce(public.workspace_pricing_policy(new.workspace_id) ->> 'token', 'legacy');
begin
  if (actual <> 'legacy' or new.configuration #> '{pricingModel,library}' is not null)
    and pg_catalog.current_setting('instantquote.pricing_policy_token', true) is distinct from actual
  then raise exception 'Publication requires a verified pricing policy' using errcode = '42501'; end if;
  return new;
end;
$$;
revoke all on function private.require_pricing_publication_policy() from public, anon, authenticated, service_role;
create trigger require_pricing_publication_policy before insert on public.workspace_quote_versions
for each row execute function private.require_pricing_publication_policy();

create function public.workspace_pricing_usage(p_workspace_id uuid) returns table (capability text, published_forms bigint)
language sql stable security invoker set search_path = '' as $$
  select rule.value ->> 'capability', count(distinct f.id)
  from public.workspace_quote_forms f
  join public.workspace_quote_versions v on (v.workspace_id,v.form_id,v.version) = (f.workspace_id,f.id,f.published_version)
  cross join lateral jsonb_array_elements(
    coalesce(v.configuration #> '{pricingModel,library,rules}', '[]'::jsonb)
  ) rule(value)
  where f.workspace_id = p_workspace_id and rule.value ->> 'enabled' = 'true'
  group by rule.value ->> 'capability';
$$;

revoke all on function public.workspace_pricing_policy(uuid), public.workspace_pricing_usage(uuid),
  public.change_entitled_quote_publication(uuid,uuid,uuid,text,integer,integer,integer,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.workspace_pricing_policy(uuid), public.workspace_pricing_usage(uuid),
  public.change_entitled_quote_publication(uuid,uuid,uuid,text,integer,integer,integer,integer,text)
  to service_role;
