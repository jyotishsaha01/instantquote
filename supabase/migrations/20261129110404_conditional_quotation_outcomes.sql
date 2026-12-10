-- Only the service can submit a recalculated result. Restrict alternate outcomes to
-- actions declared in the selected immutable version. Older snapshots keep the original guard.
alter table public.workspace_quote_enquiries
  drop constraint quote_enquiries_price_outcome,
  add constraint quote_enquiries_price_outcome check (
    (pricing_engine_version = 1 and estimate_details is null and total_cents is not null)
    or (estimate_details is not null and jsonb_typeof(estimate_details) = 'object'
      and (pricing_engine_version = 2
        or (pricing_engine_version = 1 and coalesce(estimate_details ->> 'conditionVersion' = '1', false)))
      and coalesce(case estimate_details ->> 'outcome'
        when 'manual' then total_cents is null and line_items = '[]'::jsonb
        when 'exact' then total_cents is not null
          and not (estimate_details ? 'upperCents')
          and (not (estimate_details ? 'depositCents')
            or (estimate_details ->> 'depositCents')::bigint between 0 and total_cents)
          and (not (estimate_details ? 'tipCents')
            or (estimate_details ->> 'tipCents')::bigint between 0 and total_cents)
        when 'range' then total_cents is not null and (estimate_details ->> 'upperCents')::bigint
          between total_cents and 9007199254740991 and not (estimate_details ?| array['tipCents','depositCents'])
        else false end, false)));

create or replace function public.persist_quote_enquiry(
  p_slug text, p_version integer, p_submission_key uuid, p_request_hash text,
  p_customer_name text, p_customer_email text, p_snapshot jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  enquiry public.workspace_quote_enquiries%rowtype;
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
      and customer_email = p_customer_email and created_at > clock_timestamp() - interval '1 minute') >= 5 then
    return jsonb_build_object('status', 'rate-limited');
  end if;

  insert into public.workspace_quote_enquiries
    (workspace_id,form_id,quote_version,submission_key,request_hash,customer_name,customer_email,
      quote_title,answers,line_items,total_cents,currency,pricing_engine_version,estimate_details)
  select v.workspace_id, v.form_id, v.version, p_submission_key, p_request_hash, p_customer_name, p_customer_email,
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

  insert into public.workspace_quote_enquiry_outbox (workspace_id,enquiry_id) values (enquiry.workspace_id,enquiry.id);
  return jsonb_build_object('status', 'saved', 'reference', enquiry.id,
    'totalCents', enquiry.total_cents, 'currency', enquiry.currency)
      || case when enquiry.estimate_details is null then '{}'::jsonb
        else jsonb_build_object('estimate', enquiry.estimate_details) end;
end;
$$;
