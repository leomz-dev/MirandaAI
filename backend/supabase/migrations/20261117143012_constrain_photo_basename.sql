-- `photo_name` is metadata only: allow an empty value for an absent photo,
-- otherwise persist a bounded basename, never a path.
alter table public.project_visits
  add constraint project_visits_photo_name_basename_check
  check (
    photo_name is null
    or photo_name = ''
    or (
      octet_length(photo_name) <= 255
      and photo_name not in ('.', '..')
      and position('/' in photo_name) = 0
      and position(chr(92) in photo_name) = 0
      and photo_name !~ '[[:cntrl:]]'
    )
  );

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
     or p_name is null or length(btrim(p_name)) = 0
     or (
       p_photo_name is not null
       and p_photo_name <> ''
       and (
         octet_length(p_photo_name) > 255
         or p_photo_name in ('.', '..')
         or position('/' in p_photo_name) > 0
         or position(chr(92) in p_photo_name) > 0
         or p_photo_name ~ '[[:cntrl:]]'
       )
     ) then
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

revoke all on function public.save_project_visit_draft(
  uuid, bigint, text, text, text, text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.save_project_visit_draft(
  uuid, bigint, text, text, text, text, text, text, text, text, text
) to authenticated;
