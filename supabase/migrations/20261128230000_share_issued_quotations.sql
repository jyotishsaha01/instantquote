create table public.workspace_quotation_share_links (
  workspace_id uuid not null,
  quotation_id uuid not null,
  revision integer not null,
  generation uuid not null default gen_random_uuid(),
  token_digest text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key (workspace_id, quotation_id, revision),
  foreign key (workspace_id, quotation_id, revision)
    references public.workspace_quotation_versions(workspace_id, id, revision) on delete cascade
);

alter table public.workspace_quotation_share_links enable row level security;
revoke all on public.workspace_quotation_share_links from public, anon, authenticated, service_role;
grant select, insert on public.workspace_quotation_share_links to service_role;
grant update (generation, token_digest, expires_at, revoked_at) on public.workspace_quotation_share_links to service_role;

create function public.change_quotation_share(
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
    insert into public.workspace_quotation_share_links (workspace_id, quotation_id, revision, token_digest, expires_at)
      values (q.workspace_id, q.id, q.revision, p_digest, expiry)
    on conflict (workspace_id, quotation_id, revision) do update
      set generation = excluded.generation, token_digest = excluded.token_digest, expires_at = excluded.expires_at, revoked_at = null
    returning * into link;
  end if;

  return jsonb_build_object('status', 'saved', 'generation', link.generation,
    'expiresAt', case when link.revoked_at is null and link.expires_at > now_at then link.expires_at end);
end;
$$;

create function public.read_shared_quotation(p_digest text)
returns table (workspace_id uuid, version jsonb, expires_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select q.workspace_id, to_jsonb(q), link.expires_at
  from public.workspace_quotation_share_links link
  join public.workspace_quotation_versions q
    on (q.workspace_id, q.id, q.revision) = (link.workspace_id, link.quotation_id, link.revision)
  where link.token_digest = p_digest and link.revoked_at is null and link.expires_at > statement_timestamp()
    and q.valid_until >= (statement_timestamp() at time zone (q.snapshot ->> 'timeZone'))::date
    and not exists (
      select 1 from public.workspace_quotation_versions newer
      where newer.workspace_id = q.workspace_id and newer.id = q.id and newer.revision > q.revision
    );
$$;

revoke all on function public.change_quotation_share(uuid, uuid, uuid, integer, uuid, text),
  public.read_shared_quotation(text) from public, anon, authenticated, service_role;
grant execute on function public.change_quotation_share(uuid, uuid, uuid, integer, uuid, text),
  public.read_shared_quotation(text) to service_role;
