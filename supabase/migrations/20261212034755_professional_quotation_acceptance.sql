-- Retain a read-only window for newly issued links. Existing link deadlines remain intact.
alter table public.workspace_quotation_share_links add column view_until timestamptz;
grant update (view_until) on public.workspace_quotation_share_links to service_role;

alter table public.workspace_quotation_acceptances
  add column total_cents bigint check (total_cents between 0 and 9007199254740991),
  add column currency text,
  add column terms_acknowledged boolean not null default false,
  add column business_notification_pending boolean not null default false;

update public.workspace_quotation_acceptances a set total_cents = q.total_cents, currency = q.currency
from public.workspace_quotation_versions q
where (a.workspace_id,a.quotation_id,a.revision) = (q.workspace_id,q.id,q.revision);

alter table public.workspace_quotation_acceptances
  alter column total_cents set not null, alter column currency set not null;

create or replace function public.change_quotation_share(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_revision integer,
  p_expected_generation uuid, p_digest text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  q public.workspace_quotation_versions%rowtype;
  link public.workspace_quotation_share_links%rowtype;
  now_at timestamptz;
  expiry timestamptz;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into q from public.workspace_quotation_versions
    where workspace_id = p_workspace_id and id = p_quotation_id
      and (p_digest is not null or revision = p_revision)
    order by revision desc limit 1;
  if not found or q.revision <> p_revision then return jsonb_build_object('status', 'not-found'); end if;

  select * into link from public.workspace_quotation_share_links
    where (workspace_id, quotation_id, revision) = (q.workspace_id, q.id, q.revision);
  if link.generation is distinct from p_expected_generation then
    return jsonb_build_object('status', 'conflict');
  end if;

  now_at := clock_timestamp();
  if p_digest is null then
    update public.workspace_quotation_share_links set revoked_at = now_at, generation = gen_random_uuid()
      where (workspace_id, quotation_id, revision) = (q.workspace_id, q.id, q.revision) returning * into link;
  else
    expiry := least(now_at + interval '720 hours', (q.valid_until + 1)::timestamp at time zone (q.snapshot ->> 'timeZone'));
    if expiry <= now_at then return jsonb_build_object('status', 'expired'); end if;
    insert into public.workspace_quotation_share_links (workspace_id, quotation_id, revision, token_digest, expires_at, view_until)
      values (q.workspace_id, q.id, q.revision, p_digest, expiry, now_at + interval '720 hours')
    on conflict (workspace_id, quotation_id, revision) do update
      set generation = excluded.generation, token_digest = excluded.token_digest, expires_at = excluded.expires_at, view_until = excluded.view_until, revoked_at = null
    returning * into link;
  end if;

  return jsonb_build_object('status', 'saved', 'generation', link.generation,
    'expiresAt', case when link.revoked_at is null and coalesce(link.view_until,link.expires_at) > now_at
      then coalesce(link.view_until,link.expires_at) end);
end;
$$;

create or replace function public.read_shared_quotation(p_digest text)
returns table (workspace_id uuid, version jsonb, expires_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select q.workspace_id, to_jsonb(q) || jsonb_build_object(
    'acceptance_enabled', link.acceptance_enabled, 'contact_email', link.contact_email,
    'contact_phone', link.contact_phone, 'contact_whatsapp', link.contact_whatsapp, 'accepted_at', a.accepted_at,
    'view_until', coalesce(link.view_until,link.expires_at),
    'superseded', exists (select 1 from public.workspace_quotation_versions newer
      where (newer.workspace_id,newer.id) = (q.workspace_id,q.id) and newer.revision > q.revision),
    'expired', q.valid_until < (statement_timestamp() at time zone (q.snapshot ->> 'timeZone'))::date
  ), link.expires_at
  from public.workspace_quotation_share_links link
  join public.workspace_quotation_versions q
    on (q.workspace_id, q.id, q.revision) = (link.workspace_id, link.quotation_id, link.revision)
  left join public.workspace_quotation_acceptances a
    on (a.workspace_id, a.quotation_id, a.revision) = (q.workspace_id, q.id, q.revision)
  where link.token_digest = p_digest and link.revoked_at is null
    and (link.expires_at > statement_timestamp() or (
      link.view_until > statement_timestamp()
      and q.valid_until < (statement_timestamp() at time zone (q.snapshot ->> 'timeZone'))::date
    ));
$$;

drop function public.accept_shared_quotation(text);
create function public.accept_shared_quotation(
  p_digest text, p_revision integer, p_total_cents bigint, p_currency text, p_acknowledged boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  issued record;
  now_at timestamptz;
  accepted timestamptz;
  policy jsonb;
begin
  if p_acknowledged is distinct from true then return jsonb_build_object('status', 'unconfirmed'); end if;
  select workspace_id into owner_id from public.workspace_quotation_share_links where token_digest = p_digest;
  if not found then return jsonb_build_object('status', 'not-found'); end if;

  -- Same lock as issuance, rotation, revocation and sharing settings.
  perform 1 from public.workspaces where id = owner_id for no key update;
  select * into issued from public.read_shared_quotation(p_digest);
  if not found then return jsonb_build_object('status', 'not-found'); end if;
  now_at := clock_timestamp();

  if (issued.version ->> 'view_until')::timestamptz <= now_at then
    return jsonb_build_object('status', 'not-found');
  end if;
  if p_revision is distinct from (issued.version ->> 'revision')::integer
    or p_total_cents is distinct from (issued.version ->> 'total_cents')::bigint
    or p_currency is distinct from issued.version ->> 'currency' then
    return jsonb_build_object('status', 'mismatch');
  end if;
  accepted := (issued.version ->> 'accepted_at')::timestamptz;
  if accepted is not null then return jsonb_build_object('status', 'accepted', 'acceptedAt', accepted); end if;
  if (issued.version ->> 'superseded')::boolean then return jsonb_build_object('status','superseded'); end if;
  -- Use elapsed wall clock after the lock. A request started before midnight may finish after it.
  if (issued.version ->> 'valid_until')::date < (now_at at time zone (issued.version #>> '{snapshot,timeZone}'))::date then
    return jsonb_build_object('status', 'expired');
  end if;
  if issued.expires_at <= now_at then return jsonb_build_object('status','not-found'); end if;
  if not (issued.version ->> 'acceptance_enabled')::boolean then return jsonb_build_object('status', 'disabled'); end if;

  policy := public.workspace_pricing_policy(owner_id) -> 'policy';
  -- Phase 4.13 will consume this paid-only intent. No external action is part of acceptance.
  insert into public.workspace_quotation_acceptances
    (workspace_id, quotation_id, revision, accepted_at, total_cents, currency, terms_acknowledged, business_notification_pending)
  values (owner_id, (issued.version ->> 'id')::uuid, (issued.version ->> 'revision')::integer, now_at,
    (issued.version ->> 'total_cents')::bigint, issued.version ->> 'currency', true,
    coalesce(policy ->> 'premium' = 'true' and policy ->> 'plan' in ('starter','growth','agency'), false));
  return jsonb_build_object('status', 'accepted', 'acceptedAt', now_at);
end;
$$;

revoke all on function public.accept_shared_quotation(text,integer,bigint,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.accept_shared_quotation(text,integer,bigint,text,boolean) to service_role;
