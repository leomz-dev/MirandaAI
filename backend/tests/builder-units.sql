-- Proyectos de obra gris administrados desde la aplicación. Datos ficticios; todo se deshace al terminar.
begin;
insert into auth.users(id) values ('19000000-0000-4000-8000-000000000301') on conflict do nothing;
insert into public.user_roles(user_id,role) values ('19000000-0000-4000-8000-000000000301','administrador'),('00000000-0000-4000-8000-000000000001','asesor')
  on conflict (user_id) do update set role = excluded.role;
insert into public.obra_gris_area_prices(area_m2,item,finish,city,amount_minor,valid_from,valid_until,status) values
  (63.5,'piso','ceramica','Cali',1,current_date,current_date + 30,'published'),
  (63.5,'piso','ceramica','Bogotá',1,current_date - 30,current_date,'published'),
  (63.5,'piso','ceramica','Medellín',1,current_date,current_date + 30,'draft');

set local role service_role;
do $$
declare
  admin constant uuid := '19000000-0000-4000-8000-000000000301';
  advisor constant uuid := '00000000-0000-4000-8000-000000000001';
  request constant uuid := '1c000000-0000-4000-8000-000000000301';
  plan_a constant text := '1b000000-0000-4000-8000-000000000301.webp';
  r jsonb; u jsonb; unit uuid; other uuid;
begin
  if public.get_builder_units(advisor)->>'status' <> 'forbidden' then raise exception 'advisor listed the units'; end if;
  if public.create_builder_unit(advisor,request,'Constructora Mar','Faro',63.5,plan_a,null)->>'status' <> 'forbidden' then raise exception 'advisor created a unit'; end if;
  if public.create_builder_unit(admin,request,'  ','Faro',63.5,null,null)->>'status' <> 'invalid_unit'
    or public.create_builder_unit(admin,request,'Constructora Mar','Faro',0,null,null)->>'status' <> 'invalid_unit'
    or public.create_builder_unit(admin,request,'Constructora Mar','Faro',1000,null,null)->>'status' <> 'invalid_unit'
    or public.create_builder_unit(admin,request,'Constructora Mar','Faro',63.5,'../x.webp',null)->>'status' <> 'invalid_unit'
    or public.create_builder_unit(admin,null,'Constructora Mar','Faro',63.5,null,null)->>'status' <> 'invalid_unit' then raise exception 'invalid unit accepted'; end if;
  if exists(select 1 from public.builders where name = 'Constructora Mar') then raise exception 'a refused unit left its builder behind'; end if;

  -- Nace en revisión; repetir la misma solicitud no la duplica.
  r := public.create_builder_unit(admin,request,' Constructora Mar ','Faro',63.5,plan_a,'Tipo A');
  u := r->'unit'; unit := (u->>'id')::uuid;
  if r->>'status' <> 'ok' or u->>'state' <> 'review' or u->>'builder' <> 'Constructora Mar' or (u->>'area_m2')::numeric <> 63.5 or u->>'plan_label' <> 'Tipo A'
    or (u->>'zones')::int <> 0 or (u->>'projects')::int <> 0 then raise exception 'created unit: %',r; end if;
  -- Solo cuentan los precios publicados que siguen vigentes.
  if u->'priced_cities' <> '["Cali"]' then raise exception 'priced cities: %',u; end if;
  -- Sus precios se pueden poner antes de publicarlo.
  if public.get_base_finish_prices(admin,'Cali',63.5)->>'status' <> 'ok'
    or public.get_base_finish_prices(admin,'Cali',998.5)->>'status' <> 'not_found' then raise exception 'prices of a unit in review are out of reach'; end if;
  if public.create_builder_unit(admin,request,'Constructora Mar','Faro',63.5,plan_a,'Tipo A')->'unit'->>'id' <> unit::text then raise exception 'retry duplicated the unit'; end if;
  if public.create_builder_unit(admin,gen_random_uuid(),'CONSTRUCTORA MAR','faro ',63.5,null,null)->>'status' <> 'unit_exists' then raise exception 'same area twice'; end if;
  r := public.create_builder_unit(admin,gen_random_uuid(),'constructora mar','FARO',70,null,null);
  other := (r->'unit'->>'id')::uuid;
  if r->>'status' <> 'ok' or (select count(*) from public.builders where lower(name) = 'constructora mar') <> 1
    or (select count(*) from public.builder_projects where lower(name) = 'faro') <> 1 then raise exception 'builder or project duplicated: %',r; end if;
  -- Ni tildes ni espacios de más abren otra constructora.
  perform public.create_builder_unit(admin,gen_random_uuid(),'Edificar Álamo','Ámbar',40,null,null);
  perform public.create_builder_unit(admin,gen_random_uuid(),'edificar  alamo','ambar',41,null,null);
  if (select count(*) from public.builders where name ilike 'edificar%') <> 1 or (select count(*) from public.builder_projects where name in ('Ámbar','ambar')) <> 1 then raise exception 'accents duplicated a builder'; end if;
  if public.create_builder_unit(admin,gen_random_uuid(),'Constructora Mar','Faro',63.555,null,null)->>'status' <> 'invalid_unit' then raise exception 'area with three decimals accepted'; end if;
  if jsonb_array_length(public.get_builder_units(admin)->'units') <> (select count(*) from public.builder_project_units) then raise exception 'the list misses units'; end if;

  -- Sin plano o sin zonas no se publica.
  if public.set_builder_unit_state(admin,other,'publish')->>'status' <> 'not_ready' or public.set_builder_unit_state(admin,unit,'publish')->>'status' <> 'not_ready' then raise exception 'published without plan or zones'; end if;
  if public.set_builder_unit_state(admin,unit,'retire')->>'status' <> 'invalid_unit' or public.set_builder_unit_state(admin,unit,'otra')->>'status' <> 'invalid_unit' then raise exception 'invalid state change'; end if;
  if public.set_builder_unit_state(advisor,unit,'discard')->>'status' <> 'forbidden' then raise exception 'advisor discarded a unit'; end if;
