set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.projects(id,name,client,city,base_date) values ('10000000-0000-4000-8000-000000000001','Project','Client','Bogota','2026-11-18') on conflict(id) do nothing;
insert into public.projects(id,name,client,city,base_date) values ('10000000-0000-4000-8000-000000000001','Project','Client','Bogota','2026-11-18') on conflict(id) do nothing;
insert into public.project_visits(id,project_id,name,wall_height,photo_name) values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Room','2.4','foto.png');
do $$
declare r jsonb;
begin
  if (select count(*) from public.projects) <> 1 then raise exception 'idempotency'; end if;
  begin
    update public.projects set name = 'forbidden';
    raise exception 'direct update was allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.projects(id,owner_id,name,client,city,base_date) values (gen_random_uuid(),'00000000-0000-4000-8000-000000000002','x','x','x',current_date);
    raise exception 'owner forgery was allowed';
  exception when insufficient_privilege then null; end;
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',1,'Changed','Client','Bogota','2026-11-18');
  if r->>'status' <> 'updated' or r->>'revision' <> '2' then raise exception 'update %',r; end if;
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',1,'Changed','Client','Bogota','2026-11-18');
  if r->>'status' <> 'replayed' then raise exception 'replay %',r; end if;
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',1,'Different','Client','Bogota','2026-11-18');
  if r->>'status' <> 'revision_conflict' then raise exception 'CAS %',r; end if;
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',2,'Changed','Client',' ','2026-11-18');
  if r->>'status' <> 'validation_error' then raise exception 'city %',r; end if;
  r := public.save_project_visit_draft('20000000-0000-4000-8000-000000000001',1,'Room',null,null,null,'2.8',null,null,null,'../photo.png');
  if r->>'status' <> 'validation_error' then raise exception 'photo path %',r; end if;
  r := public.save_project_visit_draft('20000000-0000-4000-8000-000000000001',1,'Room',null,null,null,'2.8',null,null,null,repeat('a',255));
  if r->>'status' <> 'updated' then raise exception 'photo 255 %',r; end if;
  r := public.save_project_visit_draft('20000000-0000-4000-8000-000000000001',2,'Room',null,null,null,'2.8',null,null,null,repeat('a',256));
  if r->>'status' <> 'validation_error' then raise exception 'photo 256 %',r; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
declare r jsonb;
begin
  if exists(select 1 from public.projects) or exists(select 1 from public.project_visits) then raise exception 'RLS leakage'; end if;
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',2,'Bad','Client','Bogota','2026-11-18');
  if r->>'status' <> 'not_found' then raise exception 'unauthorized RPC %',r; end if;
  begin
    insert into public.project_visits(id,project_id,name) values (gen_random_uuid(),'10000000-0000-4000-8000-000000000001','Bad room');
    raise exception 'cross-owner visit allowed';
  exception when foreign_key_violation then null; end;
end $$;
set request.jwt.claim.sub = '';
do $$
declare r jsonb;
begin
  r := public.save_project_draft('10000000-0000-4000-8000-000000000001',2,'Bad','Client','Bogota','2026-11-18');
  if r->>'status' <> 'unauthenticated' then raise exception 'no session %',r; end if;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.projects; raise exception 'anonymous read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
