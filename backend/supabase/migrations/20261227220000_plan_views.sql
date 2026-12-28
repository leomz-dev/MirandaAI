-- Puntos de vista de cada zona en obra gris, levantados a partir del plano oficial del metraje.
-- Sirven de imagen de partida para el render cuando no hay una foto del espacio.
-- Las vistas se cargan aparte: son comerciales y no viven en el repositorio.
create table public.builder_plan_views (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.builder_project_units(id) on delete cascade,
  -- Por nombre: al editar las zonas de un metraje se reemplazan todas y cambia su id.
  zone_label text not null check (length(btrim(zone_label)) between 1 and 60),
  -- Plano del que salió la vista: si el metraje cambia de plano, deja de ofrecerse.
  plan_path text not null check (plan_path ~ '^[0-9a-f-]{36}\.(webp|jpg|png)$'),
  storage_key text not null unique check (storage_key ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  -- Lo que se alcanza a ver, para proponer la vista que muestra lo elegido.
  shows text[] not null default '{}'
    check (shows <@ array['meson','lavadero','lavamanos','sanitario','ducha','ventana','balcon','puerta']),
  sort smallint not null default 0 check (sort between 0 and 9),
  created_at timestamptz not null default now()
);
create unique index builder_plan_views_zone_key on public.builder_plan_views (unit_id, lower(btrim(zone_label)), sort);

alter table public.builder_plan_views enable row level security;
revoke all on public.builder_plan_views from public, anon, authenticated;
grant select on public.builder_plan_views to authenticated;
grant select, insert, delete on public.builder_plan_views to service_role;
create policy builder_plan_views_read_team on public.builder_plan_views for select to authenticated
  using (public.current_user_role() is not null);

do $$ begin
 if pg_catalog.to_regclass('storage.buckets') is not null then
  execute 'insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values (''builder-views'',''builder-views'',false,5242880,array[''image/jpeg''])
    on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array[''image/jpeg'']';
  execute 'create policy builder_views_read_team on storage.objects for select to authenticated
    using (bucket_id = ''builder-views'' and public.current_user_role() is not null)';
 end if;
end $$;