end $$;
reset role;

-- Un asesor no ve lo que está en revisión; un administrador sí, para ponerle precio.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$ begin
  if exists(select 1 from public.builder_project_units where area_m2 = 63.5) then raise exception 'advisor sees a unit in review'; end if;
  if exists(select 1 from public.builders where name = 'Constructora Mar') or exists(select 1 from public.builder_projects where name = 'Faro') then raise exception 'advisor sees a builder in review'; end if;
end $$;
set local request.jwt.claim.sub = '19000000-0000-4000-8000-000000000301';
do $$
declare unit uuid; r jsonb;
begin
  select id into unit from public.builder_project_units where area_m2 = 63.5;
  if unit is null then raise exception 'administrator cannot see a unit in review'; end if;
  -- Zonas dibujadas sobre un plano que ya no es el del metraje.
  r := public.save_plan_zones(unit,'[{"label":"Sala","space":"Sala","points":[[0,0],[1,0],[1,1]]}]','1b000000-0000-4000-8000-000000000999.webp');
  if r->>'status' <> 'plan_changed' then raise exception 'zones saved over another plan: %',r; end if;
  r := public.save_plan_zones(unit,'[{"label":"Sala","space":"Sala","points":[[0,0],[1,0],[1,1]]}]','1b000000-0000-4000-8000-000000000301.webp');
  if r->>'status' <> 'saved' or (select plan_path from public.builder_plan_zones where unit_id = unit) <> '1b000000-0000-4000-8000-000000000301.webp' then raise exception 'zones without their plan: %',r; end if;
end $$;
reset role;

set local role service_role;
do $$
declare
  admin constant uuid := '19000000-0000-4000-8000-000000000301';
  plan_b constant text := '1b000000-0000-4000-8000-000000000302.webp';
  r jsonb; u jsonb; v text; unit uuid; other uuid;
