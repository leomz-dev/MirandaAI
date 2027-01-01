-- Corregir la ficha de un metraje puede hacer dos cosas distintas con la constructora, y se dice cuál:
-- corregir su nombre, que cambia en todos sus metrajes, o pasar el proyecto a otra, sin tocar el nombre de ninguna.
drop function public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text);
create function public.update_builder_unit(
  p_actor_id uuid, p_unit_id uuid, p_expected_version text, p_builder text, p_project text, p_area_m2 numeric, p_plan_path text, p_plan_label text,
  p_change_builder boolean default false
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb; v_unit public.builder_project_units; v_builder uuid; v_target uuid;
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  if p_change_builder is null or not public.valid_builder_unit(p_builder, p_project, p_area_m2, p_plan_path, p_plan_label) then
    return pg_catalog.jsonb_build_object('status','invalid_unit');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('builder_units', 0));
  select d into v_current from public.builder_unit_data(p_unit_id) d;
  if p_unit_id is null or v_current is null then return pg_catalog.jsonb_build_object('status','not_found'); end if;
  if v_current->>'version' is distinct from p_expected_version then
    return pg_catalog.jsonb_build_object('status','version_conflict');
  end if;
  select * into v_unit from public.builder_project_units where id = p_unit_id;
  select builder_id into v_builder from public.builder_projects where id = v_unit.builder_project_id;
  v_target := v_builder;
  if p_change_builder then
    v_target := (select id from public.builders
      where public.builder_name_key(name) = public.builder_name_key(p_builder) order by active desc, created_at limit 1);
    -- Los proyectos de clientes guardan su constructora: no se les cambia por detrás.
    if v_target is distinct from v_builder
      and exists (select 1 from public.projects where builder_project_id = v_unit.builder_project_id) then
      return pg_catalog.jsonb_build_object('status','builder_in_use');
    end if;
  elsif exists (select 1 from public.builders where id <> v_builder and public.builder_name_key(name) = public.builder_name_key(p_builder)) then
    return pg_catalog.jsonb_build_object('status','name_exists');
  end if;
  if exists (select 1 from public.builder_projects where builder_id = v_target and id <> v_unit.builder_project_id
      and public.builder_name_key(name) = public.builder_name_key(p_project)) then
    return pg_catalog.jsonb_build_object('status','name_exists');
  end if;
  if p_area_m2 <> v_unit.area_m2 then
    if exists (select 1 from public.builder_project_units where builder_project_id = v_unit.builder_project_id and area_m2 = p_area_m2) then
      return pg_catalog.jsonb_build_object('status','unit_exists');
    end if;
    -- El precio sale del metraje: cambiarlo cambiaría el de los proyectos de clientes que ya lo usan.
    if (v_current->>'projects')::int > 0 then return pg_catalog.jsonb_build_object('status','area_in_use'); end if;
  end if;

  if not p_change_builder then
    update public.builders set name = pg_catalog.btrim(p_builder) where id = v_builder and name <> pg_catalog.btrim(p_builder);
  elsif v_target is null then
    insert into public.builders(name, active) values (pg_catalog.btrim(p_builder), false) returning id into v_target;
  end if;
  update public.builder_projects set name = pg_catalog.btrim(p_project), builder_id = v_target
    where id = v_unit.builder_project_id and (name <> pg_catalog.btrim(p_project) or builder_id <> v_target);
  if v_target <> v_builder then
    -- Lo que el equipo ya veía lo sigue viendo, y una constructora que se queda sin proyectos no se conserva.
    update public.builders b set active = true where b.id = v_target and not b.active
      and exists (select 1 from public.builder_projects p where p.id = v_unit.builder_project_id and p.active);
    delete from public.builders b where b.id = v_builder
      and not exists (select 1 from public.builder_projects p where p.builder_id = b.id);
  end if;
  update public.builder_project_units set area_m2 = p_area_m2, plan_label = pg_catalog.btrim(p_plan_label),
    plan_path = coalesce(p_plan_path, plan_path),
    plan_source_url = case when p_plan_path is null then plan_source_url end
  where id = p_unit_id;
  return pg_catalog.jsonb_build_object('status','ok', 'unit', (select d from public.builder_unit_data(p_unit_id) d));
end $$;

revoke all on function public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text,boolean) from public, anon, authenticated;
grant execute on function public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text,boolean) to service_role;
