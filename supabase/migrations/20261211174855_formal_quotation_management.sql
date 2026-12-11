grant select (industry) on public.workspaces to service_role;

alter table public.workspace_manual_quotation_drafts
  add column enquiry_id uuid,
  add column base_quotation_id uuid,
  add column base_revision integer,
  add column base_price jsonb,
  add constraint manual_draft_enquiry foreign key (workspace_id, enquiry_id)
    references public.workspace_quote_enquiries(workspace_id, id),
  add constraint manual_draft_base foreign key (workspace_id, base_quotation_id, base_revision)
    references public.workspace_quotation_versions(workspace_id, id, revision),
  add constraint manual_draft_revision_pair check (
    (base_quotation_id is null and base_revision is null and base_price is null)
    or (base_quotation_id is not null and base_revision > 0 and base_revision is not null)
  );
create unique index manual_draft_open_enquiry on public.workspace_manual_quotation_drafts(workspace_id, enquiry_id)
  where enquiry_id is not null and base_quotation_id is null and issued_at is null;
create unique index manual_draft_open_revision on public.workspace_manual_quotation_drafts(workspace_id, base_quotation_id, base_revision)
  where base_quotation_id is not null and issued_at is null;

alter policy manual_quotation_drafts_read_member on public.workspace_manual_quotation_drafts using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_manual_quotation_drafts.workspace_id and m.user_id = (select auth.uid())
      and ((issued_at is null and base_quotation_id is null) or m.role in ('owner', 'admin')))
);

