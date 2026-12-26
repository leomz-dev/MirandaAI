begin;
insert into auth.users(id) values('60000000-0000-4000-8000-000000000001'),('60000000-0000-4000-8000-000000000002');
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','catalog_product','fixture:1',0,'{"name":"original"}');
 if r->>'status'<>'saved' then raise exception 'create failed';end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','catalog_product','fixture:1',0,'{"name":"original"}');
 if r->>'status'<>'replayed' then raise exception 'replay failed';end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','catalog_product','fixture:1',0,'{"name":"stale"}');
 if r->>'status'<>'revision_conflict' then raise exception 'CAS failed';end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000002','catalog_product','fixture:1',0,'{"name":"other owner"}');
 if r->>'status'<>'saved' then raise exception 'owner separation failed';end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','image_plan','60000000-0000-4000-8000-000000000099',0,'{"instructions":"test"}');
 if r->>'status'<>'not_found' then raise exception 'visit ownership failed';end if;
end $$;
reset role;
insert into public.projects(id,owner_id,name,client,city,base_date) values('60000000-0000-4000-8000-000000000010','60000000-0000-4000-8000-000000000001','Terms','Fixture','Bogotá','2026-12-04');
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','quotation_terms','60000000-0000-4000-8000-000000000010',0,'{"discount":null,"iva":{"enabled":true,"rate":"19"}}');
 if r->>'status'<>'saved' then raise exception 'terms failed: %',r;end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000002','quotation_terms','60000000-0000-4000-8000-000000000010',0,'{"discount":null}');
 if r->>'status'<>'not_found' then raise exception 'terms ownership failed: %',r;end if;
 r:=public.save_workspace_private_draft('60000000-0000-4000-8000-000000000001','other',  '60000000-0000-4000-8000-000000000010',0,'{}');
 if r->>'status'<>'validation_error' then raise exception 'unknown kind allowed: %',r;end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','public.workspace_private_drafts','SELECT') or has_table_privilege('anon','public.workspace_private_drafts','UPDATE') or has_function_privilege('authenticated','public.save_workspace_private_draft(uuid,text,text,bigint,jsonb)','EXECUTE') then raise exception 'private permissions exposed';end if;
end $$;
rollback;
\echo 'PASS: cloud private drafts CAS, replay, owner isolation and grants'
