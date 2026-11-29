create table public.workspace_quote_form_visits (
  workspace_id uuid not null,
  form_id uuid not null,
  local_date date not null,
  visit_digest bytea not null check (octet_length(visit_digest) = 32),
  estimated boolean not null default false,
  primary key (workspace_id, form_id, local_date, visit_digest),
  foreign key (workspace_id, form_id) references public.workspace_quote_forms(workspace_id, id) on delete cascade
);
create index quote_form_visits_reporting on public.workspace_quote_form_visits (workspace_id, local_date);
alter table public.workspace_quote_form_visits enable row level security;
revoke all on public.workspace_quote_form_visits from public, anon, authenticated, service_role;
grant select, insert, update (estimated) on public.workspace_quote_form_visits to service_role;

create function public.record_quote_form_visit(p_slug text, p_version integer, p_visit_id uuid, p_estimated boolean, p_actor_id uuid)
returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  form public.workspace_quote_forms%rowtype;
  counted_date date;
  hashed_visit bytea;
begin
  if p_visit_id is null or p_estimated is null or p_version is null then return false; end if;
  select * into form from public.workspace_quote_forms where slug = p_slug;
  if not found or form.published_version is distinct from p_version then return false; end if;
  if p_actor_id is not null and exists (
    select 1 from public.workspace_memberships where workspace_id = form.workspace_id and user_id = p_actor_id
  ) then return true; end if;
  select (clock_timestamp() at time zone time_zone)::date into strict counted_date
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
  insert into public.workspace_quote_form_visits (workspace_id, form_id, local_date, visit_digest, estimated)
    values (form.workspace_id, form.id, counted_date, hashed_visit, p_estimated)
    on conflict do nothing;
  return true;
end;
$$;

create function public.workspace_conversion_report(p_workspace_id uuid, p_actor_id uuid, p_days integer) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  zone text;
  first_date date;
  last_date date;
  start_at timestamptz;
  end_at timestamptz;
  result jsonb;
begin
  if p_days is null or p_days not in (7, 30, 90) or not exists (
    select 1 from public.workspace_memberships where workspace_id = p_workspace_id
      and user_id = p_actor_id and role in ('owner', 'admin')
  ) then return null; end if;

  select time_zone into strict zone from public.workspaces where id = p_workspace_id;
  last_date := (statement_timestamp() at time zone zone)::date;
  first_date := last_date - (p_days - 1);
  start_at := first_date::timestamp at time zone zone;
  end_at := least((last_date + 1)::timestamp at time zone zone, statement_timestamp());

  with visits as (
    select count(*) as views, count(*) filter (where estimated) as estimates
    from public.workspace_quote_form_visits where workspace_id = p_workspace_id and local_date between first_date and last_date
  ),
  enquiries as (
    select count(*) as received, count(*) filter (where follow_up_status = 'won') as won
    from public.workspace_quote_enquiries
    where workspace_id = p_workspace_id and created_at >= start_at and created_at < end_at
  ),
  quotes as materialized (
    select q.id,
      exists (select 1 from public.workspace_quotation_acceptances a
        where (a.workspace_id, a.quotation_id) = (q.workspace_id, q.id) and a.accepted_at < end_at) as accepted,
      outcome.status, quoted.currency, quoted.total_cents
    from public.workspace_quotation_versions q
    left join lateral (
      select e.status, e.revision from public.workspace_quotation_outcome_events e
      where (e.workspace_id, e.quotation_id) = (q.workspace_id, q.id) and e.recorded_at < end_at
      order by e.event_version desc limit 1
    ) as outcome on true
    left join public.workspace_quotation_versions quoted
      on (quoted.workspace_id, quoted.id, quoted.revision) = (q.workspace_id, q.id, outcome.revision)
    where q.workspace_id = p_workspace_id and q.revision = 1 and q.issued_at >= start_at and q.issued_at < end_at
  ),
  wins as (
    select currency, sum(total_cents)::text as cents from quotes where status = 'won' group by currency
  )
  select jsonb_build_object('firstDate', first_date, 'lastDate', last_date, 'timeZone', zone,
    'views', visits.views, 'estimates', visits.estimates,
    'enquiries', enquiries.received, 'enquiriesWon', enquiries.won,
    'quotations', (select count(*) from quotes),
    'accepted', (select count(*) from quotes where accepted),
    'won', (select count(*) from quotes where status = 'won'),
    'estimatedRevenue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'cents', cents) order by currency)
      from wins), '[]'::jsonb)) into result
  from visits cross join enquiries;
  return result;
end;
$$;

revoke all on function public.record_quote_form_visit(text, integer, uuid, boolean, uuid),
  public.workspace_conversion_report(uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_quote_form_visit(text, integer, uuid, boolean, uuid),
  public.workspace_conversion_report(uuid, uuid, integer) to service_role;
