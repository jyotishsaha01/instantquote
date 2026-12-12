-- Existing rows retain the PDF renderer they were issued with. New versions adopt the professional layout.
create function private.initialize_quotation_pdf() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not (new.snapshot ? 'pdf') then
    new.snapshot := new.snapshot || '{"pdf":{"version":1}}'::jsonb;
  end if;
  return new;
end;
$$;
revoke all on function private.initialize_quotation_pdf() from public, anon, authenticated, service_role;
create trigger initialize_quotation_pdf before insert on public.workspace_quotation_versions
  for each row execute function private.initialize_quotation_pdf();

create or replace function public.review_formal_quotation_draft(p_workspace_id uuid, p_actor_id uuid, p_draft_id uuid)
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
  snapshot := snapshot || jsonb_build_object('pdf', coalesce(existing.draft -> 'pdf', snapshot -> 'pdf', '{"version":1}'::jsonb));
  document := jsonb_build_object('id', coalesce(existing.base_quotation_id,existing.id),'revision',coalesce(existing.base_revision,0) + 1,
    'valid_until',valid_until,'terms',coalesce(existing.draft ->> 'terms',''),'total_cents',(price ->> 'totalCents')::bigint,
    'currency',currency,'snapshot',snapshot);
  return jsonb_build_object('status','ready','document',document,'version',existing.version,
    'review', encode(sha256(convert_to(existing.id::text || ':' || existing.version::text || ':' || document::text,'UTF8')),'hex'));
exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation or numeric_value_out_of_range then
  return jsonb_build_object('status','invalid');
end;
$$;

create or replace function public.issue_reviewed_quotation_draft(p_workspace_id uuid,p_actor_id uuid,p_draft_id uuid,p_version integer,p_review text)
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
      jsonb_build_object('terms',doc -> 'terms','validUntil',doc -> 'valid_until','pricing',price,'pdf',doc #> '{snapshot,pdf}'));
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

create or replace function public.revise_workspace_quotation(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_revision integer, p_request_id uuid, p_changes jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  previous public.workspace_quotation_versions%rowtype;
  now_at timestamptz;
  valid_until date;
  terms text;
  price jsonb;
  next_snapshot jsonb;
  next_total bigint;
  request_hash bytea;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_revision is null or p_revision < 1 or p_revision >= 2147483646 or p_request_id is null
    or jsonb_typeof(p_changes) is distinct from 'object' then return jsonb_build_object('status', 'invalid'); end if;
  request_hash := sha256(convert_to(p_revision::text || ':' || p_changes::text, 'UTF8'));
  select * into previous from public.workspace_quotation_versions
    where (workspace_id, id, revision_request_id) = (p_workspace_id, p_quotation_id, p_request_id);
  if found then
    if previous.revision_request_hash = request_hash then
      return jsonb_build_object('status', 'duplicate', 'revision', previous.revision);
    end if;
    return jsonb_build_object('status', 'conflict');
  end if;

  select * into previous from public.workspace_quotation_versions
    where (workspace_id, id) = (p_workspace_id, p_quotation_id) order by revision desc limit 1;
  if not found then return jsonb_build_object('status', 'not-found'); end if;
  if previous.revision <> p_revision then return jsonb_build_object('status', 'conflict'); end if;

  now_at := clock_timestamp();
  if (select count(*) from (
      select 1 from public.workspace_quotation_versions
      where (workspace_id, id) = (p_workspace_id, p_quotation_id)
        and revision > 1 and issued_at > now_at - interval '24 hours' order by revision desc limit 20
    ) as recent) >= 20 then return jsonb_build_object('status', 'limit'); end if;

  terms := p_changes ->> 'terms';
  if terms is null or char_length(terms) > 2000
    or not coalesce((p_changes ->> 'validUntil') ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$', false) then
    return jsonb_build_object('status', 'invalid');
  end if;
  valid_until := (p_changes ->> 'validUntil')::date;
  if valid_until < (now_at at time zone (previous.snapshot ->> 'timeZone'))::date then
    return jsonb_build_object('status', 'invalid');
  end if;

  next_snapshot := previous.snapshot;
  if p_changes ? 'pdf' then
    next_snapshot := next_snapshot || jsonb_build_object('pdf', p_changes -> 'pdf');
  end if;
  next_total := previous.total_cents;
  if p_changes -> 'pricing' <> 'null'::jsonb then
    price := public.manual_quotation_price(p_changes -> 'pricing');
    if price is null then return jsonb_build_object('status', 'invalid'); end if;
    next_total := (price ->> 'totalCents')::bigint;
    next_snapshot := (next_snapshot - 'estimateDetails') || jsonb_build_object('lines', price -> 'lines', 'pricingEngineVersion', 1);
  end if;

  if (next_snapshot, valid_until, terms) is not distinct from (previous.snapshot, previous.valid_until, previous.terms) then
    return jsonb_build_object('status', 'unchanged');
  end if;
  insert into public.workspace_quotation_versions
    (workspace_id, id, revision, enquiry_id, issued_by, issued_at, valid_until, terms,
     total_cents, currency, snapshot, revision_request_id, revision_request_hash)
  values (p_workspace_id, p_quotation_id, p_revision + 1, previous.enquiry_id, p_actor_id, now_at, valid_until, terms,
    next_total, previous.currency, next_snapshot, p_request_id, request_hash);

  return jsonb_build_object('status', 'issued', 'revision', p_revision + 1);
exception
  when invalid_datetime_format or datetime_field_overflow then return jsonb_build_object('status', 'invalid');
end;
$$;
