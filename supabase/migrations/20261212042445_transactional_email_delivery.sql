create table public.workspace_email_preferences (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  verified_by uuid not null,
  reply_email text not null check (length(reply_email) between 3 and 160),
  enquiries boolean not null default true,
  acceptances boolean not null default true,
  bookings boolean not null default true,
  version integer not null default 1
);

create table public.workspace_transactional_email_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('enquiry-customer','enquiry-business','quotation-issued','acceptance-customer',
    'acceptance-business','booking-customer','booking-business','booking-confirmed','booking-unavailable','booking-cancelled')),
  record_id uuid not null,
  revision integer not null,
  share_digest text,
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'queued' check (state in ('queued','retrying','dispatching','captured','sent','delivered','bounced','complained','failed','skipped','unconfirmed')),
  due_at timestamptz not null default clock_timestamp(),
  attempts smallint not null default 0,
  claim_token uuid,
  recipient_hash text,
  provider text check (provider in ('mailpit','ses')),
  provider_id text,
  updated_at timestamptz not null default clock_timestamp(),
  unique (workspace_id,kind,record_id,revision)
);
create index transactional_email_due on public.workspace_transactional_email_outbox (due_at,id)
  where state in ('queued','retrying','dispatching');

create table public.transactional_email_suppressions (
  recipient_hash text primary key,
  reason text not null check (reason in ('bounced','complained')),
  created_at timestamptz not null default clock_timestamp()
);

alter table public.workspace_email_preferences enable row level security;
alter table public.workspace_transactional_email_outbox enable row level security;
alter table public.transactional_email_suppressions enable row level security;
revoke all on public.workspace_email_preferences,public.workspace_transactional_email_outbox,public.transactional_email_suppressions
  from public,anon,authenticated,service_role;
grant select,insert,update on public.workspace_email_preferences,public.workspace_transactional_email_outbox,public.transactional_email_suppressions to service_role;

-- The emailed alias uses its own digest and follows the same link's revocation, rotation and validity.
alter table public.workspace_quotation_share_links add column email_alias_digest text unique
  check (email_alias_digest ~ '^[a-f0-9]{64}$');
grant update (email_alias_digest) on public.workspace_quotation_share_links to service_role;
create function public.reset_quotation_email_alias() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.token_digest <> old.token_digest then new.email_alias_digest := null; end if;
  return new;
end;
$$;
create trigger reset_quotation_email_alias before update of token_digest on public.workspace_quotation_share_links
  for each row execute function public.reset_quotation_email_alias();

create function public.workspace_email_allowed(p_workspace uuid) returns boolean stable
language sql security invoker set search_path = '' as $$
  select coalesce(policy->>'premium' = 'true' and policy->>'plan' in ('starter','growth','agency'),false)
  from (select public.workspace_pricing_policy(p_workspace)->'policy' as policy) access;
$$;

create function public.email_preference_allows(p_workspace uuid,p_kind text) returns boolean stable
language sql security invoker set search_path = '' as $$
  select coalesce((select case p_kind when 'enquiry-business' then enquiries when 'acceptance-business' then acceptances
    when 'booking-business' then bookings else true end from public.workspace_email_preferences where workspace_id = p_workspace),true);
$$;

create function public.save_email_preferences(p_workspace uuid,p_actor uuid,p_email text,p_enquiries boolean,
  p_acceptances boolean,p_bookings boolean,p_version integer) returns integer
language plpgsql security invoker set search_path = '' as $$
declare saved integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace,p_actor) or not public.workspace_email_allowed(p_workspace) then return null; end if;
  if p_version = 0 then
    insert into public.workspace_email_preferences (workspace_id,verified_by,reply_email,enquiries,acceptances,bookings)
      values (p_workspace,p_actor,p_email,p_enquiries,p_acceptances,p_bookings)
      on conflict do nothing returning version into saved;
  else
    update public.workspace_email_preferences set verified_by=p_actor,reply_email=p_email,enquiries=p_enquiries,
      acceptances=p_acceptances,bookings=p_bookings,version=version+1
      where workspace_id=p_workspace and version=p_version returning version into saved;
  end if;
  return saved;
end;
$$;

-- Only events created after this migration can enter the new delivery queue.
-- The old enquiry outbox and its saved states remain available as historical evidence.
create function public.enqueue_transactional_email_event() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  workspace uuid := new.workspace_id;
  subject_id uuid;
  rev integer;
  customer text;
  business text;
  address text;