begin
  select id into unit from public.builder_project_units where area_m2 = 63.5;
  select u2.id into other from public.builder_project_units u2 join public.builder_projects p on p.id = u2.builder_project_id where u2.area_m2 = 70 and p.name = 'Faro';
  r := public.set_builder_unit_state(admin,unit,'publish');
  if r->>'status' <> 'ok' or r->'unit'->>'state' <> 'published' or (r->'unit'->>'zones')::int <> 1 then raise exception 'publish: %',r; end if;
  if public.set_builder_unit_state(admin,unit,'discard')->>'status' <> 'invalid_unit' then raise exception 'published unit discarded'; end if;

  -- Corregir: exige la versión que estaba en pantalla y conserva el plano si no llega otro.
  v := r->'unit'->>'version';
  if public.update_builder_unit(admin,unit,'vieja','Constructora Mar','Faro',63.5,null,null)->>'status' <> 'version_conflict' then raise exception 'stale version accepted'; end if;
  r := public.update_builder_unit(admin,unit,v,'Constructora Marea','Faro Norte',63.5,null,null);
  u := r->'unit';
  if r->>'status' <> 'ok' or u->>'builder' <> 'Constructora Marea' or u->>'project' <> 'Faro Norte' or u->>'plan_path' is null or u->>'plan_label' is not null then raise exception 'update: %',r; end if;
  if (public.get_builder_units(admin)->'units') @> '[{"project":"Faro"}]' then raise exception 'the other unit kept the old name'; end if;
  if public.update_builder_unit(admin,unit,u->>'version','Constructora Marea','Faro Norte',70,null,null)->>'status' <> 'unit_exists' then raise exception 'area collision accepted'; end if;
  perform public.create_builder_unit(admin,gen_random_uuid(),'Constructora Sol','Alba',63.5,null,null);
  if public.update_builder_unit(admin,unit,u->>'version','Constructora Sol','Faro Norte',63.5,null,null)->>'status' <> 'name_exists' then raise exception 'builder name taken'; end if;
  if (public.get_builder_units(admin)->'units') @> jsonb_build_array(jsonb_build_object('id',unit,'version',u->>'version')) is not true then raise exception 'a refused change touched the unit'; end if;

  -- Con otro plano, las zonas dejan de valer hasta marcarlas de nuevo.
  r := public.update_builder_unit(admin,unit,u->>'version','Constructora Marea','Faro Norte',63.5,plan_b,'Tipo B');
  if r->'unit'->>'plan_path' <> plan_b or (r->'unit'->>'zones')::int <> 0 or r->'unit'->>'state' <> 'published' then raise exception 'plan change: %',r; end if;

  -- Eliminar un borrador borra también su proyecto y su constructora si quedaron vacíos.
  r := public.set_builder_unit_state(admin,other,'discard');
  if r->>'status' <> 'ok' or r->'unit' <> 'null' or exists(select 1 from public.builder_project_units where id = other) or not exists(select 1 from public.builder_projects where name = 'Faro Norte') then raise exception 'discard: %',r; end if;
  perform public.set_builder_unit_state(admin,(select u3.id from public.builder_project_units u3 join public.builder_projects p on p.id = u3.builder_project_id where p.name = 'Alba'),'discard');
  if exists(select 1 from public.builders where name = 'Constructora Sol') or exists(select 1 from public.builder_projects where name = 'Alba') then raise exception 'empty builder left behind'; end if;
  if public.set_builder_unit_state(admin,other,'publish')->>'status' <> 'not_found' then raise exception 'missing unit published'; end if;
end $$;
reset role;

-- Pasar un proyecto a otra constructora no le cambia el nombre a ninguna.
set local role service_role;
do $$
declare
  admin constant uuid := '19000000-0000-4000-8000-000000000301';
  r jsonb; v text; unit uuid; sibling uuid; moved uuid; marea uuid; sol uuid; names text[];
