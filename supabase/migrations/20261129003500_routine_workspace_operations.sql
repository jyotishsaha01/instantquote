alter policy quote_enquiries_read_manager on public.workspace_quote_enquiries using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quote_enquiries.workspace_id and m.user_id = (select auth.uid()))
);
alter policy quote_enquiries_read_manager on public.workspace_quote_enquiries rename to quote_enquiries_read_member;

alter policy manual_quotation_drafts_read_manager on public.workspace_manual_quotation_drafts using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_manual_quotation_drafts.workspace_id
      and m.user_id = (select auth.uid())
      and (workspace_manual_quotation_drafts.issued_at is null or m.role in ('owner', 'admin')))
);
alter policy manual_quotation_drafts_read_manager on public.workspace_manual_quotation_drafts rename to manual_quotation_drafts_read_member;

-- Routine writes serialize with removal and role changes using the same workspace lock.
-- Keep the separate Owner/Manager lock for issuance, pricing configuration and publishing.
create function public.lock_workspace_member(p_workspace_id uuid, p_actor_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.workspaces where id = p_workspace_id for no key update;
  return found and exists (select 1 from public.workspace_memberships
    where workspace_id = p_workspace_id and user_id = p_actor_id);
end;
$$;
revoke all on function public.lock_workspace_member(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.lock_workspace_member(uuid, uuid) to service_role;

create or replace function public.save_enquiry_follow_up(
  p_workspace_id uuid, p_actor_id uuid, p_enquiry_id uuid, p_version integer, p_status text, p_notes text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  enquiry public.workspace_quote_enquiries%rowtype;
begin
  if not public.lock_workspace_member(p_workspace_id, p_actor_id) then
    return jsonb_build_object('outcome', 'forbidden');
  end if;
  select * into enquiry from public.workspace_quote_enquiries
    where workspace_id = p_workspace_id and id = p_enquiry_id for no key update;
  if not found then return jsonb_build_object('outcome', 'not-found'); end if;
  if enquiry.follow_up_version is distinct from p_version then return jsonb_build_object('outcome', 'conflict'); end if;

  if enquiry.follow_up_status is distinct from p_status or enquiry.follow_up_notes is distinct from p_notes then
    if enquiry.follow_up_status is distinct from p_status then
      insert into public.workspace_enquiry_status_events
        (workspace_id, enquiry_id, version, previous_status, status, changed_by)
      values (p_workspace_id, p_enquiry_id, p_version + 1, enquiry.follow_up_status, p_status, p_actor_id);
    end if;
    update public.workspace_quote_enquiries
      set follow_up_status = p_status, follow_up_notes = p_notes, follow_up_version = p_version + 1
      where workspace_id = p_workspace_id and id = p_enquiry_id returning * into enquiry;
  end if;

  return jsonb_build_object('outcome', 'saved', 'status', enquiry.follow_up_status,
    'notes', enquiry.follow_up_notes, 'version', enquiry.follow_up_version);
end;
$$;

create or replace function public.save_manual_quotation_draft(
  p_workspace_id uuid, p_actor_id uuid, p_quotation_id uuid, p_version integer, p_draft jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_manual_quotation_drafts%rowtype;
begin
  if not public.lock_workspace_member(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  select * into existing from public.workspace_manual_quotation_drafts
    where (workspace_id, id) = (p_workspace_id, p_quotation_id);
  if found then
    if existing.issued_at is not null then return jsonb_build_object('status', 'issued'); end if;
    if existing.draft = p_draft then return jsonb_build_object('status', 'unchanged', 'version', existing.version); end if;
    if existing.version is distinct from p_version then return jsonb_build_object('status', 'conflict'); end if;
    update public.workspace_manual_quotation_drafts
      set draft = p_draft, updated_at = clock_timestamp(), version = existing.version + 1
      where (workspace_id, id) = (p_workspace_id, p_quotation_id);
    return jsonb_build_object('status', 'saved', 'version', existing.version + 1);
  end if;
  if p_version is distinct from 0 then return jsonb_build_object('status', 'not-found'); end if;
  insert into public.workspace_manual_quotation_drafts (workspace_id, id, draft)
    values (p_workspace_id, p_quotation_id, p_draft);
  return jsonb_build_object('status', 'created', 'version', 1);
end;
$$;
