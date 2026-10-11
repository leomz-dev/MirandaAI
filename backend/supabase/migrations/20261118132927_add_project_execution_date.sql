-- Approved product decision 2026-11-18: prices use planned execution date.
-- Local only; never backfill an assumed execution date for existing projects.
alter table public.projects add column execution_date date;
grant insert (execution_date) on public.projects to authenticated;
drop function public.save_project_draft(uuid, bigint, text, text, text, date);
create or replace function public.save_project_draft(
  p_project_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_client text,
  p_city text,
  p_base_date date,
  p_execution_date date default null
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
  if v_actor is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  if p_expected_revision is null or p_expected_revision < 1
     or p_name is null or length(btrim(p_name)) = 0
     or p_client is null or length(btrim(p_client)) = 0
     or p_city is null or length(btrim(p_city)) = 0
     or p_base_date is null then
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
       and v_project.execution_date is not distinct from coalesce(p_execution_date, v_project.execution_date) then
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
         execution_date = coalesce(p_execution_date, v_project.execution_date)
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


revoke all on function public.save_project_draft(uuid,bigint,text,text,text,date,date) from public, anon, authenticated;
grant execute on function public.save_project_draft(uuid,bigint,text,text,text,date,date) to authenticated;
