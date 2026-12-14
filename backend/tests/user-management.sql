begin;
insert into auth.users(id) values ('a0000000-0000-4000-8000-000000000001'), ('a0000000-0000-4000-8000-000000000002');
update public.user_roles set role='administrador' where user_id='a0000000-0000-4000-8000-000000000001';
do $$
declare result text;
begin
  if public.admin_list_users('a0000000-0000-4000-8000-000000000002')->>'status' <> 'forbidden' then raise exception 'advisor can list users'; end if;
  if public.admin_list_users('a0000000-0000-4000-8000-000000000001')->>'status' <> 'ok' then raise exception 'admin cannot list users'; end if;
  select public.admin_change_user_role('a0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','asesor') into result;
  if result <> 'forbidden' then raise exception 'advisor changed role: %', result; end if;
  select public.admin_change_user_role('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','asesor') into result;
  if result <> 'last_administrator' then raise exception 'last admin unprotected: %', result; end if;
  select public.admin_change_user_role('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','administrador') into result;
  if result <> 'updated' then raise exception 'promotion failed: %', result; end if;
  if not exists (select 1 from public.user_management_audit where target_id='a0000000-0000-4000-8000-000000000002' and action='role_changed') then raise exception 'audit missing'; end if;
end $$;
insert into auth.users(id,email,invited_at,email_confirmed_at)
  values ('a0000000-0000-4000-8000-000000000003','invite@example.test',now(),null);
do $$
declare
  actor uuid := 'a0000000-0000-4000-8000-000000000001';
  other_user uuid := 'a0000000-0000-4000-8000-000000000002';
  pending uuid := 'a0000000-0000-4000-8000-000000000003';
begin
  perform public.admin_change_user_role(actor, other_user, 'asesor');
  if public.admin_record_invite(other_user,pending,'invite@example.test','administrador',false) <> 'forbidden'
    then raise exception 'advisor can invite'; end if;
  if public.admin_record_invite(actor,pending,'invite@example.test','administrador',false) <> 'administrador'
    then raise exception 'invited role missing'; end if;
  if public.admin_change_user_role(actor,actor,'asesor') <> 'last_administrator'
    then raise exception 'pending administrator counted as active'; end if;
  if public.admin_record_invite(actor,pending,'invite@example.test','asesor',true) <> 'administrador'
    then raise exception 'resend changed role'; end if;
  if not exists (select 1 from public.user_management_audit where target_id=pending and action='invited')
    then raise exception 'invitation audit missing'; end if;
  if not (public.admin_list_users(actor)->'users' @> '[{"email":"invite@example.test","pending":true}]'::jsonb)
    then raise exception 'pending state missing'; end if;
  update auth.users set email_confirmed_at=now() where id=pending;
  if public.admin_record_invite(actor,pending,'invite@example.test','asesor',true) <> 'invalid_invitation'
    then raise exception 'accepted invite reused'; end if;
end $$;
insert into auth.users(id,email,invited_at,email_confirmed_at)
  values ('a0000000-0000-4000-8000-000000000004','pending@example.test',now(),null);
insert into public.projects(id,owner_id,name,client,city,base_date)
  values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','Casa','Demo','Cali',current_date);
insert into public.quotations(owner_id,project_id,idempotency_key,snapshot)
  values ('a0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000001',gen_random_uuid(),'{}');

set local role service_role;
do $$
declare
  actor uuid := 'a0000000-0000-4000-8000-000000000001';
  advisor uuid := 'a0000000-0000-4000-8000-000000000002';
  second_admin uuid := 'a0000000-0000-4000-8000-000000000003';
  pending uuid := 'a0000000-0000-4000-8000-000000000004';
begin
  if has_function_privilege('authenticated','public.admin_remove_user(uuid,uuid,text,text,boolean)','EXECUTE')
    or has_function_privilege('anon','public.admin_remove_user(uuid,uuid,text,text,boolean)','EXECUTE')
    then raise exception 'removal exposed'; end if;
  if public.admin_remove_user(advisor,actor,null,'administrador',false) <> 'forbidden'
    then raise exception 'advisor removed admin'; end if;
  if public.admin_remove_user(actor,actor,null,'administrador',false) <> 'self'
    then raise exception 'self removal'; end if;
  if public.admin_remove_user(actor,second_admin,'invite@example.test','administrador',true) <> 'changed'
    then raise exception 'accepted invite was deleted'; end if;
  if public.admin_remove_user(actor,advisor,'wrong@example.test','asesor',false) <> 'changed'
    then raise exception 'stale email'; end if;
  if public.admin_remove_user(actor,advisor,null,'administrador',false) <> 'changed'
    then raise exception 'stale role'; end if;
  if public.admin_remove_user(actor,second_admin,'invite@example.test','administrador',false) <> 'ready'
    then raise exception 'admin removal rejected'; end if;
  if public.is_admin(second_admin) then raise exception 'admin still present'; end if;
  if public.admin_remove_user(second_admin,actor,null,'administrador',false) <> 'forbidden'
    then raise exception 'removed admin still has access'; end if;
  if public.admin_remove_user(actor,pending,'pending@example.test','asesor',true) <> 'ready'
    then raise exception 'pending revocation'; end if;
  if public.admin_remove_user(actor,advisor,null,'asesor',false) <> 'ready' then raise exception 'advisor removal'; end if;
  if public.admin_remove_user(actor,advisor,null,'asesor',false) <> 'ready' then raise exception 'retry removal'; end if;
  if public.admin_change_user_role(actor,advisor,'administrador') <> 'not_found' then raise exception 'restored access'; end if;
  if (select count(*) from public.user_management_audit where target_id=advisor and action='access_removed') <> 1
    then raise exception 'audit missing or duplicated'; end if;
  if not (public.admin_list_users(actor)->'users' @> '[{"removing":true,"pending":false}]'::jsonb)
    then raise exception 'retry not available'; end if;
end $$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-000000000002';
do $$ begin
  if public.current_user_role() is not null or exists(select from public.projects) then raise exception 'stale session'; end if;
  begin
    insert into public.projects(name,client,city,base_date) values ('X','Demo','Cali',current_date);
    raise exception 'revoked account inserted a project';
  exception when insufficient_privilege then null; end;
  if public.save_project_draft('b0000000-0000-4000-8000-000000000001',1,'X','Demo','Cali',current_date)->>'status' <> 'unauthenticated'
    then raise exception 'writer still available'; end if;
  if public.save_project_visit_draft(gen_random_uuid(),1,'X',null,null,null,null,null,null,null,null)->>'status' <> 'unauthenticated'
    then raise exception 'visit writer still available'; end if;
end $$;
reset role;

-- Simulate only the Auth completion flag. Production uses the Auth Admin API.
update auth.users set deleted_at=now() where id='a0000000-0000-4000-8000-000000000002';
do $$ begin
  if public.admin_list_users('a0000000-0000-4000-8000-000000000001')->'users' @>
    '[{"id":"a0000000-0000-4000-8000-000000000002"}]'::jsonb then raise exception 'removed member still listed'; end if;
  if not exists(select from public.projects p join public.quotations q on q.project_id=p.id
    where p.id='b0000000-0000-4000-8000-000000000001' and q.owner_id=p.owner_id and p.name='Casa')
    then raise exception 'project history changed'; end if;
end $$;
rollback;
