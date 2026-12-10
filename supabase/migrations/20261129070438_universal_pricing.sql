-- Existing version-one records retain their original currency and price representation.

alter table public.workspaces
  drop constraint workspaces_currency_check,
  add constraint workspaces_currency_check check (currency in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD'));

alter table public.workspace_quote_versions
  drop constraint workspace_quote_versions_currency_check,
  add constraint workspace_quote_versions_currency_check check (currency in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD'));

alter table public.workspace_quote_enquiries
  drop constraint workspace_quote_enquiries_currency_check,
  add constraint workspace_quote_enquiries_currency_check check (currency in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD'));

alter table public.workspace_quotation_versions
  drop constraint workspace_quotation_versions_currency_check,
  add constraint workspace_quotation_versions_currency_check check (currency in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD'));

alter table public.workspace_catalogue_services
  drop constraint workspace_catalogue_services_currency_check,
  add constraint workspace_catalogue_services_currency_check check (currency in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD'));

create or replace function public.save_catalogue_service(
  p_workspace_id uuid, p_actor_id uuid, p_service_id uuid, p_version integer, p_action text,
  p_name text, p_currency text, p_unit_cents integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_catalogue_services%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  if p_version is null or p_version < 0 or p_action is null or p_action not in ('save', 'archive', 'restore') then return 'invalid'; end if;

  select * into existing from public.workspace_catalogue_services
    where (workspace_id, id) = (p_workspace_id, p_service_id);
  if p_action = 'save' then
    if p_name is null or char_length(trim(p_name)) not between 1 and 120 or p_currency is null
      or p_currency not in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD') or p_unit_cents is null
      or p_unit_cents not between 0 and 100000000 then return 'invalid'; end if;
    if not found then
      if p_version <> 0 then return 'not-found'; end if;
      insert into public.workspace_catalogue_services (workspace_id, id, name, currency, unit_cents)
        values (p_workspace_id, p_service_id, trim(p_name), p_currency, p_unit_cents);
      return 'created';
    end if;
    if existing.archived_at is not null then return 'conflict'; end if;
    if (existing.name, existing.currency, existing.unit_cents) = (trim(p_name), p_currency, p_unit_cents) then return 'unchanged'; end if;
    if existing.version <> p_version then return 'conflict'; end if;
    update public.workspace_catalogue_services set name = trim(p_name), currency = p_currency,
      unit_cents = p_unit_cents, version = existing.version + 1 where (workspace_id, id) = (p_workspace_id, p_service_id);
    return 'saved';
  end if;

  if not found then return 'not-found'; end if;
  if existing.version <> p_version then return 'conflict'; end if;
  if (p_action = 'archive') = (existing.archived_at is not null) then return 'unchanged'; end if;
  update public.workspace_catalogue_services set archived_at = case when p_action = 'archive' then clock_timestamp() end,
    version = existing.version + 1 where (workspace_id, id) = (p_workspace_id, p_service_id);
  return 'saved';
end;
$$;


alter table public.workspace_quote_versions add column locale text;

create function private.snapshot_quote_locale() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.restored_from is null then
    select w.locale into new.locale from public.workspaces w where w.id = new.workspace_id;
  else
    select v.locale into new.locale from public.workspace_quote_versions v
      where (v.workspace_id,v.form_id,v.version) = (new.workspace_id,new.form_id,new.restored_from);
  end if;
  return new;
end;
$$;
revoke all on function private.snapshot_quote_locale() from public, anon, authenticated, service_role;
create trigger snapshot_quote_locale before insert on public.workspace_quote_versions
for each row execute function private.snapshot_quote_locale();

alter table public.workspace_quote_enquiries
  alter column total_cents drop not null,
  add column estimate_details jsonb,
  add constraint quote_enquiries_price_outcome check (
    (pricing_engine_version = 1 and estimate_details is null and total_cents is not null)
    or (pricing_engine_version = 2 and estimate_details is not null and jsonb_typeof(estimate_details) = 'object'
      and coalesce(case estimate_details ->> 'outcome'
        when 'manual' then total_cents is null and line_items = '[]'::jsonb
        when 'exact' then total_cents is not null
          and not (estimate_details ? 'upperCents')
          and (not (estimate_details ? 'depositCents') or
            ((estimate_details ->> 'depositCents')::bigint between 0 and total_cents))
          and (not (estimate_details ? 'tipCents') or
            ((estimate_details ->> 'tipCents')::bigint between 0 and total_cents))
        when 'range' then total_cents is not null and (estimate_details ->> 'upperCents')::bigint
          between total_cents and 9007199254740991 and not (estimate_details ?| array['tipCents','depositCents'])
        else false end, false))
  );
grant select (estimate_details) on public.workspace_quote_enquiries to authenticated;

create or replace function public.current_workspace_quote(p_slug text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('configuration', v.configuration, 'version', v.version,
    'business', v.business_name, 'color', v.brand_color, 'currency', v.currency, 'logoPath', v.logo_path,
    'branding', v.branding, 'coverPath', v.cover_path, 'description', v.business_description, 'locale', v.locale, 'timeZone', v.time_zone)
  from public.workspace_quote_forms f join public.workspace_quote_versions v
    on (v.workspace_id, v.form_id, v.version) = (f.workspace_id, f.id, f.published_version)
  where f.slug = p_slug;
$$;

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
    and coalesce(v.configuration #>> '{pricingModel,outcome}','exact') = coalesce(p_snapshot #>> '{estimate,outcome}','exact')
  returning * into enquiry;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;

  insert into public.workspace_quote_enquiry_outbox (workspace_id,enquiry_id) values (enquiry.workspace_id,enquiry.id);
  return jsonb_build_object('status', 'saved', 'reference', enquiry.id,
    'totalCents', enquiry.total_cents, 'currency', enquiry.currency)
      || case when enquiry.estimate_details is null then '{}'::jsonb
        else jsonb_build_object('estimate', enquiry.estimate_details) end;
end;
$$;

create or replace function public.submit_quote_enquiry(
  p_slug text, p_version integer, p_submission_key uuid, p_request_hash text,
  p_customer_name text, p_customer_email text, p_snapshot jsonb, p_link_digest text default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  version public.workspace_quote_versions%rowtype;
  automatic jsonb;
  saved jsonb;
  enquiry_id uuid;
  workspace_zone text;
  validity_days integer;
  quotation_id uuid;
  issue_status text;
  link jsonb;
begin
  select v.* into version from public.workspace_quote_versions v
    join public.workspace_quote_forms f on (f.workspace_id, f.id) = (v.workspace_id, v.form_id)
    where f.slug = p_slug and v.version = p_version;
  automatic := version.configuration -> 'automaticIssuance';
  if jsonb_typeof(automatic) = 'object' and version.published_by is not null then
    -- Keep the workspace → form lock order used by publishing and all first issuances.
    perform 1 from public.workspaces where id = version.workspace_id for no key update;
  end if;

  saved := public.persist_quote_enquiry(p_slug, p_version, p_submission_key, p_request_hash, p_customer_name, p_customer_email, p_snapshot);
  if saved ->> 'status' not in ('saved', 'duplicate') or p_link_digest is null or p_link_digest !~ '^[0-9a-f]{64}$' then
    return saved;
  end if;
  enquiry_id := (saved ->> 'reference')::uuid;

  if saved ->> 'status' = 'saved' and jsonb_typeof(automatic) = 'object' and version.published_by is not null then
    begin
      if coalesce(p_snapshot ->> 'pricingEngineVersion','') not in ('1','2')
        or coalesce(p_snapshot #>> '{estimate,outcome}', 'exact') <> 'exact'
        or coalesce(char_length(trim(automatic ->> 'terms')), 0) not between 1 and 2000
        or jsonb_typeof(automatic -> 'acceptanceEnabled') is distinct from 'boolean'
        or not coalesce((automatic ->> 'validityDays') ~ '^[0-9]{1,2}$', false)
        or (automatic ->> 'maxTotalCents' is not null
          and (saved ->> 'totalCents')::bigint > (automatic ->> 'maxTotalCents')::bigint) then
        return saved;
      end if;
      validity_days := (automatic ->> 'validityDays')::integer;
      if validity_days not between 1 and 90 then return saved; end if;
      select time_zone into strict workspace_zone from public.workspaces where id = version.workspace_id;
      issue_status := public.issue_enquiry_quotation(version.workspace_id, version.published_by, enquiry_id,
        (clock_timestamp() at time zone workspace_zone)::date + (validity_days - 1), trim(automatic ->> 'terms'));
      if issue_status <> 'issued' then return saved; end if;

      select id into strict quotation_id from public.workspace_quotation_versions q
        where q.workspace_id = version.workspace_id and q.enquiry_id = (saved ->> 'reference')::uuid and q.revision = 1;
      link := public.change_quotation_share(version.workspace_id, version.published_by, quotation_id, 1, null, p_link_digest);
      if link ->> 'status' is distinct from 'saved' then raise exception 'Automatic quotation link unavailable'; end if;
      if (automatic ->> 'acceptanceEnabled')::boolean and public.configure_quotation_share(
        version.workspace_id, version.published_by, quotation_id, 1, (link ->> 'generation')::uuid, true, null, null, null
      ) is null then raise exception 'Automatic quotation preferences unavailable'; end if;
    exception when others then
      -- Issuance and sharing roll back together. The saved enquiry and its outbox entry remain.
      return saved;
    end;
  end if;

  if exists (
    select 1 from public.read_shared_quotation(p_link_digest) as share
      where share.workspace_id = version.workspace_id and share.version ->> 'enquiry_id' = enquiry_id::text
  ) then
    return saved || jsonb_build_object('formalQuotationAvailable', true);
  end if;
  return saved;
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
    jsonb_build_object('title', enquiry.quote_title, 'customerName', enquiry.customer_name, 'customerEmail', enquiry.customer_email,
      'businessName', brand.business_name, 'businessEmail', region.contact_email, 'brandColor', brand.brand_color,
      'logoPath', brand.logo_path, 'locale', region.locale, 'timeZone', region.time_zone,
      'formId', enquiry.form_id, 'sourceVersion', enquiry.quote_version, 'pricingEngineVersion', enquiry.pricing_engine_version,
      'lines', enquiry.line_items) || case when enquiry.estimate_details is null then '{}'::jsonb
      else jsonb_build_object('estimateDetails', enquiry.estimate_details) end);
  return 'issued';
end;
$$;

create or replace function public.issue_manual_quotation(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
  workspace record;
  usage record;
  now_at timestamptz;
  valid_until date;
  price jsonb;
  currency text;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return 'forbidden'; end if;
  select * into existing from public.workspace_manual_quotation_drafts
    where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  if not found then return 'not-found'; end if;
  if existing.version is distinct from p_version then return 'conflict'; end if;
  if existing.issued_at is not null then return 'duplicate'; end if;

  now_at := clock_timestamp();
  select name, contact_email, brand_color, logo_path, locale, time_zone into strict workspace
    from public.workspaces where id = p_workspace_id;
  if coalesce(char_length(trim(existing.draft ->> 'title')), 0) not between 1 and 120
    or coalesce(char_length(trim(existing.draft ->> 'customerName')), 0) not between 1 and 120
    or coalesce(char_length(existing.draft ->> 'customerEmail'), 0) > 254
    or coalesce(existing.draft ->> 'terms', '') <> left(coalesce(existing.draft ->> 'terms', ''), 2000)
    or not coalesce((existing.draft ->> 'validUntil') ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$', false)
    or jsonb_typeof(existing.draft -> 'items') is distinct from 'array' then return 'invalid'; end if;
  valid_until := (existing.draft ->> 'validUntil')::date;
  if valid_until < (now_at at time zone workspace.time_zone)::date then return 'invalid'; end if;

  currency := existing.draft ->> 'currency';
  price := public.manual_quotation_price(existing.draft);
  if currency is null or currency not in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD') or price is null then return 'invalid'; end if;
  select * into strict usage from public.workspace_quotation_usage(p_workspace_id, now_at);
  if usage.used >= usage.allowance then return 'limit'; end if;

  insert into public.workspace_quotation_versions
    (workspace_id, id, issued_by, issued_at, valid_until, terms, total_cents, currency, snapshot)
  values (p_workspace_id, p_quotation_id, p_actor_id, now_at, valid_until,
    coalesce(existing.draft ->> 'terms', ''), (price ->> 'totalCents')::bigint, currency,
    jsonb_build_object('title', existing.draft ->> 'title', 'customerName', existing.draft ->> 'customerName',
      'customerEmail', coalesce(existing.draft ->> 'customerEmail', ''), 'businessName', workspace.name,
      'businessEmail', workspace.contact_email, 'brandColor', workspace.brand_color, 'logoPath', workspace.logo_path,
      'locale', workspace.locale, 'timeZone', workspace.time_zone,
      'sourceVersion', null, 'pricingEngineVersion', 1, 'lines', price -> 'lines'));
  update public.workspace_manual_quotation_drafts
    set issued_at = now_at, updated_at = now_at where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  return 'issued';
exception
  when invalid_datetime_format or datetime_field_overflow or invalid_text_representation or numeric_value_out_of_range
    then return 'invalid';
end;
$$;

create or replace function public.revise_workspace_quotation(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_revision integer, p_request_id uuid, p_changes jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  previous public.workspace_quotation_versions%rowtype;
  now_at timestamptz;
  valid_until date;
  terms text;
  price jsonb;
  next_snapshot jsonb;
  next_total bigint;
  request_hash bytea;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_revision is null or p_revision < 1 or p_revision >= 2147483646 or p_request_id is null
    or jsonb_typeof(p_changes) is distinct from 'object' then return jsonb_build_object('status', 'invalid'); end if;
  request_hash := sha256(convert_to(p_revision::text || ':' || p_changes::text, 'UTF8'));
  select * into previous from public.workspace_quotation_versions
    where (workspace_id, id, revision_request_id) = (p_workspace_id, p_quotation_id, p_request_id);
  if found then
    if previous.revision_request_hash = request_hash then
      return jsonb_build_object('status', 'duplicate', 'revision', previous.revision);
    end if;
    return jsonb_build_object('status', 'conflict');
  end if;

  select * into previous from public.workspace_quotation_versions
    where (workspace_id, id) = (p_workspace_id, p_quotation_id) order by revision desc limit 1;
  if not found then return jsonb_build_object('status', 'not-found'); end if;
  if previous.revision <> p_revision then return jsonb_build_object('status', 'conflict'); end if;

  now_at := clock_timestamp();
  if (select count(*) from (
      select 1 from public.workspace_quotation_versions
      where (workspace_id, id) = (p_workspace_id, p_quotation_id)
        and revision > 1 and issued_at > now_at - interval '24 hours' order by revision desc limit 20
    ) as recent) >= 20 then return jsonb_build_object('status', 'limit'); end if;

  terms := p_changes ->> 'terms';
  if terms is null or char_length(terms) > 2000
    or not coalesce((p_changes ->> 'validUntil') ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$', false) then
    return jsonb_build_object('status', 'invalid');
  end if;
  valid_until := (p_changes ->> 'validUntil')::date;
  if valid_until < (now_at at time zone (previous.snapshot ->> 'timeZone'))::date then
    return jsonb_build_object('status', 'invalid');
  end if;

  next_snapshot := previous.snapshot;
  next_total := previous.total_cents;
  if p_changes -> 'pricing' <> 'null'::jsonb then
    price := public.manual_quotation_price(p_changes -> 'pricing');
    if price is null then return jsonb_build_object('status', 'invalid'); end if;
    next_total := (price ->> 'totalCents')::bigint;
    next_snapshot := (next_snapshot - 'estimateDetails') || jsonb_build_object('lines', price -> 'lines', 'pricingEngineVersion', 1);
  end if;

  if (next_snapshot, valid_until, terms) is not distinct from (previous.snapshot, previous.valid_until, previous.terms) then
    return jsonb_build_object('status', 'unchanged');
  end if;
  insert into public.workspace_quotation_versions
    (workspace_id, id, revision, enquiry_id, issued_by, issued_at, valid_until, terms,
     total_cents, currency, snapshot, revision_request_id, revision_request_hash)
  values (p_workspace_id, p_quotation_id, p_revision + 1, previous.enquiry_id, p_actor_id, now_at, valid_until, terms,
    next_total, previous.currency, next_snapshot, p_request_id, request_hash);

  return jsonb_build_object('status', 'issued', 'revision', p_revision + 1);
exception
  when invalid_datetime_format or datetime_field_overflow then return jsonb_build_object('status', 'invalid');
end;
$$;

drop function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid);

create or replace function public.search_workspace_enquiries(
  p_workspace_id uuid, p_search text, p_status text, p_before_at timestamptz, p_before_id uuid
) returns table (
  id uuid, quote_version integer, quote_title text, customer_name text, customer_email text,
  created_at timestamptz, answers jsonb, line_items jsonb, total_cents bigint, currency text,
  follow_up_status text, follow_up_notes text, follow_up_version integer, estimate_details jsonb
)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.quote_version, e.quote_title, e.customer_name, e.customer_email, e.created_at,
    e.answers, e.line_items, e.total_cents, e.currency, e.follow_up_status, e.follow_up_notes, e.follow_up_version, e.estimate_details
  from public.workspace_quote_enquiries e
  where e.workspace_id = p_workspace_id and char_length(p_search) <= 160
    and (p_status is null or e.follow_up_status = p_status)
    and (p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id))
    and (p_search = '' or strpos(lower(concat_ws(' ', e.customer_name, e.customer_email, e.quote_title)), lower(p_search)) > 0)
  order by e.created_at desc, e.id desc limit 25;
$$;

revoke all on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid) to authenticated;
