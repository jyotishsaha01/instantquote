alter table public.workspace_quote_enquiries
  add column follow_up_status text not null default 'new' check (follow_up_status in ('new','contacted','won','lost')),
  add column follow_up_notes text not null default '' check (char_length(follow_up_notes) <= 2000),
  add column follow_up_version integer not null default 1 check (follow_up_version > 0);

create index quote_enquiries_status_inbox on public.workspace_quote_enquiries
  (workspace_id, follow_up_status, created_at desc, id desc);
grant select (follow_up_status, follow_up_notes, follow_up_version) on public.workspace_quote_enquiries to authenticated;
grant update (follow_up_status, follow_up_notes, follow_up_version) on public.workspace_quote_enquiries to service_role;

create table public.workspace_enquiry_status_events (
  workspace_id uuid not null,
  enquiry_id uuid not null,
  version integer not null check (version > 1),
  previous_status text not null check (previous_status in ('new','contacted','won','lost')),
  status text not null check (status in ('new','contacted','won','lost') and status <> previous_status),
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid not null,
  primary key (workspace_id, enquiry_id, version),
  foreign key (workspace_id, enquiry_id) references public.workspace_quote_enquiries(workspace_id, id) on delete cascade
);
alter table public.workspace_enquiry_status_events enable row level security;
revoke all on public.workspace_enquiry_status_events from public, anon, authenticated, service_role;
grant select, insert on public.workspace_enquiry_status_events to service_role;

create function public.search_workspace_enquiries(
  p_workspace_id uuid, p_search text, p_status text, p_before_at timestamptz, p_before_id uuid
) returns table (
  id uuid, quote_version integer, quote_title text, customer_name text, customer_email text,
  created_at timestamptz, answers jsonb, line_items jsonb, total_cents bigint, currency text,
  follow_up_status text, follow_up_notes text, follow_up_version integer
)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.quote_version, e.quote_title, e.customer_name, e.customer_email, e.created_at,
    e.answers, e.line_items, e.total_cents, e.currency, e.follow_up_status, e.follow_up_notes, e.follow_up_version
  from public.workspace_quote_enquiries e
  where e.workspace_id = p_workspace_id and char_length(p_search) <= 160
    and (p_status is null or e.follow_up_status = p_status)
    and (p_before_at is null or (e.created_at, e.id) < (p_before_at, p_before_id))
    and (p_search = '' or strpos(lower(concat_ws(' ', e.customer_name, e.customer_email, e.quote_title)), lower(p_search)) > 0)
  order by e.created_at desc, e.id desc limit 25;
$$;

create function public.save_enquiry_follow_up(
  p_workspace_id uuid, p_actor_id uuid, p_enquiry_id uuid, p_version integer, p_status text, p_notes text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  enquiry public.workspace_quote_enquiries%rowtype;
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then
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

revoke all on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid) from public, anon, authenticated, service_role;
grant execute on function public.search_workspace_enquiries(uuid, text, text, timestamptz, uuid) to authenticated;
revoke all on function public.save_enquiry_follow_up(uuid, uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;
grant execute on function public.save_enquiry_follow_up(uuid, uuid, uuid, integer, text, text) to service_role;
