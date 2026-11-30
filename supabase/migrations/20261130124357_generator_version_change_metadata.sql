alter table public.workspace_quote_versions
  add column change_summary text[] not null default '{}' check (cardinality(change_summary) <= 7);

create function private.summarize_generator_publication() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  previous public.workspace_quote_versions%rowtype;
begin
  select * into previous from public.workspace_quote_versions
  where workspace_id = new.workspace_id and form_id = new.form_id and version = new.version - 1;
  if not found then
    new.change_summary := array['First publication'];
    return new;
  end if;

  new.change_summary := array_remove(array[
    case when new.restored_from is not null then 'Restored draft' end,
    case when row(new.configuration->'pricing',new.configuration->'pricingModel',new.currency)
      is distinct from row(previous.configuration->'pricing',previous.configuration->'pricingModel',previous.currency)
      then 'Pricing' end,
    case when new.configuration->'fields' is distinct from previous.configuration->'fields' then 'Customer questions' end,
    case when new.configuration->'conditions' is distinct from previous.configuration->'conditions' then 'Conditions' end,
    case when row(new.branding,new.logo_path,new.cover_path,new.configuration->'design')
      is distinct from row(previous.branding,previous.logo_path,previous.cover_path,previous.configuration->'design')
      then 'Appearance' end,
    case when row(new.configuration->'experience',new.configuration->'title',new.configuration->'fieldRegion',
        new.configuration->'automaticIssuance',new.business_name,new.business_description,new.locale,new.time_zone)
      is distinct from row(previous.configuration->'experience',previous.configuration->'title',previous.configuration->'fieldRegion',
        previous.configuration->'automaticIssuance',previous.business_name,previous.business_description,previous.locale,previous.time_zone)
      then 'Form settings' end
  ], null);
  if cardinality(new.change_summary) = 0 then
    new.change_summary := array['Publication details'];
  end if;
  return new;
end;
$$;
revoke all on function private.summarize_generator_publication() from public,anon,authenticated,service_role;
create trigger summarize_generator_publication before insert on public.workspace_quote_versions
for each row execute function private.summarize_generator_publication();
