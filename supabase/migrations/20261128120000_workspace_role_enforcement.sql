alter table public.workspace_memberships
  drop constraint workspace_memberships_role_check,
  add constraint workspace_memberships_role_check check (role in ('owner', 'admin', 'member'));

drop policy workspace_update_owner on public.workspaces;
create policy workspace_update_manager on public.workspaces for update to authenticated using (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspaces.id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
) with check (
  exists (select 1 from public.workspace_memberships as m
    where m.workspace_id = workspaces.id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
);

-- The trusted image handler can publish a sanitized logo only for a current workspace manager.
revoke all on public.workspaces, public.workspace_memberships from service_role;
grant select (id, logo_path), update (logo_path) on public.workspaces to service_role;
grant select (workspace_id, user_id, role) on public.workspace_memberships to service_role;

create function public.replace_workspace_logo(
  p_workspace_id uuid, p_actor_id uuid, p_previous_path text, p_new_path text
) returns boolean
language sql security invoker set search_path = '' as $$
  with updated as (
    update public.workspaces as w set logo_path = p_new_path
    where w.id = p_workspace_id and w.logo_path is not distinct from p_previous_path
      and exists (select 1 from public.workspace_memberships as m
        where m.workspace_id = w.id and m.user_id = p_actor_id and m.role in ('owner', 'admin'))
    returning 1
  )
  select exists (select 1 from updated);
$$;

revoke all on function public.replace_workspace_logo(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.replace_workspace_logo(uuid, uuid, text, text) to service_role;

-- Only the current logo is downloadable. Listing, signing and direct writes have no policy.
create index workspaces_logo_path_idx on public.workspaces (logo_path) where logo_path is not null;
drop policy workspace_logos_read_member on storage.objects;
create policy workspace_logos_download_member on storage.objects for select to authenticated using (
  bucket_id = 'workspace-logos'
  and (select storage.allow_any_operation(array['object.get_authenticated_info', 'object.get_authenticated']))
  and exists (
    select 1 from public.workspaces as w where w.logo_path = objects.name
  )
);
