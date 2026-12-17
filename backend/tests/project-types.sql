-- Datos de prueba ficticios: las listas reales de constructoras no viven en el repositorio.
insert into public.builders(id,name) values
  ('16000000-0000-4000-8000-000000000001','Constructora Uno'),
  ('16000000-0000-4000-8000-000000000002','Constructora Dos'),
  ('16000000-0000-4000-8000-000000000003','Constructora Retirada');
update public.builders set active=false where id='16000000-0000-4000-8000-000000000003';
insert into public.builder_projects(id,builder_id,name,city) values
  ('17000000-0000-4000-8000-000000000001','16000000-0000-4000-8000-000000000001','Torre Norte','Cali'),
  ('17000000-0000-4000-8000-000000000002','16000000-0000-4000-8000-000000000002','Parque Sur',null),
  ('17000000-0000-4000-8000-000000000003','16000000-0000-4000-8000-000000000003','Antiguo',null);

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.projects(id,name,client,city,base_date) values ('15000000-0000-4000-8000-000000000001','Legacy','Client','Bogota','2026-12-17');
insert into public.projects(id,name,client,city,base_date,project_type,builder_id,builder_project_id) values
  ('15000000-0000-4000-8000-000000000002','Torre','Client','Cali','2026-12-17','obra_gris','16000000-0000-4000-8000-000000000001','17000000-0000-4000-8000-000000000001');
do $$
declare r jsonb;
begin
  if (select project_type from public.projects where id='15000000-0000-4000-8000-000000000001') <> 'remodelacion' then raise exception 'default project type'; end if;
  if (select count(*) from public.builders) <> 2 then raise exception 'inactive builder visible'; end if;
  if (select count(*) from public.builder_projects) <> 2 then raise exception 'inactive builder project visible'; end if;
  begin
    insert into public.projects(id,name,client,city,base_date,project_type) values (gen_random_uuid(),'x','x','x',current_date,'constructora');
    raise exception 'retired project type accepted';
  exception when check_violation then null; end;
  begin
    insert into public.projects(id,name,client,city,base_date,project_type) values (gen_random_uuid(),'x','x','x',current_date,'obra_gris');
    raise exception 'obra gris without builder accepted';
  exception when check_violation then null; end;
  begin
    -- El proyecto pertenece a otra constructora.
    insert into public.projects(id,name,client,city,base_date,project_type,builder_id,builder_project_id)
      values (gen_random_uuid(),'x','x','x',current_date,'obra_gris','16000000-0000-4000-8000-000000000002','17000000-0000-4000-8000-000000000001');
    raise exception 'mismatched builder accepted';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.builders(name) values ('Intrusa');
    raise exception 'team member wrote builders';
  exception when insufficient_privilege then null; end;

  -- La firma de siete argumentos conserva tipo y vínculo.
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',1,'Torre B','Client','Cali','2026-12-17');
  if r->>'status' <> 'updated' or r->'record'->>'builder_project_id' <> '17000000-0000-4000-8000-000000000001' then raise exception 'legacy signature %',r; end if;
  -- Cambio de proyecto dentro de Obra gris.
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'obra_gris','16000000-0000-4000-8000-000000000002','17000000-0000-4000-8000-000000000002');
  if r->>'status' <> 'updated' or r->'record'->>'builder_id' <> '16000000-0000-4000-8000-000000000002' then raise exception 'builder update %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'obra_gris','16000000-0000-4000-8000-000000000002','17000000-0000-4000-8000-000000000002');
  if r->>'status' <> 'replayed' then raise exception 'builder replay %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'obra_gris','16000000-0000-4000-8000-000000000001','17000000-0000-4000-8000-000000000001');
  if r->>'status' <> 'revision_conflict' then raise exception 'builder conflict %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'obra_gris','16000000-0000-4000-8000-000000000001','17000000-0000-4000-8000-000000000002');
  if r->>'status' <> 'validation_error' then raise exception 'mismatched builder rpc %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'obra_gris','16000000-0000-4000-8000-000000000003','17000000-0000-4000-8000-000000000003');
  if r->>'status' <> 'validation_error' then raise exception 'inactive builder rpc %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'obra_gris',null,null);
  if r->>'status' <> 'validation_error' then raise exception 'obra gris without builder rpc %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'proyecto_inmobiliario',null,null);
  if r->>'status' <> 'validation_error' then raise exception 'retired type rpc %',r; end if;
  -- La variante de ocho argumentos solo admite Remodelación y limpia el vínculo.
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'obra_gris');
  if r->>'status' <> 'validation_error' then raise exception 'eight-argument obra gris %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'remodelacion');
  if r->>'status' <> 'updated' or r->'record'->>'project_type' <> 'remodelacion' or r->'record'->>'builder_id' is not null then raise exception 'back to remodelacion %',r; end if;
end $$;
reset role;
set role anon;
do $$ begin
  perform public.save_project_draft('15000000-0000-4000-8000-000000000002',4,'x','x','x','2026-12-17',null,'remodelacion',null,null);
  raise exception 'anonymous typed save allowed';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform 1 from public.builders;
  raise exception 'anonymous builder read allowed';
exception when insufficient_privilege then null; end $$;
reset role;
