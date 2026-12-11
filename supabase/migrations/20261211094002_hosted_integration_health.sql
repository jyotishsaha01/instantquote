alter table public.workspace_quote_forms
  add column hosted_health jsonb
  check (
    hosted_health is null or (
      jsonb_typeof(hosted_health) = 'object'
      and hosted_health ?& array['checks','checked_at']
      and jsonb_typeof(hosted_health->'checks') = 'object'
      and jsonb_typeof(hosted_health->'checked_at') = 'string'
    )
  );

grant update (hosted_health) on public.workspace_quote_forms to service_role;