create function public.open_formal_quotation_draft(
  p_workspace_id uuid, p_actor_id uuid, p_enquiry_id uuid, p_base_id uuid, p_base_revision integer, p_draft jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_version public.workspace_quotation_versions%rowtype;
  draft_id uuid;
begin
  if not public.lock_workspace_member(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  if p_base_id is not null then
    if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
    select * into current_version from public.workspace_quotation_versions
      where (workspace_id, id) = (p_workspace_id, p_base_id) order by revision desc limit 1;
    if not found then return jsonb_build_object('status', 'not-found'); end if;
    if current_version.revision is distinct from p_base_revision then return jsonb_build_object('status', 'conflict'); end if;
    p_enquiry_id := current_version.enquiry_id;
    select id into draft_id from public.workspace_manual_quotation_drafts
      where (workspace_id, base_quotation_id, base_revision) = (p_workspace_id, p_base_id, p_base_revision) and issued_at is null;
  else
    if not exists (select 1 from public.workspace_quote_enquiries where (workspace_id, id) = (p_workspace_id, p_enquiry_id))
      then return jsonb_build_object('status', 'not-found'); end if;
    select id into draft_id from public.workspace_quotation_versions
      where (workspace_id, enquiry_id) = (p_workspace_id, p_enquiry_id) and revision = 1;
    if found then
      if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
      return jsonb_build_object('status', 'issued', 'id', draft_id);
    end if;
    select id into draft_id from public.workspace_manual_quotation_drafts
      where (workspace_id, enquiry_id) = (p_workspace_id, p_enquiry_id) and base_quotation_id is null and issued_at is null;
  end if;
  if draft_id is not null then return jsonb_build_object('status', 'opened', 'id', draft_id); end if;
  insert into public.workspace_manual_quotation_drafts (workspace_id, id, enquiry_id, base_quotation_id, base_revision, base_price, draft)
    values (p_workspace_id, gen_random_uuid(), p_enquiry_id, p_base_id, p_base_revision,
      case when p_base_id is not null then public.manual_quotation_price(p_draft) end, p_draft)
    returning id into draft_id;
  return jsonb_build_object('status', 'opened', 'id', draft_id);
end;
$$;

-- Keep the existing draft write and conflict semantics. Revision drafts preserve the issued customer identity and currency.
create or replace function public.save_manual_quotation_draft(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer, p_draft jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
begin
  if not public.lock_workspace_member(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  select * into existing from public.workspace_manual_quotation_drafts
    where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  if found then
    if existing.base_quotation_id is not null then
      if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
      if (p_draft ->> 'title', p_draft ->> 'customerName', p_draft ->> 'customerEmail', p_draft ->> 'currency')
        is distinct from (existing.draft ->> 'title', existing.draft ->> 'customerName', existing.draft ->> 'customerEmail', existing.draft ->> 'currency')
        then return jsonb_build_object('status', 'invalid'); end if;
    end if;
    if existing.issued_at is not null then return jsonb_build_object('status', 'issued'); end if;
    if existing.draft = p_draft then return jsonb_build_object('status', 'unchanged', 'version', existing.version); end if;
    if existing.version is distinct from p_version then return jsonb_build_object('status', 'conflict'); end if;
    update public.workspace_manual_quotation_drafts set draft = p_draft, updated_at = clock_timestamp(), version = existing.version + 1
      where (workspace_id, id) = (p_workspace_id, p_quotation_id);
    return jsonb_build_object('status', 'saved', 'version', existing.version + 1);
  end if;
  if p_version is distinct from 0 then return jsonb_build_object('status', 'not-found'); end if;
  if exists (select 1 from public.workspace_quotation_versions where (workspace_id, id) = (p_workspace_id, p_quotation_id))
    then return jsonb_build_object('status', 'issued'); end if;
  insert into public.workspace_manual_quotation_drafts (workspace_id, id, draft) values (p_workspace_id, p_quotation_id, p_draft);
  return jsonb_build_object('status', 'created', 'version', 1);
end;
$$;

-- The same document supplies the approved preview and the transaction that freezes the issue.
create function public.review_formal_quotation_draft(p_workspace_id uuid, p_actor_id uuid, p_draft_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
  previous public.workspace_quotation_versions%rowtype;
  region record;
  lead public.workspace_quote_enquiries%rowtype;
  publication public.workspace_quote_versions%rowtype;
  price jsonb;
  document jsonb;
  snapshot jsonb;
  valid_until date;
  currency text;
begin
  select * into existing from public.workspace_manual_quotation_drafts where (workspace_id, id) = (p_workspace_id, p_draft_id);
  if not found or not exists (select 1 from public.workspace_memberships m where (m.workspace_id, m.user_id) = (p_workspace_id, p_actor_id)
    and (existing.base_quotation_id is null or m.role in ('owner', 'admin'))) then return jsonb_build_object('status', 'not-found'); end if;
  if existing.issued_at is not null then return jsonb_build_object('status', 'issued'); end if;
  select name,contact_email,industry,brand_color,branding,logo_path,business_info,website_url,locale,time_zone
    into strict region from public.workspaces where id = p_workspace_id;
  price := public.manual_quotation_price(existing.draft);
  currency := existing.draft ->> 'currency';
  if price is null or currency is null or currency not in ('USD','GBP','EUR','AUD','INR','CAD','AED','SGD','JPY','KWD')
    or coalesce(char_length(trim(existing.draft ->> 'title')),0) not between 1 and 120
    or coalesce(char_length(trim(existing.draft ->> 'customerName')),0) not between 1 and 120
    or char_length(coalesce(existing.draft ->> 'terms','')) > 2000
    or not coalesce((existing.draft ->> 'validUntil') ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$', false)
    then return jsonb_build_object('status', 'invalid'); end if;
  valid_until := (existing.draft ->> 'validUntil')::date;

  if existing.base_quotation_id is not null then
    select * into strict previous from public.workspace_quotation_versions
      where (workspace_id,id) = (p_workspace_id,existing.base_quotation_id) order by revision desc limit 1;
    if previous.revision <> existing.base_revision then return jsonb_build_object('status', 'conflict'); end if;
    snapshot := previous.snapshot;
    if price is distinct from existing.base_price then
      snapshot := (snapshot - 'estimateDetails') || jsonb_build_object('lines', price -> 'lines','pricingEngineVersion',1);
    else
      price := jsonb_build_object('totalCents', previous.total_cents);
    end if;
  else
    if existing.enquiry_id is not null then
      if exists (select 1 from public.workspace_quotation_versions q
        where (q.workspace_id,q.enquiry_id) = (p_workspace_id,existing.enquiry_id)) then return jsonb_build_object('status', 'conflict'); end if;
      select * into strict lead from public.workspace_quote_enquiries where (workspace_id, id) = (p_workspace_id, existing.enquiry_id);
      select * into strict publication from public.workspace_quote_versions v
        where (v.workspace_id,v.form_id,v.version) = (p_workspace_id,lead.form_id,lead.quote_version);
    end if;
    snapshot := jsonb_build_object(
      'title', existing.draft ->> 'title', 'customerName', existing.draft ->> 'customerName', 'customerEmail', coalesce(existing.draft ->> 'customerEmail', ''),
      'businessName', coalesce(publication.business_name,region.name), 'businessEmail', region.contact_email,
      'industry', region.industry, 'brandColor', coalesce(publication.brand_color,region.brand_color),
      'branding', coalesce(publication.branding,region.branding),
      'logoPath', case when existing.enquiry_id is null then region.logo_path
        when publication.configuration #>> '{experience,showLogo}' is distinct from 'false' then publication.logo_path end,
      'businessDetails', jsonb_build_object('address',coalesce(region.business_info ->> 'address',''),
        'taxRegistration',coalesce(region.business_info ->> 'taxRegistration',''),'website',region.website_url),
      'locale', coalesce(publication.locale,region.locale), 'timeZone', coalesce(publication.time_zone,region.time_zone),
      'sourceVersion', lead.quote_version, 'pricingEngineVersion', 1, 'lines', price -> 'lines');
    if existing.enquiry_id is not null then snapshot := snapshot || jsonb_build_object('formId', lead.form_id); end if;
  end if;
  if valid_until < (statement_timestamp() at time zone (snapshot ->> 'timeZone'))::date then return jsonb_build_object('status', 'invalid'); end if;
  document := jsonb_build_object('id', coalesce(existing.base_quotation_id,existing.id),'revision',coalesce(existing.base_revision,0) + 1,
    'valid_until',valid_until,'terms',coalesce(existing.draft ->> 'terms',''),'total_cents',(price ->> 'totalCents')::bigint,
    'currency',currency,'snapshot',snapshot);
  return jsonb_build_object('status','ready','document',document,'version',existing.version,
    'review', encode(sha256(convert_to(existing.id::text || ':' || existing.version::text || ':' || document::text,'UTF8')),'hex'));
exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation or numeric_value_out_of_range then
  return jsonb_build_object('status','invalid');
end;
$$;

create function public.issue_reviewed_quotation_draft(p_workspace_id uuid,p_actor_id uuid,p_draft_id uuid,p_version integer,p_review text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
  review_state jsonb;
  doc jsonb;
  outcome jsonb;
  price jsonb;
  usage record;
  now_at timestamptz;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return jsonb_build_object('status','forbidden'); end if;
  select * into existing from public.workspace_manual_quotation_drafts where (workspace_id,id) = (p_workspace_id,p_draft_id);
  if not found then return jsonb_build_object('status','not-found'); end if;
  if existing.version is distinct from p_version then return jsonb_build_object('status','conflict'); end if;
  if existing.issued_at is not null then
    return jsonb_build_object('status','duplicate','id',coalesce(existing.base_quotation_id,existing.id),'revision',coalesce(existing.base_revision,0)+1);
  end if;
  review_state := public.review_formal_quotation_draft(p_workspace_id,p_actor_id,p_draft_id);
  if review_state ->> 'status' <> 'ready' then return review_state; end if;
  if p_review is distinct from review_state ->> 'review' then return jsonb_build_object('status','conflict'); end if;
  doc := review_state -> 'document';
  now_at := clock_timestamp();
  if existing.base_quotation_id is not null then
    price := case when public.manual_quotation_price(existing.draft) = existing.base_price then 'null'::jsonb
      else jsonb_build_object('items',existing.draft -> 'items','taxCents',existing.draft -> 'taxCents','discountCents',existing.draft -> 'discountCents') end;
    outcome := public.revise_workspace_quotation(p_workspace_id,p_actor_id,existing.base_quotation_id,existing.base_revision,existing.id,
      jsonb_build_object('terms',doc -> 'terms','validUntil',doc -> 'valid_until','pricing',price));
    if outcome ->> 'status' not in ('issued','duplicate') then return outcome; end if;
  else
    select * into strict usage from public.workspace_quotation_usage(p_workspace_id,now_at);
    if usage.used >= usage.allowance then return jsonb_build_object('status','limit'); end if;
    insert into public.workspace_quotation_versions
      (workspace_id,id,enquiry_id,issued_by,issued_at,valid_until,terms,total_cents,currency,snapshot)
    values (p_workspace_id,existing.id,existing.enquiry_id,p_actor_id,now_at,(doc ->> 'valid_until')::date,doc ->> 'terms',
      (doc ->> 'total_cents')::bigint,doc ->> 'currency',doc -> 'snapshot');
  end if;
  update public.workspace_manual_quotation_drafts set issued_at = now_at,updated_at = now_at where (workspace_id,id) = (p_workspace_id,p_draft_id);
  return jsonb_build_object('status','issued','id',coalesce(existing.base_quotation_id,existing.id),'revision',coalesce(existing.base_revision,0)+1);
end;
$$;

-- The older standalone API remains compatible. New linked and revision drafts require the reviewed path.
alter function public.issue_manual_quotation(uuid,uuid,uuid,integer) rename to issue_standalone_quotation_legacy;
create function public.issue_manual_quotation(p_workspace_id uuid,p_actor_id uuid,p_quotation_id uuid,p_version integer)
returns text language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id,p_actor_id) then return 'forbidden'; end if;
  if exists (select 1 from public.workspace_manual_quotation_drafts
    where (workspace_id,id) = (p_workspace_id,p_quotation_id) and (enquiry_id is not null or base_quotation_id is not null)) then return 'review-required'; end if;
  return public.issue_standalone_quotation_legacy(p_workspace_id,p_actor_id,p_quotation_id,p_version);
end;
$$;

create function public.list_formal_quotations(p_workspace_id uuid,p_actor_id uuid,p_search text,p_status text,p_offset integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with membership as (
    select role from public.workspace_memberships where (workspace_id,user_id) = (p_workspace_id,p_actor_id)
  ), versions as (
    select distinct on (q.id) q.id,q.revision,q.snapshot,q.total_cents,q.currency,q.issued_at,q.valid_until,q.enquiry_id
    from public.workspace_quotation_versions q
    where q.workspace_id = p_workspace_id and exists (select 1 from membership where role in ('owner','admin'))
    order by q.id,q.revision desc
  ), records as (
    select q.id,q.revision,q.snapshot ->> 'title' as title,q.snapshot ->> 'customerName' as customer,q.snapshot ->> 'customerEmail' as email,
      q.total_cents,q.currency,q.issued_at as updated_at,q.issued_at,q.enquiry_id, q.id as reference,
      case when a.accepted_at is not null then 'accepted'
           when q.valid_until < (statement_timestamp() at time zone (q.snapshot ->> 'timeZone'))::date then 'expired' else 'issued' end as status
    from versions q left join public.workspace_quotation_acceptances a on (a.workspace_id,a.quotation_id,a.revision) = (p_workspace_id,q.id,q.revision)
    union all
    select d.id, coalesce(d.base_revision,0) + 1,d.draft ->> 'title',d.draft ->> 'customerName',d.draft ->> 'customerEmail',
      (public.manual_quotation_price(d.draft) ->> 'totalCents')::bigint,d.draft ->> 'currency',d.updated_at,null::timestamptz,
      d.enquiry_id,coalesce(d.base_quotation_id,d.id),'draft'
    from public.workspace_manual_quotation_drafts d
    where d.workspace_id = p_workspace_id and d.issued_at is null and exists
      (select 1 from membership where d.base_quotation_id is null or role in ('owner','admin'))
      and (d.enquiry_id is null or d.base_quotation_id is not null or not exists
        (select 1 from public.workspace_quotation_versions q where (q.workspace_id,q.enquiry_id,q.revision) = (p_workspace_id,d.enquiry_id,1)))
  ), page as (
    select id, revision, title, customer, total_cents, currency, updated_at, issued_at, enquiry_id, reference, status
    from records where (p_status is null or p_status = status) and char_length(p_search) <= 160
      and (p_search = '' or strpos(lower(concat_ws(' ',title,customer,email,id::text,reference::text,enquiry_id::text)),lower(p_search)) > 0)
    order by updated_at desc,id limit 21 offset greatest(p_offset,0)
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by updated_at desc,id), '[]'::jsonb) from page;
$$;

revoke all on function public.open_formal_quotation_draft(uuid,uuid,uuid,uuid,integer,jsonb),
  public.review_formal_quotation_draft(uuid,uuid,uuid),
  public.issue_reviewed_quotation_draft(uuid,uuid,uuid,integer,text),
  public.issue_manual_quotation(uuid,uuid,uuid,integer), public.list_formal_quotations(uuid,uuid,text,text,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.open_formal_quotation_draft(uuid,uuid,uuid,uuid,integer,jsonb),
  public.review_formal_quotation_draft(uuid,uuid,uuid), public.issue_reviewed_quotation_draft(uuid,uuid,uuid,integer,text),
  public.issue_manual_quotation(uuid,uuid,uuid,integer), public.list_formal_quotations(uuid,uuid,text,text,integer) to service_role;
