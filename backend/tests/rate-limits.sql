begin;
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.take_api_budget('00000000-0000-4000-8000-000000000001','test_write',2,60);
 if r->>'status'<>'ok' or r->>'remaining'<>'1' then raise exception 'first budget failed: %',r; end if;
 r:=public.take_api_budget('00000000-0000-4000-8000-000000000001','test_write',2,60);
 if r->>'status'<>'ok' or r->>'remaining'<>'0' then raise exception 'second budget failed: %',r; end if;
 r:=public.take_api_budget('00000000-0000-4000-8000-000000000001','test_write',2,60);
 if r->>'status'<>'limited' or (r->>'retry_after')::integer < 1 then raise exception 'limit not enforced: %',r; end if;
 r:=public.take_api_budget('00000000-0000-4000-8000-000000000002','test_write',2,60);
 if r->>'status'<>'ok' then raise exception 'budget leaked between users'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.take_api_budget(uuid,text,integer,integer)','EXECUTE')
 then raise exception 'rate limit RPC exposed'; end if;
end $$;
rollback;
\echo 'PASS: distributed API budget isolation and grants'