begin
  if not public.workspace_email_allowed(workspace) then return new; end if;
  if tg_table_name = 'workspace_quote_enquiry_outbox' then
    subject_id := new.enquiry_id;
    rev := 0;
    customer := 'enquiry-customer';
    business := 'enquiry-business';
    select customer_email into address from public.workspace_quote_enquiries where (workspace_id,id) = (workspace,subject_id);
  elsif tg_table_name = 'workspace_quotation_acceptances' then
    subject_id := new.quotation_id;
    rev := new.revision;
    customer := 'acceptance-customer';
    business := 'acceptance-business';
    select snapshot->>'customerEmail' into address from public.workspace_quotation_versions
      where (workspace_id,id,revision) = (workspace,subject_id,rev);
  else
    subject_id := new.booking_id;
    rev := new.version;
    customer := case new.status when 'pending' then 'booking-customer' else 'booking-' || new.status end;
    if new.status = 'pending' then business := 'booking-business'; end if;
    select q.snapshot->>'customerEmail' into address from public.workspace_booking_requests b
      join public.workspace_quotation_versions q on (q.workspace_id,q.id,q.revision) = (b.workspace_id,b.quotation_id,b.revision)
      where (b.workspace_id,b.id) = (workspace,subject_id);
  end if;
  if nullif(address,'') is not null then
    insert into public.workspace_transactional_email_outbox(workspace_id,kind,record_id,revision)
      values(workspace,customer,subject_id,rev) on conflict do nothing;
  end if;
  if business is not null and public.email_preference_allows(workspace,business) then
    insert into public.workspace_transactional_email_outbox(workspace_id,kind,record_id,revision)
      values(workspace,business,subject_id,rev) on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger email_enquiry_intent after insert on public.workspace_quote_enquiry_outbox
  for each row execute function public.enqueue_transactional_email_event();
create trigger email_acceptance_intent after insert on public.workspace_quotation_acceptances
  for each row execute function public.enqueue_transactional_email_event();
create trigger email_booking_intent after insert on public.workspace_booking_events
  for each row execute function public.enqueue_transactional_email_event();

create function public.enqueue_issued_quotation_email(p_workspace uuid,p_actor uuid,p_id uuid,p_revision integer)
returns text language plpgsql security invoker set search_path = '' as $$
declare digest text;
begin
  if not public.lock_workspace_quote_editor(p_workspace,p_actor) or not public.workspace_email_allowed(p_workspace) then return 'forbidden'; end if;
  select link.token_digest into digest from public.workspace_quotation_share_links link join public.workspace_quotation_versions q
    on (q.workspace_id,q.id,q.revision) = (link.workspace_id,link.quotation_id,link.revision)
    where (link.workspace_id,link.quotation_id,link.revision) = (p_workspace,p_id,p_revision)
      and link.revoked_at is null and link.expires_at > clock_timestamp() and nullif(q.snapshot->>'customerEmail','') is not null
      and not exists (select 1 from public.workspace_quotation_versions n where (n.workspace_id,n.id)=(p_workspace,p_id) and n.revision>p_revision);
  if not found then return 'unavailable'; end if;
  insert into public.workspace_transactional_email_outbox(workspace_id,kind,record_id,revision,share_digest)
    values(p_workspace,'quotation-issued',p_id,p_revision,digest) on conflict do nothing;
  return case when found then 'queued' else 'existing' end;
end;
$$;

create function public.claim_transactional_emails(p_workspace uuid default null)
returns setof public.workspace_transactional_email_outbox
language sql security invoker set search_path = '' as $$
  with selected as (
    select id from public.workspace_transactional_email_outbox where state in ('queued','retrying','dispatching')
      and due_at <= clock_timestamp() and (p_workspace is null or workspace_id = p_workspace)
      order by due_at,id limit 8 for update skip locked
  )
  update public.workspace_transactional_email_outbox o set claim_token=gen_random_uuid(),attempts=least(o.attempts+1,6),
    due_at=clock_timestamp()+interval '90 seconds' from selected s where o.id=s.id returning o.*;
$$;

create function public.begin_transactional_email(p_id uuid,p_claim uuid,p_recipient text,p_provider text,p_link_digest text,p_preference_version integer)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  job public.workspace_transactional_email_outbox%rowtype;
  quote_id uuid;
  ver integer;
