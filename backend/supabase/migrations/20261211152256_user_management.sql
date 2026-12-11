-- Administrative role changes are serialized so concurrent requests cannot remove the last administrator.
create table public.user_management_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  target_id uuid not null references auth.users(id),
  action text not null,
  previous_value text,
  new_value text,
  created_at timestamptz not null default now()
);
alter table public.user_management_audit enable row level security;
revoke all on public.user_management_audit from public, anon, authenticated;
grant select, insert on public.user_management_audit to service_role;
grant usage, select on sequence public.user_management_audit_id_seq to service_role;

create function public.admin_change_user_role(p_actor uuid, p_target uuid, p_role text)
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
     and (select count(*) from public.user_roles where role = 'administrador') <= 1 then
    return 'last_administrator';
  end if;
  update public.user_roles set role = p_role, updated_at = now() where user_id = p_target;
  insert into public.user_management_audit(actor_id, target_id, action, previous_value, new_value)
    values (p_actor, p_target, 'role_changed', old_role, p_role);
  return 'updated';
end $$;
revoke all on function public.admin_change_user_role(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_change_user_role(uuid, uuid, text) to service_role;
