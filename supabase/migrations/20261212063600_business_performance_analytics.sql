alter table public.workspace_quote_form_visits
  add column viewed_at timestamptz,
  add column analytics_source text not null default 'unknown'
    check (analytics_source in ('shared','inline','popup','qr','button','unknown'));

alter table public.workspace_quote_enquiries
  add column analytics_source text not null default 'unknown'
    check (analytics_source in ('shared','inline','popup','qr','button','unknown')),
  add column analytics_excluded boolean not null default false;

create index quote_form_visits_time on public.workspace_quote_form_visits (workspace_id, viewed_at)
  where viewed_at is not null;
create index quotation_acceptances_time on public.workspace_quotation_acceptances (workspace_id, accepted_at);

grant insert (analytics_source, analytics_excluded) on public.workspace_quote_enquiries to service_role;
grant select (analytics_source, analytics_excluded) on public.workspace_quote_enquiries to service_role;

drop function public.record_quote_form_visit(text, integer, uuid, boolean, uuid);
create function public.record_quote_form_visit(p_slug text, p_version integer, p_visit_id uuid, p_estimated boolean, p_actor_id uuid, p_source text default 'unknown')
returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  form public.workspace_quote_forms%rowtype;
  counted_date date;
  hashed_visit bytea;
  viewed_at timestamptz := statement_timestamp();