begin
  select * into job from public.workspace_transactional_email_outbox where id=p_id and claim_token=p_claim;
  if not found then return 'lost'; end if;
  perform 1 from public.workspaces where id=job.workspace_id for no key update;
  select * into job from public.workspace_transactional_email_outbox
    where id=p_id and claim_token=p_claim and due_at > clock_timestamp() for update;
  if not found then return 'lost'; end if;
  if not public.workspace_email_allowed(job.workspace_id) or not public.email_preference_allows(job.workspace_id,job.kind)
    or job.created_at <= clock_timestamp()-interval '24 hours'
    or exists (select 1 from public.transactional_email_suppressions where recipient_hash=p_recipient)
    then return 'skipped';
  end if;
  if p_preference_version is not null and not exists (
    select 1 from public.workspace_email_preferences pref
    join public.workspace_memberships m on (m.workspace_id,m.user_id)=(pref.workspace_id,pref.verified_by)
    where pref.workspace_id=job.workspace_id and pref.version=p_preference_version and m.role in ('owner','admin')
  ) then return 'skipped'; end if;
  if job.attempts > 5 then return 'failed'; end if;
  if job.kind like 'booking-%' then
    select quotation_id,revision into quote_id,ver from public.workspace_booking_requests
      where (workspace_id,id,version)=(job.workspace_id,job.record_id,job.revision);
    if not found then return 'skipped'; end if;
  elsif job.kind like 'acceptance-%' or job.kind='quotation-issued' then
    quote_id := job.record_id;
    ver := job.revision;
    if exists (select 1 from public.workspace_quotation_versions q where (q.workspace_id,q.id)=(job.workspace_id,quote_id) and q.revision>ver)
      then return 'skipped'; end if;
  end if;
  if job.kind='quotation-issued' and (p_link_digest is null or p_link_digest is distinct from job.share_digest)
    then return 'skipped'; end if;
  if p_link_digest is not null and not exists (
    select 1 from public.read_shared_quotation(p_link_digest) l where l.workspace_id=job.workspace_id
      and (quote_id is null or (l.version->>'id',l.version->>'revision')=(quote_id::text,ver::text))
      and (job.kind <> 'quotation-issued' or l.expires_at > clock_timestamp())
  ) then return 'skipped'; end if;
  update public.workspace_transactional_email_outbox set state='dispatching',provider=p_provider,recipient_hash=p_recipient,
    updated_at=clock_timestamp() where id=p_id;
  return 'ready';
end;
$$;

create function public.finish_transactional_email(p_id uuid,p_claim uuid,p_outcome text,p_receipt text)
returns boolean language sql security invoker set search_path = '' as $$
  with applied as (
    update public.workspace_transactional_email_outbox set
      state=case when p_outcome='retrying' and attempts>=5 then 'failed' else p_outcome end,
      due_at=clock_timestamp()+make_interval(secs=>15*(1<<least(attempts,5))),
      claim_token=null, provider_id=coalesce(p_receipt,provider_id), updated_at=clock_timestamp()
    where id=p_id and claim_token=p_claim and state in ('queued','retrying','dispatching')
      and p_outcome in ('retrying','captured','sent','failed','skipped','unconfirmed')
    returning 1
  ) select exists(select 1 from applied);
$$;

create function public.record_transactional_email_event(p_id uuid,p_receipt text,p_recipient text,p_status text,p_suppress boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare job public.workspace_transactional_email_outbox%rowtype;
begin
  if p_status is null or p_status not in ('sent','delivered','bounced','complained','failed') then return false; end if;
  select * into job from public.workspace_transactional_email_outbox where id=p_id and provider='ses'
    and recipient_hash=p_recipient and (provider_id is null or provider_id=p_receipt)
    and state in ('dispatching','unconfirmed','sent','delivered','bounced','complained','failed') for update;
  if not found then return false; end if;
  if p_suppress and p_status in ('bounced','complained') then
    insert into public.transactional_email_suppressions(recipient_hash,reason) values(p_recipient,p_status)
      on conflict (recipient_hash) do update set reason=excluded.reason
        where public.transactional_email_suppressions.reason <> 'complained';
  end if;
  if job.state=p_status or job.state='complained' or (job.state='bounced' and p_status <> 'complained')
    or (job.state='delivered' and p_status in ('sent','failed')) then return true; end if;
  update public.workspace_transactional_email_outbox set state=p_status,provider_id=p_receipt,claim_token=null,updated_at=clock_timestamp()
    where id=p_id;
  return true;
end;
$$;

revoke all on function public.reset_quotation_email_alias(),public.workspace_email_allowed(uuid),public.email_preference_allows(uuid,text),
  public.save_email_preferences(uuid,uuid,text,boolean,boolean,boolean,integer),public.enqueue_transactional_email_event(),
  public.enqueue_issued_quotation_email(uuid,uuid,uuid,integer), public.claim_transactional_emails(uuid),
  public.begin_transactional_email(uuid,uuid,text,text,text,integer),public.finish_transactional_email(uuid,uuid,text,text),
  public.record_transactional_email_event(uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.reset_quotation_email_alias(),public.workspace_email_allowed(uuid),public.email_preference_allows(uuid,text),
  public.save_email_preferences(uuid,uuid,text,boolean,boolean,boolean,integer),public.enqueue_transactional_email_event(),
  public.enqueue_issued_quotation_email(uuid,uuid,uuid,integer),public.claim_transactional_emails(uuid),
  public.begin_transactional_email(uuid,uuid,text,text,text,integer),public.finish_transactional_email(uuid,uuid,text,text),
  public.record_transactional_email_event(uuid,text,text,text,boolean) to service_role;
