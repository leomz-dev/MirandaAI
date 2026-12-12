create or replace function public.admin_change_user_role(p_actor uuid, p_target uuid, p_role text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  old_role text;
begin
  perform pg_advisory_xact_lock(1907621);
  if not public.is_admin(p_actor) then return 'forbidden'; end if;
  if p_role is null or p_role not in ('administrador', 'asesor') then return 'invalid_role'; end if;
  select role into old_role from public.user_roles where user_id = p_target for update;
  if old_role is null then return 'not_found'; end if;
  if old_role = p_role then return 'unchanged'; end if;
  if old_role = 'administrador' and p_role <> 'administrador'
     and not exists (
       select 1 from public.user_roles r join auth.users u on u.id = r.user_id
       where r.role = 'administrador' and r.user_id <> p_target
         and u.email_confirmed_at is not null
         and (u.banned_until is null or u.banned_until <= now())
     ) then
    return 'last_administrator';
  end if;
  update public.user_roles set role = p_role, updated_at = now() where user_id = p_target;
  insert into public.user_management_audit(actor_id, target_id, action, previous_value, new_value)
    values (p_actor, p_target, 'role_changed', old_role, p_role);
  return 'updated';
end $$;
revoke all on function public.admin_change_user_role(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_change_user_role(uuid, uuid, text) to service_role;

create or replace function public.admin_list_users(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_actor) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  return jsonb_build_object('status', 'ok', 'users',
    coalesce((select jsonb_agg(jsonb_build_object('id', r.user_id, 'email', u.email, 'role', r.role,
      'pending', u.invited_at is not null and u.email_confirmed_at is null) order by u.email, r.user_id)
      from public.user_roles r join auth.users u on u.id = r.user_id), '[]'::jsonb));
end $$;
revoke all on function public.admin_list_users(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_users(uuid) to service_role;

-- Serialize the invitation and role audit with other team changes.
create function public.admin_record_invite(p_actor uuid, p_target uuid, p_email text, p_role text, p_resend boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  result text;
  assigned text;
begin
  perform pg_advisory_xact_lock(1907621);
  if not public.is_admin(p_actor) then return 'forbidden'; end if;
  if not exists (select 1 from auth.users where id = p_target and lower(email) = lower(p_email)
      and invited_at is not null and email_confirmed_at is null) then return 'invalid_invitation'; end if;
  if not p_resend and not exists (
    select 1 from public.user_management_audit where target_id = p_target and action in ('invited','role_changed')
  ) then
    result := public.admin_change_user_role(p_actor, p_target, p_role);
    if result not in ('updated','unchanged') then return result; end if;
  end if;
  select role into assigned from public.user_roles where user_id = p_target;
  if assigned is null then return 'not_found'; end if;
  insert into public.user_management_audit(actor_id, target_id, action, new_value)
    values (p_actor, p_target, case when p_resend then 'invite_resent' else 'invited' end, assigned);
  return assigned;
end $$;
revoke all on function public.admin_record_invite(uuid,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_record_invite(uuid,uuid,text,text,boolean) to service_role;