begin
  select u.id, p.id, p.builder_id into unit, moved, marea from public.builder_project_units u join public.builder_projects p on p.id = u.builder_project_id where u.area_m2 = 63.5;
  r := public.create_builder_unit(admin,gen_random_uuid(),'Constructora Marea','Faro Norte',71,null,null);
  sibling := (r->'unit'->>'id')::uuid;
  perform public.create_builder_unit(admin,gen_random_uuid(),'Constructora Marea','Brisa',50,null,null);
  perform public.create_builder_unit(admin,gen_random_uuid(),'Constructora Sol','Alba',50,null,null);
  select id into sol from public.builders where name = 'Constructora Sol';
  select d->>'version' into v from public.builder_unit_data(unit) d;
  if public.update_builder_unit(admin,unit,v,'Constructora Sol','ALBA',63.5,null,null,true)->>'status' <> 'name_exists' then raise exception 'project name taken in the other builder'; end if;
  if public.update_builder_unit(admin,unit,v,'Constructora Sol','Faro Norte',63.5,null,null,null)->>'status' <> 'invalid_unit' then raise exception 'unclear change accepted'; end if;
  -- Elegir la suya, escrita de otra forma, no cambia nada.
  r := public.update_builder_unit(admin,unit,v,'constructora  marea','Faro Norte',63.5,null,null,true);
  if r->>'status' <> 'ok' or r->'unit'->>'builder' <> 'Constructora Marea' then raise exception 'choosing renamed the builder: %',r; end if;

  -- Ya existe: el proyecto entero pasa a ella, y como el equipo lo veía, la constructora también se ve.
  r := public.update_builder_unit(admin,unit,r->'unit'->>'version','constructora sol','Faro Norte',63.5,null,null,true);
  select array_agg(name order by name) into names from public.builders where id in (marea, sol);
  if r->>'status' <> 'ok' or r->'unit'->>'builder' <> 'Constructora Sol' or r->'unit'->>'state' <> 'published' then raise exception 'move: %',r; end if;
  if (r->'unit'->>'project_id')::uuid <> moved or (select d->>'builder' from public.builder_unit_data(sibling) d) <> 'Constructora Sol' then raise exception 'the project was split'; end if;
  if names <> array['Constructora Marea','Constructora Sol'] then raise exception 'moving changed a name: %',names; end if;
  if not (select active from public.builders where id = sol) then raise exception 'a published project ended in a hidden builder'; end if;

  -- No existe: se crea. Y la que se queda sin proyectos se va.
  r := public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Luna','Faro Norte',63.5,null,null,true);
  if r->'unit'->>'builder' <> 'Constructora Luna' or not (select active from public.builders where name = 'Constructora Luna') or not exists(select 1 from public.builders where id = sol) then raise exception 'move to a new builder: %',r; end if;
  r := public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Marea','Faro Norte',63.5,null,null,true);
  if r->'unit'->>'builder' <> 'Constructora Marea' or exists(select 1 from public.builders where name = 'Constructora Luna') then raise exception 'empty builder kept: %',r; end if;
  -- Un borrador que se mueve no enseña la constructora nueva al equipo.
  select u.id into sibling from public.builder_project_units u join public.builder_projects p on p.id = u.builder_project_id where p.name = 'Brisa';
  r := public.update_builder_unit(admin,sibling,(select d->>'version' from public.builder_unit_data(sibling) d),'Constructora Nube','Brisa',50,null,null,true);
  if r->>'status' <> 'ok' or (select active from public.builders where name = 'Constructora Nube') then raise exception 'a draft showed its builder: %',r; end if;
end $$;
reset role;

-- Un proyecto de cliente conserva su metraje aunque se retire.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.projects(id,name,client,city,base_date,project_type,builder_id,builder_project_id,builder_unit_id)
  select '15000000-0000-4000-8000-000000000301','Visita','Cliente','Cali',current_date,'obra_gris',p.builder_id,p.id,u.id
  from public.builder_project_units u join public.builder_projects p on p.id = u.builder_project_id where u.area_m2 = 63.5;
