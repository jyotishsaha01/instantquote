alter table public.workspace_quotation_versions
  add column revision_request_id uuid,
  add column revision_request_hash bytea,
  add constraint quotation_revision_request_pair check (
    (revision_request_id is null and revision_request_hash is null)
    or (revision > 1 and revision_request_id is not null and octet_length(revision_request_hash) = 32
      and revision_request_hash is not null)
  );
create unique index quotation_revision_request_key on public.workspace_quotation_versions
  (workspace_id, id, revision_request_id) where revision_request_id is not null;

create function public.manual_quotation_price(p_price jsonb) returns jsonb
language plpgsql immutable security invoker set search_path = '' as $$
declare
  price_lines jsonb;
  subtotal bigint;
  discount bigint;
  tax bigint;
begin
  if jsonb_typeof(p_price -> 'items') is distinct from 'array' then return null; end if;
  discount := (p_price ->> 'discountCents')::bigint;
  tax := (p_price ->> 'taxCents')::bigint;
  if discount is null or discount not between 0 and 100000000
    or tax is null or tax not between 0 and 100000000
    or jsonb_array_length(p_price -> 'items') not between 1 and 30 then return null; end if;

  if exists (
    select 1 from jsonb_array_elements(p_price -> 'items') as item(value)
    where coalesce(char_length(trim(item.value ->> 'label')), 0) not between 1 and 120
      or not coalesce((item.value ->> 'quantity') ~ '^[1-9][0-9]{0,3}$', false)
      or not coalesce((item.value ->> 'unitCents') ~ '^[0-9]{1,9}$', false)
      or (item.value ->> 'unitCents')::numeric > 100000000
  ) then return null; end if;

  select sum(quantity::bigint * unit_cents),
    jsonb_agg(jsonb_build_object('label', label || case when quantity > 1 then ' × ' || quantity else '' end,
      'cents', quantity::bigint * unit_cents, 'itemLabel', label, 'quantity', quantity, 'unitCents', unit_cents) order by position)
    into subtotal, price_lines
    from (
      select item.position, item.value ->> 'label' as label,
        (item.value ->> 'quantity')::integer as quantity,
        (item.value ->> 'unitCents')::integer as unit_cents
      from jsonb_array_elements(p_price -> 'items') with ordinality as item(value, position)
    ) as lines;

  if discount > subtotal then return null; end if;
  if discount > 0 then price_lines := price_lines || jsonb_build_array(jsonb_build_object('label', 'Discount', 'cents', -discount, 'kind', 'discount')); end if;
  if tax > 0 then price_lines := price_lines || jsonb_build_array(jsonb_build_object('label', 'Tax', 'cents', tax, 'kind', 'tax')); end if;

  return jsonb_build_object('totalCents', subtotal - discount + tax, 'lines', price_lines);
exception
  when invalid_text_representation or numeric_value_out_of_range then return null;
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
  if currency is null or currency not in ('USD', 'GBP', 'EUR', 'AUD') or price is null then return 'invalid'; end if;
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

create function public.revise_workspace_quotation(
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
    next_snapshot := next_snapshot || jsonb_build_object('lines', price -> 'lines', 'pricingEngineVersion', 1);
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

revoke all on function public.manual_quotation_price(jsonb),
  public.revise_workspace_quotation(uuid, uuid, uuid, integer, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.manual_quotation_price(jsonb),
  public.revise_workspace_quotation(uuid, uuid, uuid, integer, uuid, jsonb) to service_role;
