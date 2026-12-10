-- The launch allowlist mirrors src/domain/markets.ts. Existing country values are grandfathered.
create function private.check_workspace_launch_market() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  matches_zone boolean;
begin
  if tg_op = 'UPDATE' and new.country_code = old.country_code then
    if new.time_zone = old.time_zone or new.country_code not in ('US', 'GB', 'AU', 'IN', 'AE') then return new; end if;
  end if;
  if tg_op = 'INSERT' and new.country_code = '' then
    -- The original first-workspace RPC had no country argument. Keep its approved
    -- zone/locale defaults for existing clients while rejecting other markets.
    if new.time_zone in ('America/New_York', 'America/Detroit', 'America/Kentucky/Louisville', 'America/Kentucky/Monticello', 'America/Indiana/Indianapolis', 'America/Indiana/Vincennes', 'America/Indiana/Winamac', 'America/Indiana/Marengo', 'America/Indiana/Petersburg', 'America/Indiana/Vevay', 'America/Chicago', 'America/Indiana/Tell_City', 'America/Indiana/Knox', 'America/Menominee', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem', 'America/North_Dakota/Beulah', 'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Juneau', 'America/Sitka', 'America/Metlakatla', 'America/Yakutat', 'America/Nome', 'America/Adak', 'Pacific/Honolulu', 'Europe/London', 'Australia/Lord_Howe', 'Antarctica/Macquarie', 'Australia/Hobart', 'Australia/Melbourne', 'Australia/Sydney', 'Australia/Broken_Hill', 'Australia/Brisbane', 'Australia/Lindeman', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Eucla', 'Asia/Kolkata', 'Asia/Dubai', 'US/Eastern', 'US/Pacific', 'Asia/Calcutta', 'GB', 'GB-Eire')
      or (new.time_zone = 'UTC' and new.locale ~ '-(US|GB|AU|IN|AE)(-|$)') then return new; end if;
  end if;

  matches_zone := case new.country_code
    when 'US' then new.time_zone in ('America/New_York', 'America/Detroit', 'America/Kentucky/Louisville', 'America/Kentucky/Monticello', 'America/Indiana/Indianapolis', 'America/Indiana/Vincennes', 'America/Indiana/Winamac', 'America/Indiana/Marengo', 'America/Indiana/Petersburg', 'America/Indiana/Vevay', 'America/Chicago', 'America/Indiana/Tell_City', 'America/Indiana/Knox', 'America/Menominee', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem', 'America/North_Dakota/Beulah', 'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Juneau', 'America/Sitka', 'America/Metlakatla', 'America/Yakutat', 'America/Nome', 'America/Adak', 'Pacific/Honolulu')
    when 'GB' then new.time_zone in ('Europe/London')
    when 'AU' then new.time_zone in ('Australia/Lord_Howe', 'Antarctica/Macquarie', 'Australia/Hobart', 'Australia/Melbourne', 'Australia/Sydney', 'Australia/Broken_Hill', 'Australia/Brisbane', 'Australia/Lindeman', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Eucla')
    when 'IN' then new.time_zone in ('Asia/Kolkata')
    when 'AE' then new.time_zone in ('Asia/Dubai')
    else false
  end;
  if not matches_zone then
    raise exception 'Select an approved business market and a matching time zone' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_workspace_launch_market() from public, anon, authenticated, service_role;
create trigger check_workspace_launch_market
before insert or update of country_code, time_zone on public.workspaces
for each row execute function private.check_workspace_launch_market();
