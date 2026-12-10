create table public.workspace_website_integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  form_id uuid not null,
  method text not null check (method in ('button', 'inline')),
  website text not null check (char_length(website) between 8 and 500),
  platform text not null check (platform in ('wordpress', 'elementor', 'wix', 'shopify', 'squarespace', 'webflow', 'unknown')),
  step text not null check (step in ('platform', 'install', 'verify')),
  page_url text check (char_length(page_url) between 8 and 500),
  checks jsonb,
  checked_at timestamptz,
  updated_at timestamptz not null default now(),
  connection_hash text unique check (connection_hash ~ '^[0-9a-f]{64}$'),
  connection_expires_at timestamptz,
  connected_at timestamptz,
  foreign key (workspace_id, form_id) references public.workspace_quote_forms(workspace_id, id) on delete cascade
);

create index workspace_website_integrations_form on public.workspace_website_integrations(workspace_id, form_id, updated_at desc);
alter table public.workspace_website_integrations enable row level security;
revoke all on public.workspace_website_integrations from public, anon, authenticated;
grant select, insert, update, delete on public.workspace_website_integrations to service_role;

create table public.workspace_website_scan_budget (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  window_start timestamptz not null,
  requests integer not null check (requests between 1 and 6)
);

alter table public.workspace_website_scan_budget enable row level security;
revoke all on public.workspace_website_scan_budget from public, anon, authenticated;
grant select, insert, update on public.workspace_website_scan_budget to service_role;

create function public.take_website_scan(p_workspace_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.workspace_website_scan_budget as budget (workspace_id, window_start, requests)
  values (p_workspace_id, now(), 1)
  on conflict (workspace_id) do update set
    window_start = case when budget.window_start <= now() - interval '1 minute' then now() else budget.window_start end,
    requests = case when budget.window_start <= now() - interval '1 minute' then 1 else budget.requests + 1 end
  where budget.window_start <= now() - interval '1 minute' or budget.requests < 6;
  return found;
end;
$$;
revoke execute on function public.take_website_scan(uuid) from public, anon, authenticated;
grant execute on function public.take_website_scan(uuid) to service_role;
