-- Precios para cotizar el catálogo en revisión y los trabajos generales.
-- Los valores se cargan aparte: son comerciales y no viven en el repositorio.
-- `is_test` marca los inventados para pruebas: la cotización lo avisa y se pueden retirar sin tocar los reales.
-- Las vigencias son [valid_from, valid_until): el año 2027 completo va de 2027-01-01 a 2028-01-01.

-- Precio a todo costo de una referencia del catálogo en revisión. Se identifica por su fila importada,
-- nunca por el código: hay códigos repetidos que son productos distintos.
create table public.catalog_reference_prices (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  source_row integer not null check (source_row > 0),
  city text not null check (length(btrim(city)) between 1 and 80),
  unit text not null check (unit in ('unit','m2','ml')),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  currency text not null default 'COP' check (currency = 'COP'),
  valid_from date not null,
  valid_until date not null check (valid_until > valid_from),
  status text not null default 'draft' check (status in ('draft','published','retired')),
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  -- Una sola tarifa vigente por referencia y ciudad, igual que en el editor del catálogo.
  constraint catalog_reference_prices_no_overlap exclude using gist (
    batch_id with =, source_row with =, city with =, daterange(valid_from, valid_until, '[)') with &&
  ) where (status = 'published')
);
alter table public.catalog_reference_prices enable row level security;
revoke all on public.catalog_reference_prices from public, anon, authenticated;
-- Solo la lee el servidor, que la entrega junto con el catálogo.
grant select on public.catalog_reference_prices to service_role;

-- Precio por m² de los acabados que no son un producto: estucado de muros y cielo raso.
create table public.finish_prices (
  id uuid primary key default gen_random_uuid(),
  item text not null check (item in ('muros','pintura','cielo_raso')),
  finish text not null check (finish ~ '^[a-z0-9_]{1,40}$'),
  city text not null check (length(btrim(city)) between 1 and 80),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  currency text not null default 'COP' check (currency = 'COP'),
  valid_from date not null,
  valid_until date not null check (valid_until > valid_from),
  status text not null default 'draft' check (status in ('draft','published','retired')),
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  constraint finish_prices_no_overlap exclude using gist (
    item with =, finish with =, city with =, daterange(valid_from, valid_until, '[)') with &&
  ) where (status = 'published')
);
alter table public.finish_prices enable row level security;
revoke all on public.finish_prices from public, anon, authenticated;
grant select on public.finish_prices to authenticated, service_role;
create policy finish_prices_read_team on public.finish_prices for select to authenticated
  using (status = 'published' and public.current_user_role() is not null);

-- Obra gris: misma marca de prueba y una sola tarifa vigente por metraje, trabajo, acabado y ciudad.
alter table public.obra_gris_area_prices
  add column is_test boolean not null default false,
  add constraint obra_gris_area_prices_no_overlap exclude using gist (
    area_m2 with =, item with =, finish with =, city with =, daterange(valid_from, valid_until, '[)') with &&
  ) where (status = 'published');
-- El cotizador lee con la clave del servidor el metraje del apartamento y su precio cerrado.
grant select on public.obra_gris_area_prices, public.builder_project_units to service_role;
