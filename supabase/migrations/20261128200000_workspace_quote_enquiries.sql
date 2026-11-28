create table public.workspace_quote_enquiries (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  form_id uuid not null,
  quote_version integer not null,
  submission_key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 100),
  customer_email text not null check (char_length(customer_email) <= 160
    and customer_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  quote_title text not null check (char_length(btrim(quote_title)) between 1 and 80),
  answers jsonb not null check (jsonb_typeof(answers) = 'array' and octet_length(answers::text) <= 16384),
  line_items jsonb not null check (jsonb_typeof(line_items) = 'array' and octet_length(line_items::text) <= 16384),
  total_cents bigint not null check (total_cents between 0 and 9007199254740991),
  currency text not null check (currency in ('USD','GBP','EUR','AUD')),
  pricing_engine_version integer not null check (pricing_engine_version > 0),
  consent_version text not null default 'enquiry-contact-v1',
  created_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, id),
  unique (workspace_id, form_id, submission_key),
  foreign key (workspace_id, form_id, quote_version)
    references public.workspace_quote_versions(workspace_id, form_id, version) on delete cascade
);
create index quote_enquiries_inbox on public.workspace_quote_enquiries (workspace_id, created_at desc, id desc);
create index quote_enquiries_contact_rate on public.workspace_quote_enquiries (workspace_id, form_id, customer_email, created_at desc);
create index quote_enquiries_version on public.workspace_quote_enquiries (workspace_id, form_id, quote_version);

create table public.workspace_quote_enquiry_outbox (
  workspace_id uuid not null,
  enquiry_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, enquiry_id),
  foreign key (workspace_id, enquiry_id) references public.workspace_quote_enquiries(workspace_id, id) on delete cascade
);

alter table public.workspace_quote_enquiries enable row level security;
alter table public.workspace_quote_enquiry_outbox enable row level security;
revoke all on public.workspace_quote_enquiries, public.workspace_quote_enquiry_outbox
  from public, anon, authenticated, service_role;
grant select (workspace_id,id,form_id,quote_version,customer_name,customer_email,quote_title,
  answers,line_items,total_cents,currency,pricing_engine_version,consent_version,created_at)
  on public.workspace_quote_enquiries to authenticated;
grant select, insert on public.workspace_quote_enquiries, public.workspace_quote_enquiry_outbox to service_role;

create policy quote_enquiries_read_manager on public.workspace_quote_enquiries for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quote_enquiries.workspace_id
      and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

-- The application supplies normalized inputs and a server-calculated estimate.
-- Locking the form gives publication changes and concurrent requests a single order.
create function public.submit_quote_enquiry(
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
      'totalCents', enquiry.total_cents, 'currency', enquiry.currency);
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
      quote_title,answers,line_items,total_cents,currency,pricing_engine_version)
  select v.workspace_id, v.form_id, v.version, p_submission_key, p_request_hash, p_customer_name, p_customer_email,
    v.configuration ->> 'title', p_snapshot -> 'answers', p_snapshot -> 'lineItems',
    (p_snapshot ->> 'totalCents')::bigint, v.currency, (p_snapshot ->> 'pricingEngineVersion')::integer
  from public.workspace_quote_versions v
  where (v.workspace_id,v.form_id,v.version) = (selected.workspace_id,selected.id,p_version)
  returning * into enquiry;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;

  insert into public.workspace_quote_enquiry_outbox (workspace_id,enquiry_id) values (enquiry.workspace_id,enquiry.id);
  return jsonb_build_object('status', 'saved', 'reference', enquiry.id,
    'totalCents', enquiry.total_cents, 'currency', enquiry.currency);
end;
$$;

revoke all on function public.submit_quote_enquiry(text, integer, uuid, text, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_quote_enquiry(text, integer, uuid, text, text, text, jsonb) to service_role;
