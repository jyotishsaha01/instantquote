alter table public.workspace_quote_enquiries
  drop constraint workspace_quote_enquiries_follow_up_status_check,
  add constraint workspace_quote_enquiries_follow_up_status_check
    check (follow_up_status in ('new', 'contacted', 'quotation-sent', 'won', 'lost'));

alter table public.workspace_enquiry_status_events
  drop constraint workspace_enquiry_status_events_previous_status_check,
  drop constraint workspace_enquiry_status_events_check,
  add constraint workspace_enquiry_status_events_previous_status_check
    check (previous_status in ('new', 'contacted', 'quotation-sent', 'won', 'lost')),
  add constraint workspace_enquiry_status_events_check
    check (status in ('new', 'contacted', 'quotation-sent', 'won', 'lost') and status <> previous_status);

create function public.workspace_enquiry_dashboard(
  p_workspace_id uuid, p_search text, p_status text, p_before_at timestamptz, p_before_id uuid,
  p_source text, p_from date, p_until date, p_time_zone text, p_oldest_first boolean
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with matching as not materialized (
    select e.id, e.created_at
    from public.workspace_quote_enquiries e
    where e.workspace_id = p_workspace_id and char_length(p_search) <= 160
      and (p_status is null or e.follow_up_status = p_status)
      and (p_source is null or e.source = p_source)
      and (p_from is null or e.created_at >= (p_from::timestamp at time zone p_time_zone))
      and (p_until is null or e.created_at < ((p_until + 1)::timestamp at time zone p_time_zone))
      and (p_search = '' or strpos(lower(concat_ws(' ', e.customer_name, e.customer_email, e.customer_phone, e.quote_title, e.id::text)), lower(p_search)) > 0)
  ), selected as (
    select id, created_at
    from matching
    where p_before_at is null
      or (not p_oldest_first and (created_at, id) < (p_before_at, p_before_id))
      or (p_oldest_first and (created_at, id) > (p_before_at, p_before_id))
    order by case when p_oldest_first then created_at end, case when p_oldest_first then id end,
      created_at desc, id desc
    limit 25
  ), page as (
    select e.id, e.quote_version, e.quote_title, e.customer_name, e.customer_email, e.customer_phone, e.customer_notes,
      e.source, e.created_at, e.answers, e.line_items, e.total_cents, e.currency, e.follow_up_status,
      e.follow_up_notes, e.follow_up_version, e.estimate_details
    from selected s
    join public.workspace_quote_enquiries e on e.workspace_id = p_workspace_id and e.id = s.id
  ), currency_totals as (
    select e.currency, count(*) as count,
      count(*) filter (where e.follow_up_status = 'new') as new_count,
      count(*) filter (where e.follow_up_status = 'won') as won_count,
      sum(e.total_cents) filter (where e.follow_up_status in ('new', 'contacted', 'quotation-sent')) as open_total
    from public.workspace_quote_enquiries e
    where p_before_at is null and e.workspace_id = p_workspace_id
    group by e.currency
  )
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(to_jsonb(page) order by
      case when p_oldest_first then created_at end, case when p_oldest_first then id end,
      created_at desc, id desc), '[]'::jsonb) from page),
    'matchingCount', case when p_before_at is null then (select count(*) from matching) end,
    'summary', case when p_before_at is null then (
      select jsonb_build_object('total', coalesce(sum(count), 0), 'newCount', coalesce(sum(new_count), 0),
        'wonCount', coalesce(sum(won_count), 0), 'openValue', coalesce(
          jsonb_agg(jsonb_build_object('currency', currency, 'minorUnits', open_total::text) order by currency)
            filter (where open_total is not null), '[]'::jsonb))
      from currency_totals
    ) end
  );
$$;

revoke all on function public.workspace_enquiry_dashboard(uuid, text, text, timestamptz, uuid, text, date, date, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.workspace_enquiry_dashboard(uuid, text, text, timestamptz, uuid, text, date, date, text, boolean)
  to authenticated;
