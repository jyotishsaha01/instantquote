alter table public.workspace_quote_versions add column published_by uuid;

create or replace function public.change_quote_publication(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_action text,
  p_last_version integer, p_published_version integer, p_revision integer, p_restore_version integer
) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  selected public.workspace_quote_forms%rowtype;
  source public.workspace_quote_versions%rowtype;
  cap integer;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return 'forbidden';
  end if;
  select * into selected from public.workspace_quote_forms where workspace_id = p_workspace_id and id = p_form_id;
  if not found then return 'not-found'; end if;
  if selected.last_version is distinct from p_last_version or selected.published_version is distinct from p_published_version then
    return 'conflict';
  end if;

  if p_action = 'archive' then
    update public.workspace_quote_forms set published_version = null
      where workspace_id = p_workspace_id and id = p_form_id;
    return 'saved';
  elsif p_action = 'publish' then
    select d.configuration,d.revision,w.name,w.brand_color,
      coalesce(d.configuration ->> 'currencyOverride', w.currency),w.logo_path
    into source.configuration,source.draft_revision,source.business_name,source.brand_color,source.currency,source.logo_path
    from public.workspace_quote_drafts d join public.workspaces w on w.id = d.workspace_id
    where d.workspace_id = p_workspace_id and d.form_id = p_form_id and d.revision = p_revision;
    if not found then return 'conflict'; end if;
  elsif p_action = 'restore' then
    select * into source from public.workspace_quote_versions
      where workspace_id = p_workspace_id and form_id = p_form_id and version = p_restore_version;
    if not found then return 'not-found'; end if;
  else
    return 'invalid';
  end if;

  if selected.published_version is null then
    select quote_form_publish_limit into cap from public.workspaces where id = p_workspace_id;
    if cap is not null and (select count(*) from public.workspace_quote_forms
      where workspace_id = p_workspace_id and published_version is not null) >= cap then
      return 'limit';
    end if;
  end if;

  insert into public.workspace_quote_versions
    (workspace_id, form_id, version, draft_revision, configuration, business_name, brand_color, currency, logo_path, restored_from, published_by)
  values (p_workspace_id, p_form_id, selected.last_version + 1, source.draft_revision, source.configuration,
    source.business_name, source.brand_color, source.currency, source.logo_path,
    case when p_action = 'restore' then p_restore_version end, p_actor_id);
  update public.workspace_quote_forms set last_version = selected.last_version + 1, published_version = selected.last_version + 1
    where workspace_id = p_workspace_id and id = p_form_id;
  return 'saved';
end;
$$;

alter function public.submit_quote_enquiry(text, integer, uuid, text, text, text, jsonb)
  rename to persist_quote_enquiry;

create function public.submit_quote_enquiry(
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
      if p_snapshot ->> 'pricingEngineVersion' <> '1' or p_snapshot ->> 'pricingEngineVersion' is null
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

revoke all on function public.submit_quote_enquiry(text, integer, uuid, text, text, text, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_quote_enquiry(text, integer, uuid, text, text, text, jsonb, text) to service_role;
