begin;
-- New Auth accounts receive the default advisor role through the trigger.
insert into auth.users(id) values('70000000-0000-4000-8000-000000000001');
do $$ begin
 if (select role from public.user_roles where user_id='70000000-0000-4000-8000-000000000001') <> 'asesor' then raise exception 'default role failed';end if;
end $$;

-- Promotion is explicit and idempotent.
insert into public.user_roles(user_id,role) values('70000000-0000-4000-8000-000000000001','administrador')
 on conflict (user_id) do update set role='administrador',updated_at=now();

-- Self-read: an authenticated account learns only its own role.
set local role authenticated;
set local request.jwt.claim.sub = '70000000-0000-4000-8000-000000000001';
do $$ begin
 if public.current_user_role() <> 'administrador' then raise exception 'self read failed';end if;
end $$;
reset role;

-- The service helper reports administrators only.
set local role service_role;
do $$ begin
 if not public.is_admin('70000000-0000-4000-8000-000000000001') then raise exception 'is_admin failed';end if;
 if public.is_admin('70000000-0000-4000-8000-000000000002') then raise exception 'is_admin false positive';end if;
end $$;
reset role;

-- Direct table access stays closed to end users; anon cannot read roles.
do $$ begin
 if has_table_privilege('authenticated','public.user_roles','SELECT') or has_table_privilege('anon','public.user_roles','SELECT') then raise exception 'roles table exposed';end if;
 if has_function_privilege('anon','public.current_user_role()','EXECUTE') then raise exception 'anon role read exposed';end if;
 if not has_function_privilege('authenticated','public.current_user_role()','EXECUTE') then raise exception 'self read not granted';end if;
end $$;
rollback;
\echo 'PASS: role governance default, promotion, self-read and grants'
