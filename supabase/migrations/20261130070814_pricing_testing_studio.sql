create table public.workspace_pricing_scenarios (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  source_kind text not null check (source_kind in ('form','official','private','reusable')),
  source_id text not null check (source_id ~ '^[A-Za-z0-9-]{1,64}$'),
  form_id uuid generated always as (case when source_kind = 'form' then source_id::uuid end) stored,
  name text not null check (char_length(name) between 1 and 80),
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  expected jsonb not null check (jsonb_typeof(expected) = 'object'),
  required boolean not null default false check (not required or source_kind = 'form'),
  revision integer not null default 1 check (revision > 0),
  result jsonb check (jsonb_typeof(result) = 'object'),
  pricing_digest text check (pricing_digest ~ '^[0-9a-f]{64}$'),
  tested_revision integer check (tested_revision >= 0),
  run_at timestamptz,
  primary key (workspace_id, id),
  foreign key (workspace_id, form_id) references public.workspace_quote_forms(workspace_id,id) on delete cascade
);

create index pricing_scenarios_source on public.workspace_pricing_scenarios (workspace_id,source_kind,source_id);
alter table public.workspace_pricing_scenarios enable row level security;
revoke all on public.workspace_pricing_scenarios from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.workspace_pricing_scenarios to service_role;

-- The route checks verified Founder authority (including MFA). For Agency, also
-- recheck the active pricing policy under the same locks used by publication.
create function public.change_pricing_scenarios(
  p_workspace_id uuid, p_actor_id uuid, p_source_kind text, p_source_id text,
  p_policy_token text, p_founder boolean, p_action text, p_cases jsonb,
  p_pricing_digest text, p_source_revision integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  assignment public.workspace_pricing_assignments;
  policy jsonb;
  entry jsonb;
  case_id uuid;
  expected_revision integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  select * into assignment from public.workspace_pricing_assignments
    where workspace_id = p_workspace_id order by id desc limit 1;
  if found then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(assignment.industry_key || ':' || assignment.plan_key,32));
  end if;
  policy := public.workspace_pricing_policy(p_workspace_id);
  if coalesce(policy->>'token','legacy') is distinct from p_policy_token then return 'conflict'; end if;
  if p_founder is not true and (policy #>> '{policy,plan}' is distinct from 'agency'
      or policy #>> '{policy,premium}' is distinct from 'true') then return 'forbidden'; end if;

  if jsonb_typeof(p_cases) is distinct from 'array' or jsonb_array_length(p_cases) < 1 then return 'invalid'; end if;
  if p_action not in ('save','delete','run') or jsonb_array_length(p_cases) > (case when p_action = 'run' then 10 else 1 end)
    then return 'invalid'; end if;
  if p_source_kind = 'form' and not exists (
    select 1 from public.workspace_quote_drafts where workspace_id = p_workspace_id and form_id = p_source_id::uuid
      and revision = p_source_revision
  ) then return 'conflict'; end if;

  -- Check every revision before writing any result so a selected batch is atomic.
  for entry in select value from jsonb_array_elements(p_cases) loop
    case_id := (entry->>'id')::uuid;
    expected_revision := (entry->>'revision')::integer;
    if p_action = 'save' and expected_revision = 0 then
      if (select count(*) from public.workspace_pricing_scenarios where workspace_id = p_workspace_id) >= 100 then return 'limit'; end if;
    elsif not exists (
      select 1 from public.workspace_pricing_scenarios
        where workspace_id = p_workspace_id and id = case_id and source_kind = p_source_kind
          and source_id = p_source_id and revision = expected_revision
    ) then return 'conflict'; end if;
  end loop;
  for entry in select value from jsonb_array_elements(p_cases) loop
    case_id := (entry->>'id')::uuid;
    expected_revision := (entry->>'revision')::integer;
    if p_action = 'save' and expected_revision = 0 then
      insert into public.workspace_pricing_scenarios (workspace_id,id,source_kind,source_id,name,answers,expected,required)
      values (p_workspace_id,case_id,p_source_kind,p_source_id,entry->>'name',entry->'answers',entry->'expected',(entry->>'required')::boolean);
    elsif p_action = 'save' then
      update public.workspace_pricing_scenarios set name = entry->>'name', answers = entry->'answers',
        expected = entry->'expected', required = (entry->>'required')::boolean, revision = revision + 1,
        result = null, pricing_digest = null, tested_revision = null, run_at = null
      where workspace_id = p_workspace_id and id = case_id;
    elsif p_action = 'delete' then
      delete from public.workspace_pricing_scenarios where workspace_id = p_workspace_id and id = case_id;
    else
      update public.workspace_pricing_scenarios set result = entry->'result',
        pricing_digest = p_pricing_digest, tested_revision = p_source_revision, run_at = now()
      where workspace_id = p_workspace_id and id = case_id;
    end if;
  end loop;
  return 'saved';
end;
$$;

-- Use the same workspace lock as scenario edits, draft changes and policy changes.
-- Stored results, never a client boolean, gate publication of a tested form.
create function public.publish_tested_quote(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_last_version integer,
  p_published_version integer, p_revision integer, p_policy_token text,
  p_pricing_digest text, p_workspace_currency text, p_workspace_time_zone text
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  if not exists (select 1 from public.workspaces where id = p_workspace_id
    and currency = p_workspace_currency and time_zone = p_workspace_time_zone) then return 'conflict'; end if;
  if exists (select 1 from public.workspace_pricing_scenarios
    where workspace_id = p_workspace_id and form_id = p_form_id and required
      and (pricing_digest is distinct from p_pricing_digest or result->>'passed' is distinct from 'true'))
    then return 'required-tests'; end if;

  return public.change_entitled_quote_publication(p_workspace_id,p_actor_id,p_form_id,'publish',
    p_last_version,p_published_version,p_revision,null,p_policy_token);
end;
$$;

revoke all on function public.change_pricing_scenarios(uuid,uuid,text,text,text,boolean,text,jsonb,text,integer),
  public.publish_tested_quote(uuid,uuid,uuid,integer,integer,integer,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.change_pricing_scenarios(uuid,uuid,text,text,text,boolean,text,jsonb,text,integer),
  public.publish_tested_quote(uuid,uuid,uuid,integer,integer,integer,text,text,text,text) to service_role;
