create table public.workspace_quotation_versions (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  revision integer not null default 1 check (revision > 0),
  enquiry_id uuid not null,
  issued_by uuid not null,
  issued_at timestamptz not null,
  valid_until date not null,
  terms text not null check (char_length(terms) <= 2000),
  total_cents bigint not null check (total_cents between 0 and 9007199254740991),
  currency text not null check (currency in ('USD','GBP','EUR','AUD')),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  primary key (workspace_id, id, revision),
  foreign key (workspace_id, enquiry_id) references public.workspace_quote_enquiries(workspace_id, id)
);
create unique index quotation_first_issue_by_enquiry
  on public.workspace_quotation_versions (workspace_id, enquiry_id) where revision = 1;
create index quotation_source_enquiry on public.workspace_quotation_versions (workspace_id, enquiry_id);
create index quotation_monthly_usage
  on public.workspace_quotation_versions (workspace_id, issued_at) where revision = 1;

alter table public.workspace_quotation_versions enable row level security;
revoke all on public.workspace_quotation_versions from public, anon, authenticated, service_role;
grant select on public.workspace_quotation_versions to authenticated, service_role;
grant insert on public.workspace_quotation_versions to service_role;
grant select (locale) on public.workspaces to service_role;

create policy quotation_versions_read_manager on public.workspace_quotation_versions for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quotation_versions.workspace_id
      and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

create function public.workspace_quotation_usage(p_workspace_id uuid, p_now timestamptz default statement_timestamp())
returns table (used integer, allowance integer, resets_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with period as (select date_trunc('month', p_now at time zone 'UTC') as starts_at)
  select count(q.id)::integer, 5, (p.starts_at + interval '1 month') at time zone 'UTC'
  from period p
  left join public.workspace_quotation_versions q on q.workspace_id = p_workspace_id and q.revision = 1
    and q.issued_at >= (p.starts_at at time zone 'UTC')
    and q.issued_at < ((p.starts_at + interval '1 month') at time zone 'UTC')
  group by p.starts_at;
$$;

create function public.issue_enquiry_quotation(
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

  now_at := clock_timestamp();
  select locale, time_zone, contact_email into strict region from public.workspaces where id = p_workspace_id;
  if p_terms is null or char_length(p_terms) > 2000 or p_valid_until is null
    or p_valid_until < (now_at at time zone region.time_zone)::date then return 'invalid'; end if;

  select * into strict usage from public.workspace_quotation_usage(p_workspace_id, now_at);
  if usage.used >= usage.allowance then return 'limit'; end if;

  -- Only the independently calculated, persisted estimate can be issued.
  select sum(line.cents) into checked_total from jsonb_to_recordset(enquiry.line_items) as line(cents bigint);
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
      'lines', enquiry.line_items));
  return 'issued';
end;
$$;

revoke all on function public.workspace_quotation_usage(uuid, timestamptz),
  public.issue_enquiry_quotation(uuid, uuid, uuid, date, text) from public, anon, authenticated, service_role;
grant execute on function public.workspace_quotation_usage(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.issue_enquiry_quotation(uuid, uuid, uuid, date, text) to service_role;
