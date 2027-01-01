-- Proyectos de obra gris administrados desde la aplicación: se crean, se revisan y se publican sin tocar la base.
-- `active` sigue siendo «se ofrece en Nuevo proyecto». Sin publicar nunca, un metraje está en revisión y solo lo
-- ven los administradores; publicado alguna vez y sin `active`, está retirado y lo conservan los proyectos que lo usan.
alter table public.builder_project_units
  add column published_at timestamptz,
  -- Reconoce un reintento: si se pierde la respuesta, la creación se repite.
  add column request_id uuid unique,
  add column created_by uuid references auth.users(id) on delete set null;
update public.builder_project_units set published_at = created_at;

-- Cada zona recuerda sobre qué plano se marcó: con otro plano quedarían corridas.
alter table public.builder_plan_zones add column plan_path text;
update public.builder_plan_zones z set plan_path = u.plan_path
  from public.builder_project_units u where u.id = z.unit_id;

alter policy builders_read_team on public.builders
  using ((active and public.current_user_role() is not null) or public.current_user_role() = 'administrador');
alter policy builder_projects_read_team on public.builder_projects
  using (public.current_user_role() = 'administrador' or (active and public.current_user_role() is not null
    and exists (select 1 from public.builders b where b.id = builder_id and b.active)));
alter policy builder_project_units_read_team on public.builder_project_units
  using (public.current_user_role() = 'administrador' or (public.current_user_role() is not null
    and (active or published_at is not null)
    and exists (select 1 from public.builder_projects bp join public.builders b on b.id = bp.builder_id
      where bp.id = builder_project_id and bp.active and b.active)));
alter policy builder_plan_zones_read_team on public.builder_plan_zones
  using (exists (select 1 from public.builder_project_units u
    where u.id = unit_id and u.plan_path is not distinct from builder_plan_zones.plan_path));

grant select, insert, update, delete on public.builders, public.builder_projects, public.builder_project_units to service_role;
grant select on public.builder_plan_zones to service_role;

