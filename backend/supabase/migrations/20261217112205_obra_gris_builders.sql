-- Corrección de la reunión del 2026-12-16: solo hay dos tipos de proyecto.
-- Remodelación conserva el recorrido actual. Obra gris pide la constructora y,
-- después, uno de los proyectos de esa constructora.
-- Las listas se cargan aparte: son datos comerciales y no viven en el repositorio.

create table public.builders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index builders_name_key on public.builders (lower(btrim(name)));

create table public.builder_projects (
  id uuid primary key default gen_random_uuid(),
  builder_id uuid not null references public.builders(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  city text check (city is null or length(btrim(city)) between 1 and 80),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint builder_projects_id_builder_key unique (id, builder_id)
);
create unique index builder_projects_name_key on public.builder_projects (builder_id, lower(btrim(name)));

alter table public.builders enable row level security;
alter table public.builder_projects enable row level security;
revoke all on public.builders, public.builder_projects from public, anon, authenticated;
grant select on public.builders, public.builder_projects to authenticated;
create policy builders_read_team on public.builders for select to authenticated
  using (active and public.current_user_role() is not null);
create policy builder_projects_read_team on public.builder_projects for select to authenticated
  using (active and public.current_user_role() is not null
         and exists (select 1 from public.builders b where b.id = builder_id and b.active));

-- Los proyectos marcados con otro tipo antes de esta corrección no tienen constructora:
-- pasan a Remodelación (autorizado el 2026-12-17) y pueden volver a Obra gris desde la app.
update public.projects set project_type = 'remodelacion' where project_type <> 'remodelacion';
alter table public.projects drop constraint projects_project_type_check;
alter table public.projects
  add constraint projects_project_type_check check (project_type in ('remodelacion', 'obra_gris')),
  add column builder_id uuid,
  add column builder_project_id uuid,
  add constraint projects_builder_project_fkey foreign key (builder_project_id, builder_id)
    references public.builder_projects (id, builder_id) on delete restrict,
  add constraint projects_obra_gris_scope_check check (
    (project_type = 'obra_gris' and builder_id is not null and builder_project_id is not null)
    or (project_type = 'remodelacion' and builder_id is null and builder_project_id is null)
  );
create index projects_builder_project_idx on public.projects (builder_project_id);
grant insert (builder_id, builder_project_id) on public.projects to authenticated;

-- La variante de ocho argumentos queda solo para Remodelación y limpia el vínculo.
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
    p_base_date, p_execution_date, p_project_type, null::uuid, null::uuid);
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
  p_builder_project_id uuid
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
       (p_project_type = 'remodelacion' and p_builder_id is null and p_builder_project_id is null)
       or (p_project_type = 'obra_gris' and exists (
             select 1
               from public.builder_projects as bp
               join public.builders as b on b.id = bp.builder_id
              where bp.id = p_builder_project_id
                and bp.builder_id = p_builder_id
                and bp.active and b.active))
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
       and v_project.builder_project_id is not distinct from p_builder_project_id then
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
         builder_project_id = p_builder_project_id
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
