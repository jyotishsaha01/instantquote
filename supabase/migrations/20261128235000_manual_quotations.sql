alter table public.workspace_quotation_versions alter column enquiry_id drop not null;

create table public.workspace_manual_quotation_drafts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default statement_timestamp(),
  issued_at timestamptz,
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 32768),
  primary key (workspace_id, id)
);

create index manual_quotation_drafts_recent on public.workspace_manual_quotation_drafts
  (workspace_id, updated_at desc, id);
create index quotation_versions_retained_logo on public.workspace_quotation_versions
  (workspace_id, (snapshot ->> 'logoPath')) where (snapshot ->> 'logoPath') is not null;

alter table public.workspace_manual_quotation_drafts enable row level security;
revoke all on public.workspace_manual_quotation_drafts from public, anon, authenticated, service_role;
grant select on public.workspace_manual_quotation_drafts to authenticated, service_role;
grant insert, update on public.workspace_manual_quotation_drafts to service_role;
create policy manual_quotation_drafts_read_manager on public.workspace_manual_quotation_drafts for select to authenticated using (
  exists (select 1 from public.workspace_memberships member
    where member.workspace_id = workspace_manual_quotation_drafts.workspace_id
      and member.user_id = (select auth.uid()) and member.role in ('owner', 'admin'))
);

create function public.save_manual_quotation_draft(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer, p_draft jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  select * into existing from public.workspace_manual_quotation_drafts
    where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  if found then
    if existing.issued_at is not null then return jsonb_build_object('status', 'issued'); end if;
    if existing.draft = p_draft then return jsonb_build_object('status', 'unchanged', 'version', existing.version); end if;
    if existing.version is distinct from p_version then return jsonb_build_object('status', 'conflict'); end if;
    update public.workspace_manual_quotation_drafts
      set draft = p_draft, updated_at = clock_timestamp(), version = existing.version + 1
      where (workspace_id, id) = (p_workspace_id, p_quotation_id);
    return jsonb_build_object('status', 'saved', 'version', existing.version + 1);
  end if;
  if p_version is distinct from 0 then return jsonb_build_object('status', 'not-found'); end if;
  insert into public.workspace_manual_quotation_drafts (workspace_id, id, draft)
    values (p_workspace_id, p_quotation_id, p_draft);
  return jsonb_build_object('status', 'created', 'version', 1);
end;
$$;

create function public.issue_manual_quotation(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
  workspace record;
  usage record;
  now_at timestamptz;
  valid_until date;
  price_lines jsonb;
  subtotal bigint;
  discount bigint;
  tax bigint;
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
  discount := (existing.draft ->> 'discountCents')::bigint;
  tax := (existing.draft ->> 'taxCents')::bigint;
  if currency is null or currency not in ('USD', 'GBP', 'EUR', 'AUD')
    or discount is null or discount not between 0 and 100000000
    or tax is null or tax not between 0 and 100000000
    or jsonb_array_length(existing.draft -> 'items') not between 1 and 30 then return 'invalid'; end if;

  if exists (
    select 1 from jsonb_array_elements(existing.draft -> 'items') as item(value)
    where coalesce(char_length(trim(item.value ->> 'label')), 0) not between 1 and 120
      or not coalesce((item.value ->> 'quantity') ~ '^[1-9][0-9]{0,3}$', false)
      or not coalesce((item.value ->> 'unitCents') ~ '^[0-9]{1,9}$', false)
      or (item.value ->> 'unitCents')::numeric > 100000000
  ) then return 'invalid'; end if;

  select sum(quantity::bigint * unit_cents),
    jsonb_agg(jsonb_build_object('label', label || case when quantity > 1 then ' × ' || quantity else '' end,
      'cents', quantity::bigint * unit_cents, 'quantity', quantity, 'unitCents', unit_cents) order by position)
    into subtotal, price_lines
    from (
      select item.position, item.value ->> 'label' as label,
        (item.value ->> 'quantity')::integer as quantity,
        (item.value ->> 'unitCents')::integer as unit_cents
      from jsonb_array_elements(existing.draft -> 'items') with ordinality as item(value, position)
    ) as lines;

  if discount > subtotal then return 'invalid'; end if;
  if discount > 0 then price_lines := price_lines || jsonb_build_array(jsonb_build_object('label', 'Discount', 'cents', -discount)); end if;
  if tax > 0 then price_lines := price_lines || jsonb_build_array(jsonb_build_object('label', 'Tax', 'cents', tax)); end if;

  select * into strict usage from public.workspace_quotation_usage(p_workspace_id, now_at);
  if usage.used >= usage.allowance then return 'limit'; end if;

  insert into public.workspace_quotation_versions
    (workspace_id, id, issued_by, issued_at, valid_until, terms, total_cents, currency, snapshot)
  values (p_workspace_id, p_quotation_id, p_actor_id, now_at, valid_until,
    coalesce(existing.draft ->> 'terms', ''), subtotal - discount + tax, currency,
    jsonb_build_object('title', existing.draft ->> 'title', 'customerName', existing.draft ->> 'customerName',
      'customerEmail', coalesce(existing.draft ->> 'customerEmail', ''), 'businessName', workspace.name,
      'businessEmail', workspace.contact_email, 'brandColor', workspace.brand_color, 'logoPath', workspace.logo_path,
      'locale', workspace.locale, 'timeZone', workspace.time_zone,
      'sourceVersion', null, 'pricingEngineVersion', 1, 'lines', price_lines));
  update public.workspace_manual_quotation_drafts
    set issued_at = now_at, updated_at = now_at where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  return 'issued';
exception
  when invalid_datetime_format or datetime_field_overflow or invalid_text_representation or numeric_value_out_of_range
    then return 'invalid';
end;
$$;

revoke all on function public.save_manual_quotation_draft(uuid, uuid, uuid, integer, jsonb),
  public.issue_manual_quotation(uuid, uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.save_manual_quotation_draft(uuid, uuid, uuid, integer, jsonb),
  public.issue_manual_quotation(uuid, uuid, uuid, integer) to service_role;
