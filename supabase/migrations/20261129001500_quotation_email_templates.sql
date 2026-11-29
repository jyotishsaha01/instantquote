create table public.workspace_quotation_email_templates (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  subject text not null check (char_length(trim(subject)) between 1 and 200),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  version integer not null default 1 check (version > 0),
  last_preview_at timestamptz,
  last_preview_id uuid,
  constraint quotation_email_preview_pair check ((last_preview_at is null) = (last_preview_id is null))
);
alter table public.workspace_quotation_email_templates enable row level security;
revoke all on public.workspace_quotation_email_templates from public, anon, authenticated, service_role;
grant select (workspace_id, subject, body, version) on public.workspace_quotation_email_templates to authenticated;
grant select, insert, update on public.workspace_quotation_email_templates to service_role;
create policy quotation_email_templates_read_manager on public.workspace_quotation_email_templates for select to authenticated using (
  exists (select 1 from public.workspace_memberships m
    where m.workspace_id = workspace_quotation_email_templates.workspace_id
      and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

create function public.save_quotation_email_template(
  p_workspace_id uuid, p_actor_id uuid, p_version integer, p_subject text, p_body text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_quotation_email_templates%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  if p_version is null or p_version < 0 or p_subject is null or char_length(trim(p_subject)) not between 1 and 200
    or p_body is null or char_length(trim(p_body)) not between 1 and 4000 then return jsonb_build_object('status', 'invalid'); end if;
  select * into existing from public.workspace_quotation_email_templates where workspace_id = p_workspace_id;
  if not found then
    if p_version <> 0 then return jsonb_build_object('status', 'conflict'); end if;
    insert into public.workspace_quotation_email_templates (workspace_id, subject, body)
      values (p_workspace_id, p_subject, p_body);
    return jsonb_build_object('status', 'created', 'version', 1);
  end if;
  if (existing.subject, existing.body) = (p_subject, p_body) then
    return jsonb_build_object('status', 'unchanged', 'version', existing.version);
  end if;
  if existing.version <> p_version then return jsonb_build_object('status', 'conflict'); end if;
  update public.workspace_quotation_email_templates set subject = p_subject, body = p_body, version = existing.version + 1
    where workspace_id = p_workspace_id;
  return jsonb_build_object('status', 'saved', 'version', existing.version + 1);
end;
$$;

create function public.reserve_quotation_email_preview(p_workspace_id uuid, p_actor_id uuid, p_version integer, p_preview_id uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.workspace_quotation_email_templates%rowtype;
  now_at timestamptz;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return jsonb_build_object('status', 'forbidden'); end if;
  if p_preview_id is null then return jsonb_build_object('status', 'invalid'); end if;
  select * into existing from public.workspace_quotation_email_templates where workspace_id = p_workspace_id;
  if not found or existing.version is distinct from p_version then return jsonb_build_object('status', 'conflict'); end if;
  if existing.last_preview_id = p_preview_id then return jsonb_build_object('status', 'duplicate'); end if;
  now_at := clock_timestamp();
  if existing.last_preview_at > now_at - interval '1 minute' then return jsonb_build_object('status', 'limit'); end if;
  update public.workspace_quotation_email_templates set last_preview_at = now_at, last_preview_id = p_preview_id
    where workspace_id = p_workspace_id;
  return jsonb_build_object('status', 'reserved', 'subject', existing.subject, 'body', existing.body);
end;
$$;

revoke all on function public.save_quotation_email_template(uuid, uuid, integer, text, text),
  public.reserve_quotation_email_preview(uuid, uuid, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_quotation_email_template(uuid, uuid, integer, text, text),
  public.reserve_quotation_email_preview(uuid, uuid, integer, uuid) to service_role;
