-- Local-only fixture; no remote test rows.
insert into public.projects(id,owner_id,name,client,city,base_date,execution_date) values
('81000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Room test','Fixture','Bogotá','2026-11-23','2028-01-01');
insert into public.project_visits(id,owner_id,project_id,name) values
('82000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','Kitchen');
do $$ begin
 if has_table_privilege('authenticated','public.room_configuration_drafts','select') or has_function_privilege('anon','public.save_room_configuration_draft(uuid,uuid,bigint,bigint,jsonb)','execute') then raise exception 'room configuration exposed';end if;
end $$;
set role service_role;
do $$
declare r jsonb; owner uuid:='00000000-0000-4000-8000-000000000001';room uuid:='82000000-0000-4000-8000-000000000001';snap jsonb:='{"project_revision":1,"selection":[],"photo_key":null}';
begin
 r:=public.save_room_configuration_draft(owner,room,0,1,snap);
 if r->>'status'<>'saved' then raise exception 'initial save failed: %',r;end if;
 r:=public.save_room_configuration_draft(owner,room,0,1,snap);
 if r->>'status'<>'replayed' then raise exception 'replay failed';end if;
 r:=public.save_room_configuration_draft(owner,room,0,1,snap||'{"note":"stale"}');
 if r->>'status'<>'revision_conflict' then raise exception 'stale revision allowed';end if;
 r:=public.save_room_configuration_draft('00000000-0000-4000-8000-000000000002',room,1,1,snap);
 if r->>'status'<>'not_found' then raise exception 'cross-owner save allowed';end if;
 r:=public.save_room_configuration_draft(owner,room,1,2,snap);
 if r->>'status'<>'source_revision_conflict' then raise exception 'stale visit allowed';end if;
 r:=public.save_room_configuration_draft(owner,room,1,1,snap||'{"project_revision":2}');
 if r->>'status'<>'source_revision_conflict' then raise exception 'stale project allowed';end if;
 r:=public.save_room_configuration_draft(owner,room,1,1,snap||'{"note":"current"}');
 if r->>'status'<>'saved' or r->'record'->>'revision'<>'2' then raise exception 'revision did not advance';end if;
end $$;
reset role;
