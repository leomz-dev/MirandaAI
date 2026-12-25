begin;
insert into public.projects(id,owner_id,name,client,city,base_date)
values('a0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Render','Fixture','Bogotá','2026-12-04');
insert into public.project_visits(id,project_id,owner_id,name) values
 ('a1000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Sala'),
 ('a1000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Cocina');
insert into public.room_configuration_drafts(room_id,owner_id,revision,source_revision,snapshot)
select id,owner_id,3,1,'{"selection":[]}' from public.project_visits where project_id='a0000000-0000-4000-8000-000000000001';
set local role service_role;
do $$ declare
 owner uuid:='00000000-0000-4000-8000-000000000001'; other uuid:='00000000-0000-4000-8000-000000000002';
 a uuid:='a1000000-0000-4000-8000-000000000001'; b uuid:='a1000000-0000-4000-8000-000000000002';
 k uuid:=gen_random_uuid(); r jsonb; first uuid;
begin
 r:=public.reserve_room_render(other,a,k,3,'{}',100,1000);
 if r->>'status'<>'not_found' then raise exception 'foreign room allowed: %',r; end if;
 r:=public.reserve_room_render(owner,a,k,2,'{}',100,1000);
 if r->>'status'<>'revision_conflict' then raise exception 'stale configuration allowed: %',r; end if;
 r:=public.reserve_room_render(owner,a,k,3,'{}',100,99);
 if r->>'status'<>'budget_exhausted' then raise exception 'budget exceeded: %',r; end if;
 r:=public.reserve_room_render(owner,a,k,3,'{}',100,150);
 if r->>'status'<>'reserved' then raise exception 'reserve failed: %',r; end if;
 first:=(r->>'id')::uuid;
 r:=public.reserve_room_render(owner,a,k,3,'{}',100,150);
 if r->>'status'<>'replayed' or (r->>'id')::uuid<>first then raise exception 'replay failed: %',r; end if;
 r:=public.reserve_room_render(owner,a,k,3,'{"x":1}',100,150);
 if r->>'status'<>'idempotency_conflict' then raise exception 'conflict missed: %',r; end if;
 r:=public.reserve_room_render(owner,a,gen_random_uuid(),3,'{}',100,1000);
 if r->>'status'<>'busy' then raise exception 'parallel render allowed: %',r; end if;
 -- La reserva en curso cuenta contra el tope aunque sea otro ambiente.
 r:=public.reserve_room_render(owner,b,gen_random_uuid(),3,'{}',100,150);
 if r->>'status'<>'budget_exhausted' then raise exception 'reservation ignored: %',r; end if;
 r:=public.finish_room_render(first,'x.jpg','E',null,1);
 if r->>'status'<>'validation_error' then raise exception 'ambiguous finish: %',r; end if;
 r:=public.finish_room_render(first,'x.jpg',null,'{"output_tokens":1}',30);
 if r->>'status'<>'finished' or public.room_render_spend()<>30 then raise exception 'finish failed: %',r; end if;
 r:=public.finish_room_render(first,null,'E',null,0);
 if r->>'status'<>'not_processing' or public.room_render_spend()<>30 then raise exception 'cost rewritten: %',r; end if;
 -- Un intento abandonado se cierra y conserva el cobro de la reserva.
 r:=public.reserve_room_render(owner,a,gen_random_uuid(),3,'{}',100,1000);
 update public.room_renders set created_at=now()-interval '7 minutes' where id=(r->>'id')::uuid;
 r:=public.reserve_room_render(owner,a,gen_random_uuid(),3,'{}',100,1000);
 if r->>'status'<>'reserved' or public.room_render_spend()<>230 then raise exception 'stale render not charged: %',r; end if;
end $$;
reset role;
-- Borrar el proyecto no borra lo gastado.
delete from public.projects where id='a0000000-0000-4000-8000-000000000001';
do $$ begin
 if public.room_render_spend()<>230 then raise exception 'spend history lost'; end if;
 if has_table_privilege('authenticated','public.room_renders','SELECT')
  or has_function_privilege('authenticated','public.reserve_room_render(uuid,uuid,uuid,bigint,jsonb,bigint,bigint)','EXECUTE')
  or has_function_privilege('anon','public.finish_room_render(uuid,text,text,jsonb,bigint)','EXECUTE')
 then raise exception 'render ledger exposed'; end if;
end $$;
rollback;
\echo 'PASS: room render reservation, budget, replay and spend ledger'
