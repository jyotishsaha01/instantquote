-- The v1 maximum is stored in hundredths. Avoid activating it under a different
-- minor-unit scale, including during a concurrent workspace currency change.
alter table public.workspace_quote_versions
  add constraint quote_version_automatic_limit_precision check (
    currency not in ('JPY', 'KWD')
    or (configuration #>> '{pricingModel,version}') is not distinct from '2'
    or (configuration #>> '{automaticIssuance,maxTotalCents}') is null
  );
