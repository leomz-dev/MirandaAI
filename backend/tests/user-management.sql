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
rollback;