begin
  if p_visit_id is null or p_estimated is null or p_version is null then return false; end if;
  select * into form from public.workspace_quote_forms where slug = p_slug;
  if not found or form.published_version is distinct from p_version then return false; end if;
  if p_actor_id is not null and exists (
    select 1 from public.workspace_memberships where workspace_id = form.workspace_id and user_id = p_actor_id
  ) then return true; end if;
  select (viewed_at at time zone time_zone)::date into strict counted_date
    from public.workspaces where id = form.workspace_id;
  hashed_visit := sha256(convert_to(form.id::text || ':' || counted_date::text || ':' || p_visit_id::text, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(form.workspace_id::text || form.id::text, 52105));
  if p_estimated then
    update public.workspace_quote_form_visits as v set estimated = true
      where (v.workspace_id, v.form_id, v.local_date, v.visit_digest) = (form.workspace_id, form.id, counted_date, hashed_visit);
    if found then return true; end if;
  elsif exists (select 1 from public.workspace_quote_form_visits as v
    where (v.workspace_id, v.form_id, v.local_date, v.visit_digest) = (form.workspace_id, form.id, counted_date, hashed_visit)
  ) then return true; end if;
  -- Bound daily write amplification per form, independently of subscription metering.
  if exists (select 1 from public.workspace_quote_form_visits as v
      where (v.workspace_id, v.form_id, v.local_date) = (form.workspace_id, form.id, counted_date)
      offset 9999 limit 1) then return true; end if;
  insert into public.workspace_quote_form_visits (workspace_id, form_id, local_date, visit_digest, estimated, viewed_at, analytics_source)
    values (form.workspace_id, form.id, counted_date, hashed_visit, p_estimated, viewed_at, coalesce(p_source, 'unknown'))
    on conflict do nothing;
  return true;
end;
$$;

create or replace function public.persist_quote_enquiry(
  p_slug text, p_version integer, p_submission_key uuid, p_request_hash text,
  p_customer_name text, p_customer_email text, p_snapshot jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  enquiry public.workspace_quote_enquiries%rowtype;
  phone text := p_snapshot #>> '{contact,phone}';
  notes text := p_snapshot #>> '{contact,notes}';
  source text := coalesce(p_snapshot ->> 'source', 'unknown');
  policy jsonb;
begin
  select * into selected from public.workspace_quote_forms where slug = p_slug for no key update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;

  select * into enquiry from public.workspace_quote_enquiries
    where workspace_id = selected.workspace_id and form_id = selected.id and submission_key = p_submission_key;
  if found then
    if enquiry.request_hash is distinct from p_request_hash then
      return jsonb_build_object('status', 'submission-conflict');
    end if;
    return jsonb_build_object('status', 'duplicate', 'reference', enquiry.id,
      'totalCents', enquiry.total_cents, 'currency', enquiry.currency)
      || case when enquiry.estimate_details is null then '{}'::jsonb
        else jsonb_build_object('estimate', enquiry.estimate_details) end;
  end if;

  if selected.published_version is null then return jsonb_build_object('status', 'unavailable'); end if;
  if selected.published_version is distinct from p_version or p_snapshot is null then
    return jsonb_build_object('status', 'stale');
  end if;

  if (select count(*) from public.workspace_quote_enquiries
    where workspace_id = selected.workspace_id and form_id = selected.id
      and customer_email = p_customer_email and created_at > clock_timestamp() - interval '1 minute') >= 5
    or (phone is not null and (select count(*) from public.workspace_quote_enquiries
      where workspace_id = selected.workspace_id and form_id = selected.id
        and customer_phone = phone and created_at > clock_timestamp() - interval '1 minute') >= 5) then
    return jsonb_build_object('status', 'rate-limited');
  end if;

  insert into public.workspace_quote_enquiries
    (workspace_id,form_id,quote_version,submission_key,request_hash,customer_name,customer_email,customer_phone,customer_notes,source,
      quote_title,answers,line_items,total_cents,currency,pricing_engine_version,estimate_details,analytics_source,analytics_excluded)
  select v.workspace_id, v.form_id, v.version, p_submission_key, p_request_hash, p_customer_name, p_customer_email, phone, notes, source,
    v.configuration ->> 'title', p_snapshot -> 'answers', p_snapshot -> 'lineItems',
    (p_snapshot ->> 'totalCents')::bigint, v.currency, (p_snapshot ->> 'pricingEngineVersion')::integer, p_snapshot -> 'estimate',
    coalesce(p_snapshot ->> 'analyticsSource', 'unknown'),
    coalesce((p_snapshot ->> 'analyticsExcluded')::boolean, false) or exists (
      select 1 from public.workspace_memberships m
      where m.workspace_id = selected.workspace_id and m.user_id = (p_snapshot ->> 'analyticsActor')::uuid
    )
  from public.workspace_quote_versions v
  where (v.workspace_id,v.form_id,v.version) = (selected.workspace_id,selected.id,p_version)
    and coalesce(v.configuration #>> '{pricingModel,version}','1') = p_snapshot ->> 'pricingEngineVersion'
    and (
      coalesce(v.configuration #>> '{pricingModel,outcome}','exact') = coalesce(p_snapshot #>> '{estimate,outcome}','exact')
      or (v.configuration #>> '{conditions,version}' = '1' and p_snapshot #>> '{estimate,conditionVersion}' = '1'
        and (
          (p_snapshot #>> '{estimate,outcome}' = 'manual' and v.configuration #> '{conditions,template,reviewAbove}' is not null)
          or exists (
            select 1 from jsonb_array_elements(v.configuration #> '{conditions,rules}') as rule(value)
              where rule.value #>> '{then,action}' = 'outcome'
                and rule.value #>> '{then,outcome}' = p_snapshot #>> '{estimate,outcome}'
          )
        )
      )
    )
  returning * into enquiry;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;

  policy := public.workspace_pricing_policy(enquiry.workspace_id) -> 'policy';
  if policy ->> 'premium' = 'true' and policy ->> 'plan' in ('starter','growth','agency') then
    insert into public.workspace_quote_enquiry_outbox (workspace_id,enquiry_id) values (enquiry.workspace_id,enquiry.id);
  end if;
  return jsonb_build_object('status', 'saved', 'reference', enquiry.id,
    'totalCents', enquiry.total_cents, 'currency', enquiry.currency)
      || case when enquiry.estimate_details is null then '{}'::jsonb
        else jsonb_build_object('estimate', enquiry.estimate_details) end;
end;
$$;

create function public.workspace_business_performance(
  p_workspace_id uuid, p_actor_id uuid, p_days integer, p_form_id uuid default null
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  zone text;
  first_date date;
  last_date date;
  start_at timestamptz;
  end_at timestamptz := statement_timestamp();
  result jsonb;
begin
  if p_days is null or p_days not in (7, 30, 90) or not exists (
    select 1 from public.workspace_memberships m
    where m.workspace_id = p_workspace_id and m.user_id = p_actor_id and m.role in ('owner','admin')
  ) then return null; end if;

  select w.time_zone into strict zone from public.workspaces w where w.id = p_workspace_id;
  last_date := (end_at at time zone zone)::date;
  first_date := last_date - (p_days - 1);
  start_at := first_date::timestamp at time zone zone;

  with generators as materialized (
    select f.id, coalesce(nullif(v.configuration ->> 'title', ''), 'Quotation generator') as title
    from public.workspace_quote_forms f
    join public.workspace_quote_versions v
      on (v.workspace_id, v.form_id, v.version) = (f.workspace_id, f.id, f.last_version)
    where f.workspace_id = p_workspace_id
  ),
  visit_counts as (
    select v.analytics_source, count(*) as views
    from public.workspace_quote_form_visits v
    where v.workspace_id = p_workspace_id and (p_form_id is null or v.form_id = p_form_id)
      and ((v.viewed_at >= start_at and v.viewed_at < end_at)
        or (v.viewed_at is null and v.local_date between first_date and last_date))
    group by v.analytics_source
  ),
  enquiry_counts as (
    select e.analytics_source, count(*) as enquiries
    from public.workspace_quote_enquiries e
    where e.workspace_id = p_workspace_id and (p_form_id is null or e.form_id = p_form_id)
      and e.created_at >= start_at and e.created_at < end_at and not e.analytics_excluded
    group by e.analytics_source
  ),
  acceptance_count as (
    select count(*) as accepted
    from public.workspace_quotation_acceptances a
    join public.workspace_quotation_versions q
      on (q.workspace_id, q.id, q.revision) = (a.workspace_id, a.quotation_id, a.revision)
    left join public.workspace_quote_enquiries e
      on (e.workspace_id, e.id) = (q.workspace_id, q.enquiry_id)
    where a.workspace_id = p_workspace_id and a.accepted_at >= start_at and a.accepted_at < end_at
      and (p_form_id is null or e.form_id = p_form_id)
      and (e.id is null or e.analytics_excluded is not true)
  ),
  sources as (
    select s.source, s.position, coalesce(v.views, 0) as views, coalesce(e.enquiries, 0) as enquiries
    from unnest(array['shared','inline','popup','qr','button','unknown']) with ordinality s(source, position)
    left join visit_counts v on v.analytics_source = s.source
    left join enquiry_counts e on e.analytics_source = s.source
  )
  select case when p_form_id is not null and not exists (select 1 from generators g where g.id = p_form_id)
    then '{"code":"generator-not-found"}'::jsonb
    else jsonb_build_object('firstDate', first_date, 'lastDate', last_date, 'timeZone', zone,
      'views', sum(s.views), 'enquiries', sum(s.enquiries), 'accepted', (select accepted from acceptance_count),
      'sources', jsonb_agg(jsonb_build_object('source', s.source, 'views', s.views, 'enquiries', s.enquiries)
        order by s.enquiries desc, s.position),
      'generators', coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'title',g.title)
        order by lower(g.title),g.id) from generators g), '[]'::jsonb)) end into result
  from sources s;
  return result;
end;
$$;

revoke all on function public.record_quote_form_visit(text,integer,uuid,boolean,uuid,text),
  public.workspace_business_performance(uuid,uuid,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_quote_form_visit(text,integer,uuid,boolean,uuid,text),
  public.workspace_business_performance(uuid,uuid,integer,uuid) to service_role;
