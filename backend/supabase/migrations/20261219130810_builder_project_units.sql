-- Obra gris: después de la constructora y su proyecto se elige el metraje disponible.
-- Cada metraje guarda el plano oficial publicado por la constructora (imagen privada en Storage)
-- y cada proyecto su grupo de planos (proyectos con planos iguales o muy similares).
-- Los datos se cargan aparte: son comerciales y no viven en el repositorio.

alter table public.builder_projects
  add column plan_group smallint check (plan_group is null or plan_group between 1 and 99);

create table public.builder_project_units (
  id uuid primary key default gen_random_uuid(),
  builder_project_id uuid not null references public.builder_projects(id) on delete restrict,
  area_m2 numeric(6,2) not null check (area_m2 > 0 and area_m2 < 1000),
  plan_path text check (plan_path is null or plan_path ~ '^[0-9a-f-]{36}\.(webp|jpg|png)$'),
  plan_label text check (plan_label is null or length(btrim(plan_label)) between 1 and 160),
  plan_source_url text check (plan_source_url is null or plan_source_url ~ '^https://'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint builder_project_units_id_project_key unique (id, builder_project_id)
);
create unique index builder_project_units_area_key on public.builder_project_units (builder_project_id, area_m2);

alter table public.builder_project_units enable row level security;
revoke all on public.builder_project_units from public, anon, authenticated;
grant select on public.builder_project_units to authenticated;
create policy builder_project_units_read_team on public.builder_project_units for select to authenticated
  using (active and public.current_user_role() is not null
         and exists (select 1 from public.builder_projects bp join public.builders b on b.id = bp.builder_id
                      where bp.id = builder_project_id and bp.active and b.active));

-- Todo proyecto de Obra gris guarda el metraje elegido, siempre del mismo proyecto de la constructora.
alter table public.projects
  add column builder_unit_id uuid,
  add constraint projects_builder_unit_fkey foreign key (builder_unit_id, builder_project_id)
    references public.builder_project_units (id, builder_project_id) on delete restrict,
  drop constraint projects_obra_gris_scope_check,
  add constraint projects_obra_gris_scope_check check (
    (project_type = 'obra_gris' and builder_id is not null and builder_project_id is not null and builder_unit_id is not null)
    or (project_type = 'remodelacion' and builder_id is null and builder_project_id is null and builder_unit_id is null)
  );
create index projects_builder_unit_idx on public.projects (builder_unit_id);
grant insert (builder_unit_id) on public.projects to authenticated;

-- Planos: bucket privado de solo imágenes; lo lee cualquier miembro del equipo.
do $$ begin
 if pg_catalog.to_regclass('storage.buckets') is not null then
  execute 'insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values (''builder-plans'',''builder-plans'',false,10485760,array[''image/webp'',''image/jpeg'',''image/png''])
    on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array[''image/webp'',''image/jpeg'',''image/png'']';
  execute 'create policy builder_plans_read_team on storage.objects for select to authenticated
    using (bucket_id = ''builder-plans'' and public.current_user_role() is not null)';
 end if;
end $$;

-- La variante de diez argumentos ya no puede dejar Obra gris sin metraje: solo Remodelación.
create or replace function public.save_project_draft(
  p_project_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_client text,
  p_city text,
  p_base_date date,
  p_execution_date date,
  p_project_type text,
  p_builder_id uuid,
  p_builder_project_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_project_type is distinct from 'remodelacion' or p_builder_id is not null or p_builder_project_id is not null then
    if auth.uid() is null or public.current_user_role() is null then
      return jsonb_build_object('status', 'unauthenticated');
    end if;
    return jsonb_build_object('status', 'validation_error');
  end if;
  return public.save_project_draft(p_project_id, p_expected_revision, p_name, p_client, p_city,
    p_base_date, p_execution_date, p_project_type, null::uuid, null::uuid, null::uuid);
end;
$$;

-- La variante de ocho argumentos delega en la de once.
create or replace function public.save_project_draft(
  p_project_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_client text,
  p_city text,
  p_base_date date,
  p_execution_date date,
  p_project_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_project_type is distinct from 'remodelacion' then
    if auth.uid() is null or public.current_user_role() is null then
      return jsonb_build_object('status', 'unauthenticated');
    end if;
    return jsonb_build_object('status', 'validation_error');
  end if;
  return public.save_project_draft(p_project_id, p_expected_revision, p_name, p_client, p_city,
    p_base_date, p_execution_date, p_project_type, null::uuid, null::uuid, null::uuid);
end;
$$;

create function public.save_project_draft(
  p_project_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_client text,
  p_city text,
  p_base_date date,
  p_execution_date date,
  p_project_type text,
  p_builder_id uuid,
  p_builder_project_id uuid,
  p_builder_unit_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_project public.projects;
begin
  if v_actor is null or public.current_user_role() is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  if p_expected_revision is null or p_expected_revision < 1
     or p_name is null or length(btrim(p_name)) = 0
     or p_client is null or length(btrim(p_client)) = 0
     or p_city is null or length(btrim(p_city)) = 0
     or p_base_date is null
     or not (
       (p_project_type = 'remodelacion' and p_builder_id is null and p_builder_project_id is null and p_builder_unit_id is null)
       or (p_project_type = 'obra_gris' and exists (
             select 1
               from public.builder_project_units as u
               join public.builder_projects as bp on bp.id = u.builder_project_id
               join public.builders as b on b.id = bp.builder_id
              where u.id = p_builder_unit_id
                and bp.id = p_builder_project_id
                and bp.builder_id = p_builder_id
                and u.active and bp.active and b.active))
     ) then
    return jsonb_build_object('status', 'validation_error');
  end if;

  select project.*
    into v_project
    from public.projects as project
   where project.id = p_project_id
     and project.owner_id = v_actor
   for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_project.revision <> p_expected_revision then
    if v_project.name is not distinct from p_name
       and v_project.client is not distinct from p_client
       and v_project.city is not distinct from p_city
       and v_project.base_date is not distinct from p_base_date
       and v_project.execution_date is not distinct from coalesce(p_execution_date, v_project.execution_date)
       and v_project.project_type is not distinct from p_project_type
       and v_project.builder_id is not distinct from p_builder_id
       and v_project.builder_project_id is not distinct from p_builder_project_id
       and v_project.builder_unit_id is not distinct from p_builder_unit_id then
      return jsonb_build_object(
        'status', 'replayed',
        'revision', v_project.revision,
        'record', to_jsonb(v_project)
      );
    end if;

    return jsonb_build_object(
      'status', 'revision_conflict',
      'current_revision', v_project.revision
    );
  end if;

  update public.projects as project
     set name = p_name,
         client = p_client,
         city = p_city,
         base_date = p_base_date,
         execution_date = coalesce(p_execution_date, v_project.execution_date),
         project_type = p_project_type,
         builder_id = p_builder_id,
         builder_project_id = p_builder_project_id,
         builder_unit_id = p_builder_unit_id
   where project.id = p_project_id
     and project.owner_id = v_actor
     and project.revision = p_expected_revision
   returning project.* into v_project;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object(
    'status', 'updated',
    'revision', v_project.revision,
    'record', to_jsonb(v_project)
  );
end;
$$;

revoke all on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text) from public, anon, authenticated;
grant execute on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text) to authenticated;
revoke all on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text,uuid,uuid) to authenticated;
revoke all on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.save_project_draft(uuid,bigint,text,text,text,date,date,text,uuid,uuid,uuid) to authenticated;
