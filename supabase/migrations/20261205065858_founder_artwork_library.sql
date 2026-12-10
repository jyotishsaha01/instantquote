insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('product-artwork','product-artwork',false,2000000,array['image/webp']);

create table public.product_artwork (
  id uuid primary key,
  environment text not null check (environment in ('live','sandbox')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  provenance text not null check (char_length(btrim(provenance)) between 1 and 280),
  actor uuid not null,
  uploaded_at timestamptz not null default clock_timestamp(),
  published_at timestamptz check (published_at is null or environment = 'live')
);
alter table public.product_artwork enable row level security;
revoke all on public.product_artwork from public,anon,authenticated,service_role;
grant select,insert on public.product_artwork to service_role;
grant update(published_at) on public.product_artwork to service_role;

-- Authorization follows the immutable template release. Retiring the catalogue
-- entry leaves its artwork available to previously copied or published forms.
create function private.release_product_artwork() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  artwork text := new.snapshot #>> '{configuration,design,artwork}';
  asset_id uuid;
begin
  if new.kind <> 'template' or not new.active or artwork is null or artwork not like 'studio-%' then return new; end if;
  if artwork !~ ('^studio-' || new.environment || '-[a-f0-9]{32}$') then
    raise exception 'Artwork must belong to the template environment' using errcode = '23514';
  end if;
  asset_id := split_part(artwork,'-',3)::uuid;
  if new.environment = 'live' then
    update public.product_artwork set published_at = coalesce(published_at,statement_timestamp())
      where id = asset_id and environment = 'live';
  else
    perform 1 from public.product_artwork where id = asset_id and environment = 'sandbox';
  end if;
  if not found then raise exception 'Approved template artwork is unavailable' using errcode = '23514'; end if;
  return new;
end;
$$;
revoke all on function private.release_product_artwork() from public,anon,authenticated,service_role;
create trigger release_product_artwork before insert on public.product_configuration_versions
for each row execute function private.release_product_artwork();
