-- Require a city on every project and make expected-revision checks mandatory
-- for application writes by removing direct UPDATE access.

alter table public.projects
  alter column city set not null;

alter table public.projects
  add constraint projects_city_not_blank check (length(btrim(city)) > 0);

drop policy projects_update_own on public.projects;
drop policy project_visits_update_own on public.project_visits;

revoke update on table public.projects, public.project_visits from authenticated;
revoke update (name, client, city, base_date) on public.projects from authenticated;
revoke update (
  name, space, width, length, wall_height, plumbing, floor, lighting, photo_name
) on public.project_visits from authenticated;

-- These narrow SECURITY DEFINER functions are required because callers must
-- not have direct UPDATE grants that could bypass the expected_revision check.
-- They are deliberately exposed for RPC, callable only by authenticated, use
-- a fixed empty search_path, reject a missing auth.uid(), and scope every row
-- lookup/update to that uid. Never add caller-controlled ownership parameters.
create or replace function public.save_project_draft(
  p_project_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_client text,
  p_city text,
  p_base_date date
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
       and v_project.base_date is not distinct from p_base_date then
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
         base_date = p_base_date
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

create or replace function public.save_project_visit_draft(
  p_visit_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_space text,
  p_width text,
  p_length text,
  p_wall_height text,
  p_plumbing text,
  p_floor text,
  p_lighting text,
  p_photo_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_visit public.project_visits;
begin
  if v_actor is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  if p_expected_revision is null or p_expected_revision < 1
     or p_name is null or length(btrim(p_name)) = 0 then
    return jsonb_build_object('status', 'validation_error');
  end if;

  select visit.*
    into v_visit
    from public.project_visits as visit
   where visit.id = p_visit_id
     and visit.owner_id = v_actor
   for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_visit.revision <> p_expected_revision then
    if v_visit.name is not distinct from p_name
       and v_visit.space is not distinct from p_space
       and v_visit.width is not distinct from p_width
       and v_visit.length is not distinct from p_length
       and v_visit.wall_height is not distinct from p_wall_height
       and v_visit.plumbing is not distinct from p_plumbing
       and v_visit.floor is not distinct from p_floor
       and v_visit.lighting is not distinct from p_lighting
       and v_visit.photo_name is not distinct from p_photo_name then
      return jsonb_build_object(
        'status', 'replayed',
        'revision', v_visit.revision,
        'record', to_jsonb(v_visit)
      );
    end if;

    return jsonb_build_object(
      'status', 'revision_conflict',
      'current_revision', v_visit.revision
    );
  end if;

  update public.project_visits as visit
     set name = p_name,
         space = p_space,
         width = p_width,
         length = p_length,
         wall_height = p_wall_height,
         plumbing = p_plumbing,
         floor = p_floor,
         lighting = p_lighting,
         photo_name = p_photo_name
   where visit.id = p_visit_id
     and visit.owner_id = v_actor
     and visit.revision = p_expected_revision
   returning visit.* into v_visit;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object(
    'status', 'updated',
    'revision', v_visit.revision,
    'record', to_jsonb(v_visit)
  );
end;
$$;

revoke all on function public.save_project_draft(uuid, bigint, text, text, text, date)
  from public, anon, authenticated;
revoke all on function public.save_project_visit_draft(
  uuid, bigint, text, text, text, text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.save_project_draft(uuid, bigint, text, text, text, date)
  to authenticated;
grant execute on function public.save_project_visit_draft(
  uuid, bigint, text, text, text, text, text, text, text, text, text
) to authenticated;
