set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
-- Las altas anteriores, sin tipo, quedan como Remodelación.
insert into public.projects(id,name,client,city,base_date) values ('15000000-0000-4000-8000-000000000001','Legacy','Client','Bogota','2026-12-17');
insert into public.projects(id,name,client,city,base_date,project_type) values ('15000000-0000-4000-8000-000000000002','Torre','Client','Cali','2026-12-17','proyecto_inmobiliario');
do $$
declare r jsonb;
begin
  if (select project_type from public.projects where id='15000000-0000-4000-8000-000000000001') <> 'remodelacion' then raise exception 'default project type'; end if;
  if (select project_type from public.projects where id='15000000-0000-4000-8000-000000000002') <> 'proyecto_inmobiliario' then raise exception 'insert project type'; end if;
  begin
    insert into public.projects(id,name,client,city,base_date,project_type) values (gen_random_uuid(),'x','x','x',current_date,'invento');
    raise exception 'unknown project type accepted';
  exception when check_violation then null; end;
  -- La firma anterior no toca el tipo.
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',1,'Torre B','Client','Cali','2026-12-17');
  if r->>'status' <> 'updated' or r->'record'->>'project_type' <> 'proyecto_inmobiliario' then raise exception 'legacy signature %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'obra_gris');
  if r->>'status' <> 'updated' or r->'record'->>'project_type' <> 'obra_gris' then raise exception 'typed update %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'obra_gris');
  if r->>'status' <> 'replayed' then raise exception 'typed replay %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',2,'Torre B','Client','Cali','2026-12-17',null,'constructora');
  if r->>'status' <> 'revision_conflict' then raise exception 'typed conflict %',r; end if;
  r := public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'Torre B','Client','Cali','2026-12-17',null,'invento');
  if r->>'status' <> 'validation_error' then raise exception 'typed validation %',r; end if;
end $$;
reset role;
set role anon;
do $$ begin
  perform public.save_project_draft('15000000-0000-4000-8000-000000000002',3,'x','x','x','2026-12-17',null,'obra_gris');
  raise exception 'anonymous typed save allowed';
exception when insufficient_privilege then null; end $$;
reset role;
