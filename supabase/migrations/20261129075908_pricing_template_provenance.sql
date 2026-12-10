-- Old forms and custom drafts remain compilable. A new policy may explicitly
-- include "custom"; owners cannot turn a custom or foreign template into a
-- verified catalogue template by editing the draft's industry label.
alter table public.workspace_quote_forms add column pricing_origin text not null default 'custom'
  check (pricing_origin ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$');
grant insert (pricing_origin) on public.workspace_quote_forms to service_role;

create or replace function public.create_quote_form(
  p_workspace_id uuid, p_actor_id uuid, p_form_id uuid, p_configuration jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.lock_workspace_quote_editor(p_workspace_id, p_actor_id) then return false; end if;
  insert into public.workspace_quote_forms (workspace_id,id,pricing_origin)
    values (p_workspace_id,p_form_id,coalesce(p_configuration ->> 'industry','custom'));
  insert into public.workspace_quote_drafts (workspace_id,form_id,configuration,revision)
    values (p_workspace_id,p_form_id,p_configuration,1);
  return true;
end;
$$;
