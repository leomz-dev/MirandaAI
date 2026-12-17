-- Decisión de la reunión del 2026-12-16: cada proyecto es Remodelación, Obra gris,
-- Constructora o Proyecto inmobiliario. Los proyectos existentes quedan como
-- Remodelación, que conserva el flujo actual.
alter table public.projects
  add column project_type text not null default 'remodelacion'
  constraint projects_project_type_check
  check (project_type in ('remodelacion', 'obra_gris', 'constructora', 'proyecto_inmobiliario'));
grant insert (project_type) on public.projects to authenticated;

-- La firma anterior de siete argumentos sigue disponible y conserva el tipo.
-- Esta variante explícita lo guarda con la misma comparación de revisión.
create function public.save_project_draft(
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
     or p_project_type is null
     or p_project_type not in ('remodelacion', 'obra_gris', 'constructora', 'proyecto_inmobiliario') then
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
       and v_project.project_type is not distinct from p_project_type then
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
         project_type = p_project_type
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