-- «constructora alamo» y «Constructora  Álamo» son la misma.
create function public.builder_name_key(p_name text)
returns text language sql immutable security invoker set search_path = '' as $$
  select pg_catalog.lower(pg_catalog.translate(
    pg_catalog.regexp_replace(pg_catalog.btrim(p_name), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúü', 'AEIOUUñaeiouu'))
$$;

-- Un metraje, o todos, como los ve quien los administra.
create function public.builder_unit_data(p_unit_id uuid default null)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', u.id,
    'version', pg_catalog.md5(pg_catalog.jsonb_build_array(b.name, p.name, u.area_m2, u.plan_path, u.plan_label)::text),
    'state', case when u.active then 'published' when u.published_at is null then 'review' else 'retired' end,
    'builder', b.name, 'project', p.name, 'project_id', p.id, 'area_m2', u.area_m2,
    'plan_path', u.plan_path, 'plan_label', u.plan_label,
    'zones', (select count(*) from public.builder_plan_zones z where z.unit_id = u.id and z.plan_path is not distinct from u.plan_path),
    'projects', (select count(*) from public.projects c where c.builder_unit_id = u.id),
    -- Ciudades con algún precio de este metraje que no haya vencido.
    'priced_cities', (select coalesce(pg_catalog.jsonb_agg(distinct a.city), '[]'::jsonb) from public.obra_gris_area_prices a
      where a.area_m2 = u.area_m2 and a.status = 'published' and (a.valid_until is null or a.valid_until > current_date)))
  from public.builder_project_units u
  join public.builder_projects p on p.id = u.builder_project_id
  join public.builders b on b.id = p.builder_id
  where p_unit_id is null or u.id = p_unit_id
  order by public.builder_name_key(b.name), public.builder_name_key(p.name), u.area_m2
$$;

create function public.get_builder_units(p_actor_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  return pg_catalog.jsonb_build_object('status','ok',
    'units', (select coalesce(pg_catalog.jsonb_agg(d), '[]'::jsonb) from public.builder_unit_data() d));
end $$;

create function public.valid_builder_unit(p_builder text, p_project text, p_area_m2 numeric, p_plan_path text, p_plan_label text)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select coalesce(pg_catalog.length(pg_catalog.btrim(p_builder)) between 1 and 160
    and pg_catalog.length(pg_catalog.btrim(p_project)) between 1 and 160
    and p_area_m2 > 0 and p_area_m2 < 1000 and p_area_m2 = pg_catalog.round(p_area_m2, 2), false)
    and (p_plan_path is null or p_plan_path ~ '^[0-9a-f-]{36}\.(webp|jpg|png)$')
    and (p_plan_label is null or pg_catalog.length(pg_catalog.btrim(p_plan_label)) between 1 and 160)
$$;

-- Nace en revisión. Si la constructora o el proyecto ya existen, se usan.
create function public.create_builder_unit(
  p_actor_id uuid, p_request_id uuid, p_builder text, p_project text, p_area_m2 numeric, p_plan_path text, p_plan_label text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_unit uuid; v_builder uuid; v_project uuid;
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  if p_request_id is null or not public.valid_builder_unit(p_builder, p_project, p_area_m2, p_plan_path, p_plan_label) then
    return pg_catalog.jsonb_build_object('status','invalid_unit');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('builder_units', 0));
  select id into v_unit from public.builder_project_units where request_id = p_request_id and created_by = p_actor_id;
  if v_unit is null then
    select id into v_builder from public.builders
      where public.builder_name_key(name) = public.builder_name_key(p_builder) order by active desc, created_at limit 1;
    select id into v_project from public.builder_projects
      where builder_id = v_builder and public.builder_name_key(name) = public.builder_name_key(p_project) order by active desc, created_at limit 1;
    if exists (select 1 from public.builder_project_units where builder_project_id = v_project and area_m2 = p_area_m2) then
      return pg_catalog.jsonb_build_object('status','unit_exists');
    end if;
    -- Lo nuevo no lo ve el equipo hasta publicar.
    if v_builder is null then
      insert into public.builders(name, active) values (pg_catalog.btrim(p_builder), false) returning id into v_builder;
    end if;
    if v_project is null then
      insert into public.builder_projects(builder_id, name, active) values (v_builder, pg_catalog.btrim(p_project), false) returning id into v_project;
    end if;
    insert into public.builder_project_units(builder_project_id, area_m2, plan_path, plan_label, active, request_id, created_by)
      values (v_project, p_area_m2, p_plan_path, pg_catalog.btrim(p_plan_label), false, p_request_id, p_actor_id) returning id into v_unit;
  end if;
  return pg_catalog.jsonb_build_object('status','ok', 'unit', (select d from public.builder_unit_data(v_unit) d));
end $$;

-- Corrige la ficha. El nombre de la constructora o del proyecto cambia en todos sus metrajes. Sin plano nuevo, sigue el que tenía.
create function public.update_builder_unit(
  p_actor_id uuid, p_unit_id uuid, p_expected_version text, p_builder text, p_project text, p_area_m2 numeric, p_plan_path text, p_plan_label text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb; v_unit public.builder_project_units; v_builder uuid;
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  if not public.valid_builder_unit(p_builder, p_project, p_area_m2, p_plan_path, p_plan_label) then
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
  if exists (select 1 from public.builders where id <> v_builder and public.builder_name_key(name) = public.builder_name_key(p_builder))
    or exists (select 1 from public.builder_projects where builder_id = v_builder and id <> v_unit.builder_project_id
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

  update public.builders set name = pg_catalog.btrim(p_builder) where id = v_builder and name <> pg_catalog.btrim(p_builder);
  update public.builder_projects set name = pg_catalog.btrim(p_project) where id = v_unit.builder_project_id and name <> pg_catalog.btrim(p_project);
  update public.builder_project_units set area_m2 = p_area_m2, plan_label = pg_catalog.btrim(p_plan_label),
    plan_path = coalesce(p_plan_path, plan_path),
    plan_source_url = case when p_plan_path is null then plan_source_url end
  where id = p_unit_id;
  return pg_catalog.jsonb_build_object('status','ok', 'unit', (select d from public.builder_unit_data(p_unit_id) d));
end $$;

-- Publicar, retirar o eliminar. Solo se elimina lo que nunca se publicó.
create function public.set_builder_unit_state(p_actor_id uuid, p_unit_id uuid, p_action text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb; v_state text; v_project uuid; v_builder uuid;
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('builder_units', 0));
  select d into v_current from public.builder_unit_data(p_unit_id) d;
  if p_unit_id is null or v_current is null then return pg_catalog.jsonb_build_object('status','not_found'); end if;
  v_state := v_current->>'state';
  v_project := (v_current->>'project_id')::uuid;
  select builder_id into v_builder from public.builder_projects where id = v_project;

  if p_action = 'publish' then
    if v_state = 'review' and (v_current->>'plan_path' is null or (v_current->>'zones')::int = 0) then
      return pg_catalog.jsonb_build_object('status','not_ready');
    end if;
    update public.builder_project_units set active = true, published_at = coalesce(published_at, pg_catalog.now()) where id = p_unit_id;
    update public.builder_projects set active = true where id = v_project and not active;
    update public.builders set active = true where id = v_builder and not active;
  elsif p_action = 'retire' and v_state <> 'review' then
    update public.builder_project_units set active = false, published_at = coalesce(published_at, pg_catalog.now()) where id = p_unit_id;
  elsif p_action = 'discard' and v_state = 'review' and (v_current->>'projects')::int = 0 then
    delete from public.builder_project_units where id = p_unit_id;
    delete from public.builder_projects p where p.id = v_project
      and not exists (select 1 from public.builder_project_units u where u.builder_project_id = p.id);
    delete from public.builders b where b.id = v_builder
      and not exists (select 1 from public.builder_projects p where p.builder_id = b.id);
  else
    return pg_catalog.jsonb_build_object('status','invalid_unit');
  end if;
  return pg_catalog.jsonb_build_object('status','ok', 'unit', (select d from public.builder_unit_data(p_unit_id) d));
end $$;

revoke all on function public.builder_name_key(text), public.builder_unit_data(uuid), public.get_builder_units(uuid),
  public.valid_builder_unit(text,text,numeric,text,text), public.create_builder_unit(uuid,uuid,text,text,numeric,text,text),
  public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text), public.set_builder_unit_state(uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.builder_name_key(text), public.builder_unit_data(uuid), public.get_builder_units(uuid),
  public.valid_builder_unit(text,text,numeric,text,text), public.create_builder_unit(uuid,uuid,text,text,numeric,text,text),
  public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text), public.set_builder_unit_state(uuid,uuid,text)
  to service_role;

-- Igual que antes, y además no guarda zonas marcadas sobre un plano que ya se cambió.
drop function public.save_plan_zones(uuid,jsonb);
create function public.save_plan_zones(p_unit_id uuid, p_zones jsonb, p_plan_path text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_zone jsonb;
  v_point jsonb;
  v_count int := 0;
  v_plan text;
begin
  if auth.uid() is null or public.current_user_role() is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;
  if public.current_user_role() <> 'administrador' then
    return jsonb_build_object('status', 'forbidden');
  end if;
  select plan_path into v_plan from public.builder_project_units where id = p_unit_id for update;
  if not found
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

  -- Otro administrador cambió el plano mientras se marcaban sobre el anterior.
  if p_plan_path is not null and p_plan_path is distinct from v_plan then
    return jsonb_build_object('status', 'plan_changed');
  end if;

  delete from public.builder_plan_zones where unit_id = p_unit_id;
  insert into public.builder_plan_zones (unit_id, space, label, points, sort, plan_path)
  select p_unit_id, z.value->>'space', btrim(z.value->>'label'), z.value->'points', (z.ordinality - 1)::smallint, v_plan
    from jsonb_array_elements(p_zones) with ordinality as z;
  get diagnostics v_count = row_count;
  return jsonb_build_object('status', 'saved', 'count', v_count);
end;
$$;
revoke all on function public.save_plan_zones(uuid,jsonb,text) from public, anon;
grant execute on function public.save_plan_zones(uuid,jsonb,text) to authenticated;

-- Igual que antes, salvo que un proyecto puede seguir guardándose con el metraje que ya tenía aunque se haya retirado.
create or replace function public.save_project_draft(
  p_project_id uuid, p_expected_revision bigint, p_name text, p_client text, p_city text, p_base_date date, p_execution_date date,
  p_project_type text, p_builder_id uuid, p_builder_project_id uuid, p_builder_unit_id uuid
) returns jsonb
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
                and ((u.active and bp.active and b.active) or exists (
                  select 1 from public.projects as own
                   where own.id = p_project_id and own.owner_id = v_actor and own.builder_unit_id = u.id))))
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
