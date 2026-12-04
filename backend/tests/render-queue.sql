begin;
insert into public.projects(id,owner_id,name,client,city,base_date)
values('90000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Render test','Fixture','Bogotá','2026-12-04');
insert into public.project_visits(id,project_id,owner_id,name)
values('91000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000001','Sala');
insert into public.room_configuration_drafts(room_id,owner_id,revision,source_revision,snapshot)
values('91000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',1,1,
 '{"photo_key":"room/test.jpg","selection":[{"product_id":"84000000-0000-4000-8000-000000000001"}]}');
insert into public.image_assets(id,owner_id,project_id,role,storage_key,sha256,mime_type,size_bytes,status)
values('92000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 '90000000-0000-4000-8000-000000000001','room_photo','room/test.jpg',repeat('b',64),'image/jpeg',100,'verified');
set local role service_role;
do $$ declare owner uuid:='00000000-0000-4000-8000-000000000001';
 room uuid:='91000000-0000-4000-8000-000000000001';
 key uuid:='93000000-0000-4000-8000-000000000001';
 snap jsonb:='{"input_assets":[{"asset_id":"92000000-0000-4000-8000-000000000001","role":"room_photo","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}],"selection":[{"product_id":"84000000-0000-4000-8000-000000000001"}]}';
 r jsonb; j jsonb;
begin
 r:=public.register_room_photo(owner,room,owner::text||'/'||room::text||'/94000000-0000-4000-8000-000000000001.jpg',repeat('c',64),'image/jpeg',500);
 if r->>'status'<>'verified' then raise exception 'room photo registry failed: %',r; end if;
 r:=public.register_room_photo(owner,room,owner::text||'/'||room::text||'/94000000-0000-4000-8000-000000000001.jpg',repeat('d',64),'image/jpeg',500);
 if r->>'status'<>'conflict' then raise exception 'room photo hash mismatch allowed: %',r; end if;
 r:=public.enqueue_render_job(owner,room,2,key,repeat('a',64),snap);
 if r->>'status'<>'revision_conflict' then raise exception 'stale render allowed: %',r; end if;
 r:=public.enqueue_render_job(owner,room,1,key,repeat('a',64),snap);
 if r->>'status'<>'queued' then raise exception 'enqueue failed: %',r; end if;
 r:=public.enqueue_render_job(owner,room,1,key,repeat('a',64),snap);
 if r->>'status'<>'replayed' then raise exception 'idempotent replay failed: %',r; end if;
 if (select used from public.render_monthly_budgets where owner_id=owner)<>1 then raise exception 'replay consumed quota'; end if;
 j:=public.claim_render_job();
 if j->>'job_id'<>r->>'job_id' or j->>'attempt'<>'1' then raise exception 'claim failed: %',j; end if;
 if not public.renew_render_lease((j->>'job_id')::uuid,(j->>'lease_token')::uuid) then raise exception 'lease renewal failed'; end if;
 r:=public.finish_render_job((j->>'job_id')::uuid,gen_random_uuid(),null,'TEST');
 if r->>'status'<>'stale_lease' then raise exception 'stale worker completed job'; end if;
 r:=public.finish_render_job((j->>'job_id')::uuid,(j->>'lease_token')::uuid,null,'TEST');
 if r->>'status'<>'queued' then raise exception 'retry failed: %',r; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.enqueue_render_job(uuid,uuid,bigint,uuid,text,jsonb)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_render_job()','EXECUTE')
 then raise exception 'render queue RPC exposed'; end if;
end $$;
rollback;
\echo 'PASS: durable render enqueue, quota, claim, lease and retry'
