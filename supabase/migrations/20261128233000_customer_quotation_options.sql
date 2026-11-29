alter table public.workspace_quotation_share_links
  add column acceptance_enabled boolean not null default false,
  add column contact_email text check (char_length(contact_email) <= 160 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  add column contact_phone text check (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  add column contact_whatsapp text check (contact_whatsapp ~ '^\+[1-9][0-9]{6,14}$');
grant update (acceptance_enabled, contact_email, contact_phone, contact_whatsapp)
  on public.workspace_quotation_share_links to service_role;

create table public.workspace_quotation_acceptances (
  workspace_id uuid not null,
  quotation_id uuid not null,
  revision integer not null,
  accepted_at timestamptz not null,
  primary key (workspace_id, quotation_id, revision),
  foreign key (workspace_id, quotation_id, revision)
    references public.workspace_quotation_versions(workspace_id, id, revision) on delete cascade
);
alter table public.workspace_quotation_acceptances enable row level security;
revoke all on public.workspace_quotation_acceptances from public, anon, authenticated, service_role;
grant select, insert on public.workspace_quotation_acceptances to service_role;

create or replace function public.read_shared_quotation(p_digest text)
returns table (workspace_id uuid, version jsonb, expires_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select q.workspace_id, to_jsonb(q) || jsonb_build_object(
    'acceptance_enabled', link.acceptance_enabled, 'contact_email', link.contact_email,
    'contact_phone', link.contact_phone, 'contact_whatsapp', link.contact_whatsapp, 'accepted_at', a.accepted_at
  ), link.expires_at
  from public.workspace_quotation_share_links link
  join public.workspace_quotation_versions q
    on (q.workspace_id, q.id, q.revision) = (link.workspace_id, link.quotation_id, link.revision)
  left join public.workspace_quotation_acceptances a
    on (a.workspace_id, a.quotation_id, a.revision) = (q.workspace_id, q.id, q.revision)
  where link.token_digest = p_digest and link.revoked_at is null and link.expires_at > statement_timestamp()
    and q.valid_until >= (statement_timestamp() at time zone (q.snapshot ->> 'timeZone'))::date
    and not exists (
      select 1 from public.workspace_quotation_versions newer
      where newer.workspace_id = q.workspace_id and newer.id = q.id and newer.revision > q.revision
    );
$$;

create function public.configure_quotation_share(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_revision integer, p_generation uuid,
  p_acceptance_enabled boolean, p_email text, p_phone text, p_whatsapp text
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  updated uuid;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return null; end if;
  update public.workspace_quotation_share_links link
    set acceptance_enabled = p_acceptance_enabled, contact_email = p_email,
      contact_phone = p_phone, contact_whatsapp = p_whatsapp, generation = gen_random_uuid()
    where (link.workspace_id, link.quotation_id, link.revision) = (p_workspace_id, p_quotation_id, p_revision)
      and link.generation = p_generation
      and not exists (
        select 1 from public.workspace_quotation_versions q
        where q.workspace_id = p_workspace_id and q.id = p_quotation_id and q.revision > p_revision
      )
    returning link.generation into updated;
  return updated;
end;
$$;

create function public.accept_shared_quotation(p_digest text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  issued record;
  now_at timestamptz;
  accepted timestamptz;
begin
  select workspace_id into owner_id from public.workspace_quotation_share_links where token_digest = p_digest;
  if not found then return jsonb_build_object('status', 'not-found'); end if;

  -- Serialize acceptance with revocation, replacement, configuration and issuance.
  perform 1 from public.workspaces where id = owner_id for no key update;
  select * into issued from public.read_shared_quotation(p_digest);
  now_at := clock_timestamp();
  if not found or issued.expires_at <= now_at then return jsonb_build_object('status', 'not-found'); end if;

  accepted := (issued.version ->> 'accepted_at')::timestamptz;
  if accepted is not null then return jsonb_build_object('status', 'accepted', 'acceptedAt', accepted); end if;
  if not (issued.version ->> 'acceptance_enabled')::boolean then
    return jsonb_build_object('status', 'disabled');
  end if;

  insert into public.workspace_quotation_acceptances (workspace_id, quotation_id, revision, accepted_at)
  values (owner_id, (issued.version ->> 'id')::uuid, (issued.version ->> 'revision')::integer, now_at);
  return jsonb_build_object('status', 'accepted', 'acceptedAt', now_at);
end;
$$;

revoke all on function public.configure_quotation_share(uuid, uuid, uuid, integer, uuid, boolean, text, text, text),
  public.accept_shared_quotation(text) from public, anon, authenticated, service_role;
grant execute on function public.configure_quotation_share(uuid, uuid, uuid, integer, uuid, boolean, text, text, text),
  public.accept_shared_quotation(text) to service_role;
