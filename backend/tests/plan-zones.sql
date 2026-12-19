-- Zonas del plano y precios cerrados por metraje. Datos ficticios.
insert into auth.users(id) values ('19000000-0000-4000-8000-000000000001') on conflict do nothing;
insert into public.user_roles(user_id,role) values ('19000000-0000-4000-8000-000000000001','administrador')
  on conflict (user_id) do update set role='administrador';
insert into public.builders(id,name) values ('16000000-0000-4000-8000-000000000101','Constructora Zonas');
insert into public.builder_projects(id,builder_id,name) values ('17000000-0000-4000-8000-000000000101','16000000-0000-4000-8000-000000000101','Torre Zonas');
insert into public.builder_project_units(id,builder_project_id,area_m2) values ('18000000-0000-4000-8000-000000000101','17000000-0000-4000-8000-000000000101',55);
insert into public.obra_gris_area_prices(area_m2,item,finish,city,amount_minor,valid_from,status) values
  (55,'piso','porcelanato','Barranquilla',1000000,'2026-01-01','published'),
  (55,'piso','ceramica','Barranquilla',900000,'2026-01-01','draft');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare r jsonb;
begin
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Cocina","space":"Cocina","points":[[0,0],[0.5,0],[0.5,0.5]]}]');
  if r->>'status' <> 'forbidden' then raise exception 'advisor saved zones %',r; end if;
  begin
    insert into public.builder_plan_zones(unit_id,space,label,points) values ('18000000-0000-4000-8000-000000000101','Cocina','x','[[0,0],[1,0],[1,1]]');
    raise exception 'advisor inserted zone';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.obra_gris_area_prices) <> 1 then raise exception 'draft area price visible'; end if;
end $$;

set request.jwt.claim.sub = '19000000-0000-4000-8000-000000000001';
do $$
declare r jsonb;
begin
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[
    {"label":"Cocina","space":"Cocina","points":[[0,0],[0.5,0],[0.5,0.5]]},
    {"label":"Baño principal","space":"Baño","points":[[0.5,0.5],[1,0.5],[1,1],[0.5,1]]}]');
  if r->>'status' <> 'saved' or (r->>'count')::int <> 2 then raise exception 'admin save %',r; end if;
  if (select string_agg(label, ',' order by sort) from public.builder_plan_zones where unit_id='18000000-0000-4000-8000-000000000101') <> 'Cocina,Baño principal' then raise exception 'zone order'; end if;
  -- Reemplaza todas las zonas.
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Sala","space":"Sala","points":[[0,0],[1,0],[1,1]]}]');
  if (select count(*) from public.builder_plan_zones where unit_id='18000000-0000-4000-8000-000000000101') <> 1 then raise exception 'zones not replaced'; end if;
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Sala","space":"Sala","points":[[0,0],[1.2,0],[1,1]]}]');
  if r->>'status' <> 'validation_error' then raise exception 'point out of range %',r; end if;
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Sala","space":"Garaje","points":[[0,0],[1,0],[1,1]]}]');
  if r->>'status' <> 'validation_error' then raise exception 'unknown space %',r; end if;
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Sala","space":"Sala","points":[[0,0],[1,0]]}]');
  if r->>'status' <> 'validation_error' then raise exception 'two points %',r; end if;
  r := public.save_plan_zones('18000000-0000-4000-8000-000000000101','[{"label":"Alcoba","space":"Habitación","points":[[0,0],[1,0],[1,1]]},{"label":" alcoba","space":"Habitación","points":[[0,0],[1,0],[1,1]]}]');
  if r->>'status' <> 'duplicate_label' then raise exception 'duplicate label %',r; end if;
  if (select label from public.builder_plan_zones where unit_id='18000000-0000-4000-8000-000000000101') <> 'Sala' then raise exception 'failed save changed zones'; end if;
  r := public.save_plan_zones(gen_random_uuid(),'[]');
  if r->>'status' <> 'validation_error' then raise exception 'unknown unit %',r; end if;
end $$;
reset role;
set role anon;
do $$ begin
  perform 1 from public.builder_plan_zones;
  raise exception 'anonymous zone read allowed';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.save_plan_zones('18000000-0000-4000-8000-000000000101','[]');
  raise exception 'anonymous zone save allowed';
exception when insufficient_privilege then null; end $$;
reset role;
-- El administrador de prueba no debe afectar a las pruebas de gobierno de roles.
delete from public.user_roles where user_id='19000000-0000-4000-8000-000000000001';
delete from auth.users where id='19000000-0000-4000-8000-000000000001';
select 'PASS: plan zones admin-only replace, validation and area price visibility' as result;
