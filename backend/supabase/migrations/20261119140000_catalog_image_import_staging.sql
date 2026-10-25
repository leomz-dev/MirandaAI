-- Private ingestion only: no catalog publication, prices, jobs or render access.
create table public.catalog_image_import_staging (
 id uuid primary key default gen_random_uuid(),
 source_file_id text not null,
 source_filename text not null,
 sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
 size_bytes bigint not null check (size_bytes between 1 and 12582912),
 bucket_id text not null check (bucket_id='catalog-reference-staging'),
 storage_key text not null unique,
 source_rows smallint[] not null,
 match_status text not null check (match_status in ('matched','ambiguous')),
 duplicate_content boolean not null,
 imported_at timestamptz not null default now(),
 unique(source_file_id,sha256)
);
alter table public.catalog_image_import_staging enable row level security;
revoke all on public.catalog_image_import_staging from public,anon,authenticated;
grant select,insert on public.catalog_image_import_staging to service_role;
