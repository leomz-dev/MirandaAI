-- Empty foundation only. No staging import, prices, publication or provider activation.
create extension if not exists btree_gist;
create table public.catalog_products (
 id uuid primary key default gen_random_uuid(),
 sku text not null unique check(length(btrim(sku)) > 0),
 name text not null check(length(btrim(name)) > 0),
 category text not null,
 description text not null default '',
 status text not null default 'draft' check(status in ('draft','published','retired')),
 created_at timestamptz not null default now(),
 search_document tsvector generated always as (to_tsvector('spanish',sku || ' ' || name || ' ' || category || ' ' || description)) stored
);
create index catalog_search_idx on public.catalog_products using gin(search_document) where status='published';
create index catalog_published_id_idx on public.catalog_products(id) where status='published';
create table public.price_versions (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.catalog_products(id),
 city text not null check(length(btrim(city)) > 0),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 unit_amount_minor bigint not null check(unit_amount_minor between 0 and 9007199254740991),
 minor_unit_scale smallint not null check(minor_unit_scale between 0 and 4),
 unit text not null check(length(btrim(unit)) > 0),
 valid_from date not null,
 valid_until date not null check(valid_until > valid_from),
 status text not null default 'draft' check(status in ('draft','published','retired')),
 created_at timestamptz not null default now(),
 exclude using gist (product_id with =, city with =, currency with =, daterange(valid_from,valid_until,'[)') with &&) where (status='published')
);
create index price_lookup_idx on public.price_versions(product_id,city,valid_from) where status='published';
-- Published schedules are immutable. Use bounded periods; corrections need a
-- separately approved supersession workflow, not in-place edits of old tariffs.
create function miranda_private.protect_published_price() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='published' then raise exception 'Published price is immutable' using errcode='23514'; end if;
 if TG_OP='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function miranda_private.protect_published_price() from public,anon,authenticated;
create trigger price_versions_immutable before update or delete on public.price_versions for each row execute function miranda_private.protect_published_price();
create table public.image_assets (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 project_id uuid,
 product_id uuid references public.catalog_products(id),
 role text not null check(role in ('room_photo','product_reference','render_output')),
 storage_key text not null unique,
 sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 mime_type text not null check(mime_type in ('image/jpeg','image/png')),
 size_bytes bigint not null check(size_bytes between 1 and 12582912),
 status text not null default 'pending' check(status in ('pending','verified','approved','rejected')),
 source_file_id text,
 created_at timestamptz not null default now(),
 foreign key(project_id,owner_id) references public.projects(id,owner_id),
 check((role='product_reference' and product_id is not null) or (role in ('room_photo','render_output') and project_id is not null)),
 unique(id,owner_id)
);
create index image_assets_owner_idx on public.image_assets(owner_id,created_at);
create index image_assets_product_idx on public.image_assets(product_id) where status='approved';
create index image_assets_project_idx on public.image_assets(project_id);
alter table public.project_visits add constraint project_visits_identity_key unique(id,project_id,owner_id);
create table public.render_jobs (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 project_id uuid not null,
 room_id uuid not null,
 source_revision bigint not null check(source_revision>0),
 input_fingerprint text not null check(input_fingerprint ~ '^[a-f0-9]{64}$'),
 idempotency_key uuid not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 status text not null default 'queued' check(status in ('queued','processing','succeeded','failed','canceled')),
 attempts integer not null default 0 check(attempts between 0 and 3),
 available_at timestamptz not null default now(),
 lease_until timestamptz,
 created_at timestamptz not null default now(),
 foreign key(project_id,owner_id) references public.projects(id,owner_id),
 foreign key(room_id,project_id,owner_id) references public.project_visits(id,project_id,owner_id),
 unique(owner_id,idempotency_key)
);
create index render_jobs_owner_idx on public.render_jobs(owner_id,created_at desc);
create index render_jobs_project_idx on public.render_jobs(project_id);
create index render_jobs_room_idx on public.render_jobs(room_id);
create index render_jobs_queue_idx on public.render_jobs(available_at,id) where status='queued';
create index render_jobs_lease_idx on public.render_jobs(lease_until) where status='processing';
-- A future enqueue transaction must verify room belongs to project/owner, assets,
-- source revision, published selections and atomic capacity/budget. No INSERT
-- grants, RPC enqueue, worker or provider exists yet: incomplete flows stay closed.
alter table public.catalog_products enable row level security;
alter table public.price_versions enable row level security;
alter table public.image_assets enable row level security;
alter table public.render_jobs enable row level security;
revoke all on public.catalog_products,public.price_versions,public.image_assets,public.render_jobs from public,anon,authenticated;
grant select on public.catalog_products,public.price_versions,public.render_jobs to authenticated;
-- Asset metadata/keys remain private until a dedicated signing endpoint exists.
create policy catalog_read_published on public.catalog_products for select to authenticated using(status='published');
create policy price_read_published on public.price_versions for select to authenticated using(status='published' and exists(select 1 from public.catalog_products p where p.id=product_id and p.status='published'));
create policy render_jobs_read_own on public.render_jobs for select to authenticated using(owner_id=(select auth.uid()));
