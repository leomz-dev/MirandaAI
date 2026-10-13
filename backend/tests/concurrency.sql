insert into auth.users(id) values (:'actor');
set role authenticated;
select set_config('request.jwt.claim.sub', :'actor',false);
do $$ declare p uuid; v uuid; r jsonb; begin
 for i in 1..10 loop
 p:=gen_random_uuid();v:=gen_random_uuid();
 insert into public.projects(id,name,client,city,base_date,execution_date) values(p,'Load test','Synthetic','Bogota','2026-11-18','2028-06-01');
 insert into public.project_visits(id,project_id,name) values(v,p,'Room');
 r:=public.save_project_visit_draft(v,1,'Room',null,'3','4','2.5',null,null,null,null);
 if r->>'status'<>'updated' then raise exception 'write failed %',r; end if;
 r:=public.save_project_visit_draft(v,1,'Room',null,'5','4','2.5',null,null,null,null);
 if r->>'status'<>'revision_conflict' then raise exception 'CAS failed %',r; end if;
 end loop;
 if (select count(*) from public.projects)<>10 then raise exception 'RLS isolation failed'; end if;
 if (select count(*) from public.project_visits)<>10 then raise exception 'visit isolation failed'; end if;
end $$;
