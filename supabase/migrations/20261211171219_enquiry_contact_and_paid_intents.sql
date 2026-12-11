alter table public.workspace_quote_enquiries
  alter column customer_email drop not null,
  add column customer_phone text check (customer_phone ~ '^\+?[0-9]{7,15}$'),
  add column customer_notes text check (char_length(customer_notes) between 1 and 500),
  add column source text not null default 'unknown' check (source in ('unknown','hosted','inline','popup')),
  add constraint quote_enquiry_reply_contact check (customer_email is not null or customer_phone is not null);

create index quote_enquiries_phone_rate on public.workspace_quote_enquiries (workspace_id, form_id, customer_phone, created_at desc)
  where customer_phone is not null;

grant select (customer_phone,customer_notes,source) on public.workspace_quote_enquiries to authenticated;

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
      quote_title,answers,line_items,total_cents,currency,pricing_engine_version,estimate_details)
  select v.workspace_id, v.form_id, v.version, p_submission_key, p_request_hash, p_customer_name, p_customer_email, phone, notes, source,
    v.configuration ->> 'title', p_snapshot -> 'answers', p_snapshot -> 'lineItems',
    (p_snapshot ->> 'totalCents')::bigint, v.currency, (p_snapshot ->> 'pricingEngineVersion')::integer, p_snapshot -> 'estimate'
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

create or replace function public.issue_enquiry_quotation(
  p_workspace_id uuid, p_actor_id uuid, p_enquiry_id uuid, p_valid_until date, p_terms text
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  enquiry public.workspace_quote_enquiries%rowtype;
  previous public.workspace_quotation_versions%rowtype;
  brand record;
  region record;
  usage record;
  now_at timestamptz;
  checked_total numeric;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  select * into enquiry from public.workspace_quote_enquiries
    where workspace_id = p_workspace_id and id = p_enquiry_id;
  if not found then return 'not-found'; end if;

  select * into previous from public.workspace_quotation_versions
    where workspace_id = p_workspace_id and enquiry_id = p_enquiry_id and revision = 1;
  if found then
    if (previous.valid_until, previous.terms) is not distinct from (p_valid_until, p_terms) then return 'duplicate'; end if;
    return 'conflict';
  end if;

  if enquiry.total_cents is null or coalesce(enquiry.estimate_details ->> 'outcome','exact') <> 'exact'
    then return 'review-required'; end if;
  now_at := clock_timestamp();
  select locale, time_zone, contact_email into strict region from public.workspaces where id = p_workspace_id;
  if p_terms is null or char_length(p_terms) > 2000 or p_valid_until is null
    or p_valid_until < (now_at at time zone region.time_zone)::date then return 'invalid'; end if;

  select * into strict usage from public.workspace_quotation_usage(p_workspace_id, now_at);
  if usage.used >= usage.allowance then return 'limit'; end if;

  -- Only the independently calculated, persisted estimate can be issued.
  select coalesce(sum(line.cents),0) into checked_total from jsonb_to_recordset(enquiry.line_items) as line(cents bigint);
  if checked_total is distinct from enquiry.total_cents then return 'invalid-estimate'; end if;
  select business_name, brand_color, logo_path into strict brand from public.workspace_quote_versions
    where (workspace_id, form_id, version) = (p_workspace_id, enquiry.form_id, enquiry.quote_version);

  insert into public.workspace_quotation_versions
    (workspace_id, enquiry_id, issued_by, issued_at, valid_until, terms, total_cents, currency, snapshot)
  values (p_workspace_id, p_enquiry_id, p_actor_id, now_at, p_valid_until, p_terms, checked_total, enquiry.currency,
    jsonb_build_object('title', enquiry.quote_title, 'customerName', enquiry.customer_name, 'customerEmail', coalesce(enquiry.customer_email, ''),
      'businessName', brand.business_name, 'businessEmail', region.contact_email, 'brandColor', brand.brand_color,
      'logoPath', brand.logo_path, 'locale', region.locale, 'timeZone', region.time_zone,
      'formId', enquiry.form_id, 'sourceVersion', enquiry.quote_version, 'pricingEngineVersion', enquiry.pricing_engine_version,
      'lines', enquiry.line_items) || case when enquiry.estimate_details is null then '{}'::jsonb
      else jsonb_build_object('estimateDetails', enquiry.estimate_details) end);
  return 'issued';
end;
$$;

drop function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid);

create or replace function public.search_workspace_enquiries(
  p_workspace_id uuid, p_search text, p_status text, p_before_at timestamptz, p_before_id uuid
) returns table (
  id uuid, quote_version integer, quote_title text, customer_name text, customer_email text,
  customer_phone text, customer_notes text, source text, created_at timestamptz, answers jsonb, line_items jsonb, total_cents bigint, currency text,
  follow_up_status text, follow_up_notes text, follow_up_version integer, estimate_details jsonb
)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.quote_version, e.quote_title, e.customer_name, e.customer_email, e.customer_phone, e.customer_notes, e.source, e.created_at,
    e.answers, e.line_items, e.total_cents, e.currency, e.follow_up_status, e.follow_up_notes, e.follow_up_version, e.estimate_details
  from public.workspace_quote_enquiries e
  where e.workspace_id = p_workspace_id and char_length(p_search) <= 160
    and (p_status is null or e.follow_up_status = p_status)
    and (p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id))
    and (p_search = '' or strpos(lower(concat_ws(' ', e.customer_name, e.customer_email, e.customer_phone, e.quote_title)), lower(p_search)) > 0)
  order by e.created_at desc, e.id desc limit 25;
$$;

revoke all on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid) to authenticated;

create or replace function public.claim_quote_enquiry_notifications(p_workspace_id uuid default null)
returns table (workspace_id uuid, enquiry_id uuid, claim_token uuid, may_send boolean, recipient text, business_name text)
language sql security invoker set search_path = '' as $$
  with due as (
    select o.workspace_id, o.enquiry_id, o.attempt_count
    from public.workspace_quote_enquiry_outbox o
    cross join lateral (select public.workspace_pricing_policy(o.workspace_id) -> 'policy' as effective) access
    where access.effective ->> 'premium' = 'true' and access.effective ->> 'plan' in ('starter','growth','agency')
      and o.delivery_status in ('queued', 'retrying')
      and o.next_attempt_at <= statement_timestamp()
      and (p_workspace_id is null or o.workspace_id = p_workspace_id)
    order by o.next_attempt_at, o.created_at, o.workspace_id, o.enquiry_id
    limit 8
    for update skip locked
  ), claimed as (
    update public.workspace_quote_enquiry_outbox o
    set claim_token = gen_random_uuid(),
      next_attempt_at = statement_timestamp() + interval '60 seconds',
      attempt_count = least(o.attempt_count + 1, 6)
    from due d
    where (o.workspace_id, o.enquiry_id) = (d.workspace_id, d.enquiry_id)
    -- After five attempts, only look for an existing capture before finalizing the job.
    returning o.workspace_id, o.enquiry_id, o.claim_token, d.attempt_count < 5 as may_send
  )
  select c.workspace_id, c.enquiry_id, c.claim_token, c.may_send, w.contact_email, w.name
  from claimed c join public.workspaces w on w.id = c.workspace_id;
$$;