insert into public.projects(id,name,client,city,base_date) values ('15000000-0000-4000-8000-000000000302','Otra','Cliente','Cali',current_date);
reset role;
set local role service_role;
do $$
declare admin constant uuid := '19000000-0000-4000-8000-000000000301'; unit uuid; r jsonb;
begin
  select id into unit from public.builder_project_units where area_m2 = 63.5;
  r := public.set_builder_unit_state(admin,unit,'retire');
  if r->>'status' <> 'ok' or r->'unit'->>'state' <> 'retired' or (r->'unit'->>'projects')::int <> 1 then raise exception 'retire: %',r; end if;
  -- El precio del cliente sale del metraje: ya no se puede cambiar.
  if public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Marea','Faro Norte',64,null,null)->>'status' <> 'area_in_use' then raise exception 'area changed under a client project'; end if;
  -- Tampoco su constructora, que está guardada en el proyecto del cliente. El nombre sí se corrige.
  if public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Sol','Faro Norte',63.5,null,null,true)->>'status' <> 'builder_in_use' then raise exception 'builder changed under a client project'; end if;
  if public.update_builder_unit(admin,(select id from public.builder_project_units where area_m2 = 71),(select d->>'version' from public.builder_project_units u, public.builder_unit_data(u.id) d where u.area_m2 = 71),'Constructora Sol','Faro Norte',71,null,null,true)->>'status' <> 'builder_in_use' then raise exception 'builder changed from a sibling unit'; end if;
  if public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Marea','Faro Norte',63.5,null,null,true)->>'status' <> 'ok' then raise exception 'the same builder was refused'; end if;
  r := public.update_builder_unit(admin,unit,r->'unit'->>'version','Constructora Marea Alta','Faro Norte',63.5,null,null);
  if r->'unit'->>'builder' <> 'Constructora Marea Alta' then raise exception 'name correction refused: %',r; end if;
end $$;
reset role;
set local role authenticated;
do $$
declare u public.builder_project_units; r jsonb; b uuid;
begin
  select * into u from public.builder_project_units where area_m2 = 63.5;
  if u.id is null or u.active then raise exception 'the retired unit is not readable'; end if;
  select builder_id into b from public.builder_projects where id = u.builder_project_id;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000301',1,'Visita corregida','Cliente','Cali',current_date,null,'obra_gris',b,u.builder_project_id,u.id);
  if r->>'status' <> 'updated' then raise exception 'a project lost its retired unit: %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000302',1,'Otra','Cliente','Cali',current_date,null,'obra_gris',b,u.builder_project_id,u.id);
  if r->>'status' <> 'validation_error' then raise exception 'a retired unit was chosen again: %',r; end if;
end $$;
reset role;
set local role service_role;
do $$
declare admin constant uuid := '19000000-0000-4000-8000-000000000301'; r jsonb;
begin
  -- Volver a publicar lo retirado no exige rehacer sus zonas.
  r := public.set_builder_unit_state(admin,(select id from public.builder_project_units where area_m2 = 63.5),'publish');
  if r->'unit'->>'state' <> 'published' then raise exception 'publish again: %',r; end if;
end $$;
reset role;
do $$ begin
  if has_function_privilege('authenticated','public.get_builder_units(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.create_builder_unit(uuid,uuid,text,text,numeric,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.update_builder_unit(uuid,uuid,text,text,text,numeric,text,text,boolean)','EXECUTE')
    or has_function_privilege('anon','public.set_builder_unit_state(uuid,uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.save_plan_zones(uuid,jsonb,text)','EXECUTE') then raise exception 'builder unit editor exposed to users'; end if;
  if has_table_privilege('authenticated','public.builder_project_units','insert') or has_table_privilege('authenticated','public.builders','update') then raise exception 'builder tables writable by users'; end if;
end $$;
rollback;
\echo 'PASS: builder units review, publish, retire, plan and name rules'
