alter table public.workspace_quote_enquiry_outbox
  add column delivery_status text not null default 'queued'
    check (delivery_status in ('queued', 'retrying', 'sent', 'failed', 'missing-recipient')),
  add column attempt_count smallint not null default 0 check (attempt_count between 0 and 6),
  add column next_attempt_at timestamptz default statement_timestamp(),
  add column claim_token uuid,
  add column sent_at timestamptz,
  add constraint quote_enquiry_outbox_delivery_state check (
    (next_attempt_at is not null) = (delivery_status in ('queued', 'retrying'))
    and (claim_token is null or next_attempt_at is not null)
    and (sent_at is not null) = (delivery_status = 'sent')
  );

create index quote_enquiry_outbox_due on public.workspace_quote_enquiry_outbox
  (next_attempt_at, created_at, workspace_id, enquiry_id)
  where delivery_status in ('queued', 'retrying');

grant select (contact_email) on public.workspaces to service_role;
grant update (delivery_status, attempt_count, next_attempt_at, claim_token, sent_at)
  on public.workspace_quote_enquiry_outbox to service_role;

create function public.claim_quote_enquiry_notifications(p_workspace_id uuid default null)
returns table (workspace_id uuid, enquiry_id uuid, claim_token uuid, may_send boolean, recipient text, business_name text)
language sql security invoker set search_path = '' as $$
  with due as (
    select o.workspace_id, o.enquiry_id, o.attempt_count
    from public.workspace_quote_enquiry_outbox o
    where o.delivery_status in ('queued', 'retrying')
      and o.next_attempt_at <= statement_timestamp()
      and (p_workspace_id is null or o.workspace_id = p_workspace_id)
    order by o.next_attempt_at, o.created_at, o.workspace_id, o.enquiry_id
    limit 8
    for update skip locked
  ), claimed as (
    update public.workspace_quote_enquiry_outbox o
    set claim_token = gen_random_uuid(),
      next_attempt_at = statement_timestamp() + interval '60 seconds',
      attempt_count = least(o.attempt_count + 1, 6)
    from due d
    where (o.workspace_id, o.enquiry_id) = (d.workspace_id, d.enquiry_id)
    -- After five attempts, only look for an existing capture before finalizing the job.
    returning o.workspace_id, o.enquiry_id, o.claim_token, d.attempt_count < 5 as may_send
  )
  select c.workspace_id, c.enquiry_id, c.claim_token, c.may_send, w.contact_email, w.name
  from claimed c join public.workspaces w on w.id = c.workspace_id;
$$;

create function public.complete_quote_enquiry_notification(
  p_workspace_id uuid, p_enquiry_id uuid, p_claim_token uuid, p_outcome text
) returns boolean
language sql security invoker set search_path = '' as $$
  with completed as (
    update public.workspace_quote_enquiry_outbox o
    set delivery_status = case
        when p_outcome in ('sent', 'missing-recipient') then p_outcome
        when o.attempt_count >= 6 then 'failed'
        else 'retrying'
      end,
      claim_token = null,
      sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
      next_attempt_at = case when p_outcome = 'retry' and o.attempt_count < 6
        then statement_timestamp() + make_interval(secs => 15 * (1 << (o.attempt_count - 1))) end
    where (o.workspace_id, o.enquiry_id) = (p_workspace_id, p_enquiry_id) and o.claim_token = p_claim_token
      and p_outcome in ('sent', 'missing-recipient', 'retry')
    returning 1
  )
  select exists (select 1 from completed);
$$;

revoke all on function public.claim_quote_enquiry_notifications(uuid),
  public.complete_quote_enquiry_notification(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.claim_quote_enquiry_notifications(uuid),
  public.complete_quote_enquiry_notification(uuid, uuid, uuid, text) to service_role;
