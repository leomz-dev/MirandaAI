-- Obra gris sin medidas por espacio: el plano oficial de cada metraje se divide en zonas
-- (cocina, sala, baños, alcobas, labores) que un administrador marca una sola vez, y el
-- precio de los acabados se cierra por metraje del apartamento.

-- Zonas del plano. Los puntos son coordenadas relativas a la imagen (0 a 1), así no
-- dependen del tamaño con que se muestre el plano.
create table public.builder_plan_zones (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.builder_project_units(id) on delete cascade,
  space text not null check (space in ('Cocina','Baño','Sala','Comedor','Habitación','Zona de Labores')),
  label text not null check (length(btrim(label)) between 1 and 60),
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 3 and 40),
  sort smallint not null default 0 check (sort between 0 and 99),
  updated_at timestamptz not null default now()
);
create unique index builder_plan_zones_label_key on public.builder_plan_zones (unit_id, lower(btrim(label)));

alter table public.builder_plan_zones enable row level security;
revoke all on public.builder_plan_zones from public, anon, authenticated;
grant select on public.builder_plan_zones to authenticated;
create policy builder_plan_zones_read_team on public.builder_plan_zones for select to authenticated
  using (public.current_user_role() is not null);

-- Solo un administrador reemplaza las zonas de un metraje, todas a la vez.
create function public.save_plan_zones(p_unit_id uuid, p_zones jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_zone jsonb;
  v_point jsonb;
  v_count int := 0;
begin
  if auth.uid() is null or public.current_user_role() is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;
  if public.current_user_role() <> 'administrador' then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if not exists (select 1 from public.builder_project_units where id = p_unit_id)
     or p_zones is null or jsonb_typeof(p_zones) <> 'array' or jsonb_array_length(p_zones) > 30 then
    return jsonb_build_object('status', 'validation_error');
  end if;
  for v_zone in select value from jsonb_array_elements(p_zones) loop
    if jsonb_typeof(v_zone) <> 'object'
       or jsonb_typeof(v_zone->'label') <> 'string' or length(btrim(v_zone->>'label')) not between 1 and 60
       or coalesce(v_zone->>'space', '') not in ('Cocina','Baño','Sala','Comedor','Habitación','Zona de Labores')
       or jsonb_typeof(v_zone->'points') <> 'array'
       or jsonb_array_length(v_zone->'points') not between 3 and 40 then
      return jsonb_build_object('status', 'validation_error');
    end if;
    for v_point in select value from jsonb_array_elements(v_zone->'points') loop
      if jsonb_typeof(v_point) <> 'array' or jsonb_array_length(v_point) <> 2
         or jsonb_typeof(v_point->0) <> 'number' or jsonb_typeof(v_point->1) <> 'number'
         or (v_point->>0)::numeric not between 0 and 1 or (v_point->>1)::numeric not between 0 and 1 then
        return jsonb_build_object('status', 'validation_error');
      end if;
    end loop;
  end loop;
  if (select count(distinct lower(btrim(value->>'label'))) from jsonb_array_elements(p_zones)) <> jsonb_array_length(p_zones) then
    return jsonb_build_object('status', 'duplicate_label');
  end if;

  delete from public.builder_plan_zones where unit_id = p_unit_id;
  insert into public.builder_plan_zones (unit_id, space, label, points, sort)
  select p_unit_id, z.value->>'space', btrim(z.value->>'label'), z.value->'points', (z.ordinality - 1)::smallint
    from jsonb_array_elements(p_zones) with ordinality as z;
  get diagnostics v_count = row_count;
  return jsonb_build_object('status', 'saved', 'count', v_count);
end;
$$;
revoke all on function public.save_plan_zones(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_plan_zones(uuid, jsonb) to authenticated;

-- Precio cerrado por metraje: un valor por ítem y acabado para todo el apartamento.
-- Los valores están en revisión comercial; la tabla queda vacía hasta recibirlos.
create table public.obra_gris_area_prices (
  id uuid primary key default gen_random_uuid(),
  area_m2 numeric(6,2) not null check (area_m2 > 0 and area_m2 < 1000),
  item text not null check (item in ('piso','muros','pintura','cielo_raso')),
  finish text not null check (finish ~ '^[a-z0-9_]{1,40}$'),
  city text not null check (length(btrim(city)) between 1 and 80),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'COP' check (currency = 'COP'),
  valid_from date not null,
  valid_until date,
  status text not null default 'draft' check (status in ('draft','published','retired')),
  created_at timestamptz not null default now(),
  check (valid_until is null or valid_until > valid_from)
);
create index obra_gris_area_prices_lookup_idx on public.obra_gris_area_prices (area_m2, city, item, finish, valid_from);

alter table public.obra_gris_area_prices enable row level security;
revoke all on public.obra_gris_area_prices from public, anon, authenticated;
grant select on public.obra_gris_area_prices to authenticated;
create policy obra_gris_area_prices_read_team on public.obra_gris_area_prices for select to authenticated
  using (status = 'published' and public.current_user_role() is not null);
