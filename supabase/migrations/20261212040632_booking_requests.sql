alter table public.workspace_quotation_share_links add column booking_settings jsonb
  check (booking_settings is null or jsonb_typeof(booking_settings) = 'object');
grant update (booking_settings) on public.workspace_quotation_share_links to service_role;

create table public.workspace_booking_requests (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  quotation_id uuid not null,
  revision integer not null,
  kind text not null check (kind in ('wedding','cleaning','site','appointment','consultation','project','service')),
  preferred_date date not null,
  time_preference text check (time_preference in ('morning','afternoon','evening','flexible')),
  location text check (char_length(location) between 1 and 160),
  notes text check (char_length(notes) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','confirmed','unavailable','cancelled')),
  version integer not null default 1 check (version between 1 and 3),
  created_at timestamptz not null,
  business_notification_pending boolean not null default false,
  primary key (workspace_id,id),
  unique (workspace_id,quotation_id,revision),
  foreign key (workspace_id,quotation_id,revision)
    references public.workspace_quotation_acceptances(workspace_id,quotation_id,revision) on delete cascade
);
create index workspace_bookings_dashboard on public.workspace_booking_requests (workspace_id, created_at desc, id desc);

create table public.workspace_booking_events (
  workspace_id uuid not null,
  booking_id uuid not null,
  version integer not null,
  status text not null check (status in ('pending','confirmed','unavailable','cancelled')),
  occurred_at timestamptz not null,
  actor_id uuid,
  customer_notification_pending boolean not null default false,
  primary key (workspace_id,booking_id,version),
  foreign key (workspace_id,booking_id) references public.workspace_booking_requests(workspace_id,id) on delete cascade
);

alter table public.workspace_booking_requests enable row level security;
alter table public.workspace_booking_events enable row level security;
revoke all on public.workspace_booking_requests,public.workspace_booking_events from public,anon,authenticated,service_role;
grant select,insert on public.workspace_booking_requests,public.workspace_booking_events to service_role;
grant update (status,version) on public.workspace_booking_requests to service_role;

create function public.configure_quotation_booking(p_workspace uuid,p_actor uuid,p_quote uuid,p_revision integer,p_generation uuid,p_settings jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare updated uuid;
begin
  if not public.lock_workspace_quote_editor(p_workspace,p_actor) then return null; end if;
  if jsonb_typeof(p_settings) is distinct from 'object'
    or jsonb_typeof(p_settings->'enabled') is distinct from 'boolean'
    or jsonb_typeof(p_settings->'time') is distinct from 'boolean'
    or jsonb_typeof(p_settings->'location') is distinct from 'boolean'
    or jsonb_typeof(p_settings->'notes') is distinct from 'boolean'
    or coalesce(p_settings->>'kind','') not in ('wedding','cleaning','site','appointment','consultation','project','service')
  then return null; end if;
  update public.workspace_quotation_share_links link set booking_settings = p_settings, generation = gen_random_uuid()
  where (link.workspace_id,link.quotation_id,link.revision,link.generation) = (p_workspace,p_quote,p_revision,p_generation)
    and link.revoked_at is null and link.expires_at > clock_timestamp()
    and not exists (select 1 from public.workspace_quotation_versions q
      where (q.workspace_id,q.id) = (p_workspace,p_quote) and q.revision > p_revision)
  returning link.generation into updated;
  return updated;
end;
$$;

create function public.request_shared_booking(p_digest text,p_date date,p_time text,p_location text,p_notes text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  issued record;
  booking public.workspace_booking_requests%rowtype;
  quote_id uuid;
  quote_revision integer;
  settings jsonb;
  now_at timestamptz;
  policy jsonb;
begin
  select workspace_id into owner_id from public.workspace_quotation_share_links where token_digest = p_digest;
  if not found then return '{"result":"not-found"}'; end if;
  -- Coordinate with quotation acceptance, revision, settings, link rotation and revocation.
  perform 1 from public.workspaces where id = owner_id for no key update;
  select * into issued from public.read_shared_quotation(p_digest);
  if not found or issued.version->>'accepted_at' is null then return '{"result":"not-found"}'; end if;

  quote_id := (issued.version->>'id')::uuid;
  quote_revision := (issued.version->>'revision')::integer;
  now_at := clock_timestamp();
  if (issued.version->>'view_until')::timestamptz <= now_at then return '{"result":"not-found"}'; end if;

  select * into booking from public.workspace_booking_requests
  where (workspace_id,quotation_id,revision) = (owner_id,quote_id,quote_revision);
  if found then
    if (booking.preferred_date,booking.time_preference,booking.location,booking.notes)
      is distinct from (p_date,p_time,p_location,p_notes) then
      return jsonb_build_object('result','existing','booking',to_jsonb(booking));
    end if;
    return jsonb_build_object('result','duplicate','booking',to_jsonb(booking));
  end if;

  select booking_settings into settings from public.workspace_quotation_share_links where token_digest = p_digest;
  if settings->>'enabled' is distinct from 'true' or (issued.version->>'superseded')::boolean or issued.expires_at <= now_at
    or (issued.version->>'valid_until')::date < (now_at at time zone (issued.version#>>'{snapshot,timeZone}'))::date
  then return '{"result":"closed"}'; end if;
  if p_date is null or not isfinite(p_date) or p_date > date '9999-12-31'
    or p_date < (now_at at time zone (issued.version#>>'{snapshot,timeZone}'))::date
  then return '{"result":"date"}'; end if;
  if (p_time is not null and (settings->>'time' is distinct from 'true' or p_time not in ('morning','afternoon','evening','flexible')))
    or (p_location is not null and (settings->>'location' is distinct from 'true' or char_length(p_location) not between 1 and 160))
    or (p_notes is not null and (settings->>'notes' is distinct from 'true' or char_length(p_notes) not between 1 and 500))
  then return '{"result":"fields"}'; end if;

  policy := public.workspace_pricing_policy(owner_id)->'policy';
  insert into public.workspace_booking_requests (workspace_id,quotation_id,revision,kind,preferred_date,time_preference,location,notes,created_at,business_notification_pending)
  values (owner_id,quote_id,quote_revision,settings->>'kind',p_date,p_time,p_location,p_notes,now_at,
    coalesce(policy->>'premium' = 'true' and policy->>'plan' in ('starter','growth','agency'),false))
  returning * into booking;
  insert into public.workspace_booking_events (workspace_id,booking_id,version,status,occurred_at)
  values (owner_id,booking.id,1,'pending',now_at);
  return jsonb_build_object('result','saved','booking',to_jsonb(booking));
end;
$$;

create function public.decide_workspace_booking(p_workspace uuid,p_actor uuid,p_booking uuid,p_version integer,p_status text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  booking public.workspace_booking_requests%rowtype;
  now_at timestamptz;
  zone text;
  policy jsonb;
begin
  if not public.lock_workspace_quote_editor(p_workspace,p_actor) then return 'forbidden'; end if;
  select * into booking from public.workspace_booking_requests where (workspace_id,id) = (p_workspace,p_booking);
  if not found then return 'not-found'; end if;
  if booking.version is distinct from p_version then return 'conflict'; end if;
  if p_status is null or not ((booking.status = 'pending' and p_status in ('confirmed','unavailable'))
    or (booking.status = 'confirmed' and p_status = 'cancelled')) then return 'conflict'; end if;

  now_at := clock_timestamp();
  if p_status = 'confirmed' then
    select snapshot->>'timeZone' into zone from public.workspace_quotation_versions
    where (workspace_id,id,revision) = (booking.workspace_id,booking.quotation_id,booking.revision);
    if booking.preferred_date < (now_at at time zone zone)::date then return 'date'; end if;
    policy := public.workspace_pricing_policy(p_workspace)->'policy';
  end if;
  update public.workspace_booking_requests set status = p_status,version = booking.version + 1
  where (workspace_id,id) = (p_workspace,p_booking);
  insert into public.workspace_booking_events (workspace_id,booking_id,version,status,occurred_at,actor_id,customer_notification_pending)
  values (p_workspace,p_booking,booking.version + 1,p_status,now_at,p_actor,
    coalesce(p_status = 'confirmed' and policy->>'premium' = 'true' and policy->>'plan' in ('starter','growth','agency'),false));
  return 'saved';
end;
$$;

create function public.read_workspace_bookings(p_workspace uuid,p_booking uuid,p_offset integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with page as (
    select b.* from public.workspace_booking_requests b
    where b.workspace_id = p_workspace and (p_booking is null or b.id = p_booking)
    order by b.created_at desc,b.id desc
    limit 20 offset greatest(0, p_offset)
  ), rows as (
    select b.created_at,b.id,jsonb_build_object(
      'id',b.id,'date',b.preferred_date,'time',b.time_preference,
      'kind',b.kind,'status',b.status,'version',b.version,'createdAt',b.created_at,'quotationId',b.quotation_id,
      'revision',b.revision,'customer',q.snapshot->>'customerName','title',q.snapshot->>'title',
      'locale',q.snapshot->>'locale','timeZone',q.snapshot->>'timeZone','totalCents',q.total_cents,'currency',q.currency
    ) || case when p_booking is null then '{}'::jsonb else jsonb_build_object(
      'location',b.location,'notes',b.notes,'email',q.snapshot->>'customerEmail','phone',e.customer_phone,'enquiryId',q.enquiry_id,
      'history',(select coalesce(jsonb_agg(jsonb_build_object('version',h.version,'status',h.status,'at',h.occurred_at)
        order by h.version),'[]') from public.workspace_booking_events h where (h.workspace_id,h.booking_id) = (b.workspace_id,b.id))
    ) end as info
    from page b join public.workspace_quotation_versions q on (q.workspace_id,q.id,q.revision) = (b.workspace_id,b.quotation_id,b.revision)
    left join public.workspace_quote_enquiries e on p_booking is not null and (e.workspace_id,e.id) = (q.workspace_id,q.enquiry_id)
  )
  select case when p_booking is not null then (select info from rows limit 1) else
    jsonb_build_object('requests',(select coalesce(jsonb_agg(info order by created_at desc,id desc),'[]') from rows),
      'total',count(*),'pending',count(*) filter (where status = 'pending'),'confirmed',count(*) filter (where status = 'confirmed'))
  end from public.workspace_booking_requests where workspace_id = p_workspace and p_booking is null;
$$;

revoke all on function public.configure_quotation_booking(uuid,uuid,uuid,integer,uuid,jsonb),public.request_shared_booking(text,date,text,text,text),
  public.decide_workspace_booking(uuid,uuid,uuid,integer,text),public.read_workspace_bookings(uuid,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.configure_quotation_booking(uuid,uuid,uuid,integer,uuid,jsonb),public.request_shared_booking(text,date,text,text,text),
  public.decide_workspace_booking(uuid,uuid,uuid,integer,text),public.read_workspace_bookings(uuid,uuid,integer) to service_role;
